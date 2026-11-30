import { and, eq, gte, lte, or } from 'drizzle-orm';
import { db } from '@/lib/db';
import { attendance, employeeSettings, leaves } from '@/lib/db/schema';
import { SmartCache } from '@/lib/cache/smart-cache';
import { getLocalDateIST } from '@/lib/utils/date-utils';

export type LeaveResetCycle = 'calendar_year' | 'financial_year';

export interface LeaveStructureConfig {
    resetCycle: LeaveResetCycle;
    types: Record<string, number>;
}

export interface LeaveBalanceSnapshot {
    profileId: string;
    allottedTotal: number;
    usedPaid: number;
    pendingApplied: number;
    remainingPaid: number;
    lopDaysInCycle: number;
    resetCycle: LeaveResetCycle;
    periodStart: string;
    periodEnd: string;
    periodLabel: string;
    types: Record<string, number>;
    usedByType: Record<string, number>;
    isCustomOverride: boolean;
}

const DEFAULT_ANNUAL_LEAVES = 18;
const DEFAULT_TYPES: Record<string, number> = { Casual: 6, Sick: 6, Earned: 6 };

/**
 * Identifies Option A split days: 0.5 Paid Leave + 0.5 Without Pay (Half-Day LOP).
 */
export function isSplitHalfPaidHalfLopRemark(remarks: string | null | undefined): boolean {
    if (!remarks) return false;
    const lower = remarks.toLowerCase();
    return (
        lower.includes('0.5 paid + 0.5 without pay') ||
        lower.includes('half-day lop') ||
        lower.includes('0.5 without pay')
    );
}

/**
 * Checks whether an attendance/leave remark or leave_type explicitly designates Unpaid / LOP.
 */
export function isUnpaidLopRemarkOrType(value: string | null | undefined): boolean {
    if (!value) return false;
    const lower = value.toLowerCase();
    return (
        (lower.includes('without pay') && !isSplitHalfPaidHalfLopRemark(lower)) ||
        lower.includes('unpaid') ||
        (lower.includes('lop') && !isSplitHalfPaidHalfLopRemark(lower))
    );
}

/**
 * Resolves the active leave accounting window (`Jan-Dec` or `Apr-Mar`) around a `YYYY-MM-DD` date.
 */
export function resolveLeaveCycleWindow(
    referenceDateStr?: string,
    resetCycle: LeaveResetCycle = 'calendar_year'
): { periodStart: string; periodEnd: string; periodLabel: string } {
    const clean = (referenceDateStr || getLocalDateIST()).slice(0, 10);
    const [rawY, rawM] = clean.split('-').map(Number);
    const year = Number.isInteger(rawY) && rawY > 2000 ? rawY : new Date().getFullYear();
    const month = Number.isInteger(rawM) && rawM >= 1 && rawM <= 12 ? rawM : new Date().getMonth() + 1;

    if (resetCycle === 'financial_year') {
        const startYear = month >= 4 ? year : year - 1;
        const endYear = startYear + 1;
        return {
            periodStart: `${startYear}-04-01`,
            periodEnd: `${endYear}-03-31`,
            periodLabel: `Apr ${startYear} – Mar ${endYear}`,
        };
    }

    return {
        periodStart: `${year}-01-01`,
        periodEnd: `${year}-12-31`,
        periodLabel: `Jan – Dec ${year}`,
    };
}

function enumerateDatesClamped(startDate: string, endDate: string, minDate: string, maxDate: string): string[] {
    const clampedStart = startDate > minDate ? startDate : minDate;
    const clampedEnd = endDate < maxDate ? endDate : maxDate;
    if (clampedStart > clampedEnd) return [];

    const [sY, sM, sD] = clampedStart.split('-').map(Number);
    const [eY, eM, eD] = clampedEnd.split('-').map(Number);
    const cur = new Date(sY, sM - 1, sD);
    const end = new Date(eY, eM - 1, eD);
    const dates: string[] = [];

    while (cur <= end) {
        const y = cur.getFullYear();
        const m = String(cur.getMonth() + 1).padStart(2, '0');
        const d = String(cur.getDate()).padStart(2, '0');
        dates.push(`${y}-${m}-${d}`);
        cur.setDate(cur.getDate() + 1);
    }
    return dates;
}

export class LeaveBalanceService {
    /**
     * Computes live paid leave allotment, consumed balance, pending requests, and remaining paid days
     * for an employee inside the active tenant's configured reset cycle (`calendar_year` or `financial_year`).
     */
    static async getEmployeeLeaveBalance(
        profileId: string,
        referenceDateStr?: string
    ): Promise<LeaveBalanceSnapshot> {
        const [officeSettingsData, empSettings] = await Promise.all([
            SmartCache.getOfficeSettingsCached(),
            db.query.employeeSettings.findFirst({
                where: eq(employeeSettings.profile_id, profileId),
                columns: {
                    annual_paid_leaves_override: true,
                    leave_structure_override: true,
                },
            }),
        ]);

        const officePolicy = (officeSettingsData as any)?.leave_structure as Partial<LeaveStructureConfig> | null;
        const empPolicy = empSettings?.leave_structure_override as Partial<LeaveStructureConfig> | null;

        const resetCycle: LeaveResetCycle =
            empPolicy?.resetCycle === 'financial_year' || empPolicy?.resetCycle === 'calendar_year'
                ? empPolicy.resetCycle
                : officePolicy?.resetCycle === 'financial_year'
                    ? 'financial_year'
                    : 'calendar_year';

        const types: Record<string, number> = {
            ...(officePolicy?.types && Object.keys(officePolicy.types).length > 0 ? officePolicy.types : DEFAULT_TYPES),
            ...(empPolicy?.types || {}),
        };

        const hasOverride =
            empSettings?.annual_paid_leaves_override !== null &&
            empSettings?.annual_paid_leaves_override !== undefined &&
            !Number.isNaN(Number(empSettings.annual_paid_leaves_override));

        const officeDefaultTotal =
            (officeSettingsData as any)?.annual_paid_leaves !== null &&
            (officeSettingsData as any)?.annual_paid_leaves !== undefined
                ? Number((officeSettingsData as any).annual_paid_leaves)
                : DEFAULT_ANNUAL_LEAVES;

        const allottedTotal = hasOverride
            ? Math.max(0, Number(empSettings!.annual_paid_leaves_override))
            : Math.max(0, officeDefaultTotal);

        const { periodStart, periodEnd, periodLabel } = resolveLeaveCycleWindow(referenceDateStr, resetCycle);

        const [cycleLeaves, cycleAttendance] = await Promise.all([
            db.query.leaves.findMany({
                where: and(
                    eq(leaves.profile_id, profileId),
                    lte(leaves.start_date, periodEnd),
                    gte(leaves.end_date, periodStart)
                ),
            }),
            db.query.attendance.findMany({
                where: and(
                    eq(attendance.profile_id, profileId),
                    gte(attendance.date, periodStart),
                    lte(attendance.date, periodEnd),
                    or(eq(attendance.status, 'leave'), eq(attendance.status, 'absent'))
                ),
                columns: {
                    date: true,
                    status: true,
                    is_half_day: true,
                    check_in: true,
                    remarks: true,
                },
            }),
        ]);

        const attByDate = new Map<string, (typeof cycleAttendance)[number]>();
        for (const row of cycleAttendance) {
            attByDate.set(row.date, row);
        }

        const coveredDates = new Set<string>();
        const usedByType: Record<string, number> = {};
        let usedPaid = 0;
        let pendingApplied = 0;
        let lopDaysInCycle = 0;

        for (const leaveRow of cycleLeaves) {
            if (leaveRow.status === 'rejected') continue;
            if (isUnpaidLopRemarkOrType(leaveRow.leave_type) || isUnpaidLopRemarkOrType(leaveRow.remarks)) {
                continue;
            }

            const datesInRange = enumerateDatesClamped(leaveRow.start_date, leaveRow.end_date, periodStart, periodEnd);
            const unitPerDay = leaveRow.is_half_day ? 0.5 : 1;
            const typeKey = (leaveRow.leave_type || 'Casual').trim() || 'Casual';

            for (const dStr of datesInRange) {
                const attRow = attByDate.get(dStr);
                if (attRow) {
                    const isSplitLop = isSplitHalfPaidHalfLopRemark(attRow.remarks);
                    const isFullAbsent =
                        !isSplitLop &&
                        (attRow.status === 'absent' || (attRow.remarks || '').toLowerCase().includes('absent'));
                    if (attRow.check_in || isFullAbsent) {
                        continue;
                    }
                }

                if (leaveRow.status === 'approved') {
                    coveredDates.add(dStr);
                    usedPaid += unitPerDay;
                    usedByType[typeKey] = Number(((usedByType[typeKey] || 0) + unitPerDay).toFixed(1));
                } else if (leaveRow.status === 'pending') {
                    pendingApplied += unitPerDay;
                }
            }
        }

        // Count standalone attendance-level leaves or LOP records not already in the leaves table
        for (const attRow of cycleAttendance) {
            if (attRow.check_in) continue;
            const lowerRemarks = (attRow.remarks || '').toLowerCase();
            const isSplitLop = isSplitHalfPaidHalfLopRemark(attRow.remarks);

            if (isSplitLop) {
                lopDaysInCycle += 0.5;
            } else if (
                attRow.status === 'absent' &&
                (lowerRemarks.includes('without pay') || lowerRemarks.includes('lop'))
            ) {
                lopDaysInCycle += 1;
            }

            if (attRow.status === 'leave' && !coveredDates.has(attRow.date)) {
                if (isUnpaidLopRemarkOrType(attRow.remarks)) continue;
                const unit = attRow.is_half_day ? 0.5 : 1;
                usedPaid += unit;
                usedByType['Urgent / Manual'] = Number(((usedByType['Urgent / Manual'] || 0) + unit).toFixed(1));
            }
        }

        const normalizedUsed = Number(usedPaid.toFixed(1));
        const normalizedPending = Number(pendingApplied.toFixed(1));
        const remainingPaid = Math.max(0, Number((allottedTotal - normalizedUsed).toFixed(1)));

        return {
            profileId,
            allottedTotal,
            usedPaid: normalizedUsed,
            pendingApplied: normalizedPending,
            remainingPaid,
            lopDaysInCycle: Number(lopDaysInCycle.toFixed(1)),
            resetCycle,
            periodStart,
            periodEnd,
            periodLabel,
            types,
            usedByType,
            isCustomOverride: hasOverride,
        };
    }
}
