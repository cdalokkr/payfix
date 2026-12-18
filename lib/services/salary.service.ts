import { db } from '@/lib/db'
import {
    employeeSalarySetup,
    employeeAdvances,
    monthlyAttendanceSummary,
    attendance,
    leaves,
    profiles,
    officeSettings,
    officeClosures,
    salaryPayments
} from '@/lib/db/schema'
import { eq, and, asc, gte, lte, desc, sql, inArray, or, ne, gt } from 'drizzle-orm'
import { TRPCError } from '@trpc/server'
import { SmartCache } from '@/lib/cache/smart-cache'

const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
]

export class SalaryService {

    // ==========================================
    // SALARY SETUP
    // ==========================================

    /** Create or update salary setup — deactivates previous active record */
    static async upsertSalarySetup({
        profileId,
        basicSalary,
        hra,
        da,
        ta,
        specialAllowance,
        incentive,
        otherDeductions,
        deductionRemark,
        effectiveFromMonth,
        effectiveFromYear,
        changeReason,
        joiningDate,
        createdBy,
    }: {
        profileId: string
        basicSalary: string
        hra: string
        da: string
        ta: string
        specialAllowance: string
        incentive: string
        otherDeductions: string
        deductionRemark?: string
        effectiveFromMonth: number
        effectiveFromYear: number
        changeReason?: string
        joiningDate?: string | null
        createdBy: string
    }) {
        if (joiningDate !== undefined) {
            await db.update(profiles).set({
                joining_date: joiningDate?.trim() || null,
                updated_at: new Date(),
            }).where(eq(profiles.id, profileId))
        }

        // Deactivate current active record and set its effective_to
        const currentActive = await db.query.employeeSalarySetup.findFirst({
            where: and(
                eq(employeeSalarySetup.profile_id, profileId),
                eq(employeeSalarySetup.is_active, true)
            )
        })

        if (currentActive) {
            // Calculate previous month for the effective_to
            let toMonth = effectiveFromMonth - 1
            let toYear = effectiveFromYear
            if (toMonth < 1) {
                toMonth = 12
                toYear -= 1
            }

            await db.update(employeeSalarySetup).set({
                is_active: false,
                effective_to_month: toMonth,
                effective_to_year: toYear,
                updated_at: new Date(),
            }).where(eq(employeeSalarySetup.id, currentActive.id))
        }

        // Insert new active record — coalesce empty strings to '0' for numeric fields
        const [newSetup] = await db.insert(employeeSalarySetup).values({
            profile_id: profileId,
            basic_salary: basicSalary || '0',
            hra: hra || '0',
            da: da || '0',
            ta: ta || '0',
            special_allowance: specialAllowance || '0',
            incentive: incentive || '0',
            other_deductions: otherDeductions || '0',
            deduction_remark: deductionRemark || null,
            effective_from_month: effectiveFromMonth,
            effective_from_year: effectiveFromYear,
            change_reason: changeReason || 'Initial Setup',
            is_active: true,
            created_by: createdBy,
        }).returning()

        return newSetup
    }

    /** Get all employees with their active salary setup */
    static async getSalarySetups() {
        const allProfiles = await db.query.profiles.findMany({
            where: eq(profiles.status, 'active'),
            columns: {
                id: true,
                full_name: true,
                email: true,
                avatar_url: true,
                role: true,
                mobile_no: true,
                joining_date: true,
            },
            with: {
                designation: {
                    columns: { name: true }
                }
            }
        })

        const activeSetups = await db.query.employeeSalarySetup.findMany({
            where: eq(employeeSalarySetup.is_active, true),
        })

        const setupMap = new Map(activeSetups.map(s => [s.profile_id, s]))

        return allProfiles.map(p => ({
            ...p,
            designation_name: p.designation?.name || null,
            salary_setup: setupMap.get(p.id) || null,
        }))
    }

    /** Get salary history for an employee */
    static async getSalaryHistory(profileId: string) {
        return await db.query.employeeSalarySetup.findMany({
            where: eq(employeeSalarySetup.profile_id, profileId),
            orderBy: [desc(employeeSalarySetup.created_at)],
        })
    }

    /** Pure payslip financial calculation helper */
    static calculatePayslipAmounts({
        salarySetup,
        totalWorkingDays,
        absentDays,
        halfDays,
        extraDays,
        preJoiningDays = 0,
        multiplier,
        advances,
    }: {
        salarySetup: {
            basic_salary: string | number | null
            hra: string | number | null
            da: string | number | null
            ta: string | number | null
            special_allowance: string | number | null
            incentive: string | number | null
            other_deductions: string | number | null
        }
        totalWorkingDays: number
        absentDays: number
        halfDays: number
        extraDays: number
        preJoiningDays?: number
        multiplier: number
        advances: Array<{ amount: string | number | null; particulars: string | null }>
    }) {
        const basic = Number(salarySetup.basic_salary) || 0
        const hra = Number(salarySetup.hra) || 0
        const da = Number(salarySetup.da) || 0
        const ta = Number(salarySetup.ta) || 0
        const special = Number(salarySetup.special_allowance) || 0
        const incentiveAmt = Number(salarySetup.incentive) || 0
        const otherDeductions = Number(salarySetup.other_deductions) || 0

        const monthlyGross = basic + hra + da + ta + special + incentiveAmt
        const totalWorkingDaysVal = totalWorkingDays || 1
        const absentDaysVal = absentDays || 0
        const halfDaysVal = halfDays || 0
        const extraDaysVal = extraDays || 0
        const preJoiningDaysVal = Math.max(0, Math.min(preJoiningDays || 0, totalWorkingDaysVal))
        const eligibleWorkingDays = Math.max(0, totalWorkingDaysVal - preJoiningDaysVal)

        // Daily rate is always based on full month days; mid-month joiners earn pro-rata for eligible working days
        const perDayRate = monthlyGross / totalWorkingDaysVal
        const workingRatio = eligibleWorkingDays / totalWorkingDaysVal

        let earnedBasic = preJoiningDaysVal > 0 ? Number((basic * workingRatio).toFixed(2)) : basic
        const earnedHra = preJoiningDaysVal > 0 ? Number((hra * workingRatio).toFixed(2)) : hra
        const earnedDa = preJoiningDaysVal > 0 ? Number((da * workingRatio).toFixed(2)) : da
        const earnedTa = preJoiningDaysVal > 0 ? Number((ta * workingRatio).toFixed(2)) : ta
        const earnedSpecial = preJoiningDaysVal > 0 ? Number((special * workingRatio).toFixed(2)) : special
        const earnedIncentive = preJoiningDaysVal > 0 ? Number((incentiveAmt * workingRatio).toFixed(2)) : incentiveAmt
        const grossSalary = preJoiningDaysVal > 0
            ? Number((monthlyGross * workingRatio).toFixed(2))
            : monthlyGross

        if (preJoiningDaysVal > 0) {
            const componentSum = Number((earnedBasic + earnedHra + earnedDa + earnedTa + earnedSpecial + earnedIncentive).toFixed(2))
            const roundingDiff = Number((grossSalary - componentSum).toFixed(2))
            if (roundingDiff !== 0) {
                earnedBasic = Number((earnedBasic + roundingDiff).toFixed(2))
            }
        }

        const extraDayPayment = extraDaysVal * perDayRate
        const absentDeductionVal = absentDaysVal * multiplier * perDayRate
        const halfDayDeductionVal = halfDaysVal * 0.5 * perDayRate
        const preJoiningDeductionVal = 0
        const leaveDeductionVal = 0
        const absenceDeduction = absentDeductionVal + halfDayDeductionVal

        const isEntireMonthPreJoining = eligibleWorkingDays === 0 && extraDaysVal === 0
        const effectiveOtherDeductions = isEntireMonthPreJoining ? 0 : otherDeductions
        const netSalary = isEntireMonthPreJoining
            ? 0
            : grossSalary + extraDayPayment - absenceDeduction - effectiveOtherDeductions

        let carryForwardRecovery = 0
        let regularAdvanceRecovery = 0
        for (const adv of advances) {
            const amt = Number(adv.amount) || 0
            if (adv.particulars?.startsWith('Salary deficit carry-forward from')) {
                carryForwardRecovery += amt
            } else {
                regularAdvanceRecovery += amt
            }
        }
        const advanceTotal = carryForwardRecovery + regularAdvanceRecovery

        const rawTakeHome = netSalary - advanceTotal

        // Handle negative take-home: carry forward deficit as next-month advance
        const isNegative = rawTakeHome < 0
        const carryForwardAmount = isNegative ? Math.abs(rawTakeHome) : 0
        const actualTakeHome = isNegative ? 0 : rawTakeHome

        return {
            grossSalary,
            absenceDeduction,
            netSalary,
            advanceTotal,
            actualTakeHome,
            carryForwardAmount,
            isNegative,
            salaryBreakdownBase: {
                monthly_basic_salary: basic,
                monthly_gross_salary: monthlyGross,
                basic_salary: earnedBasic,
                hra: earnedHra,
                da: earnedDa,
                ta: earnedTa,
                special_allowance: earnedSpecial,
                incentive: earnedIncentive,
                gross_salary: grossSalary,
                total_working_days: totalWorkingDaysVal,
                eligible_working_days: eligibleWorkingDays,
                absent_days: absentDaysVal,
                half_days: halfDaysVal,
                extra_days: extraDaysVal,
                pre_joining_days: preJoiningDaysVal,
                extra_day_payment: Number(extraDayPayment.toFixed(2)),
                absent_deduction_multiplier: multiplier,
                per_day_rate: Number(perDayRate.toFixed(2)),
                absence_deduction: Number(absenceDeduction.toFixed(2)),
                absent_deduction: Number(absentDeductionVal.toFixed(2)),
                half_day_deduction: Number(halfDayDeductionVal.toFixed(2)),
                pre_joining_deduction: Number(preJoiningDeductionVal.toFixed(2)),
                leave_deduction: Number(leaveDeductionVal.toFixed(2)),
                other_deductions: effectiveOtherDeductions,
                net_salary: Number(netSalary.toFixed(2)),
                advance_recovery: Number(regularAdvanceRecovery.toFixed(2)),
                carry_forward_recovery: Number(carryForwardRecovery.toFixed(2)),
                total_advance_recovery: Number(advanceTotal.toFixed(2)),
                take_home: Number(actualTakeHome.toFixed(2)),
                carry_forward: Number(carryForwardAmount.toFixed(2)),
            }
        }
    }

    /** Get applicable salary for a specific month/year */
    static async getActiveSalaryForPeriod(profileId: string, month: number, year: number, client: any = db) {
        // Find the salary record that covers this period
        // Active record where effective_from <= target period AND (effective_to is null OR effective_to >= target period)
        const setups = await client.query.employeeSalarySetup.findMany({
            where: eq(employeeSalarySetup.profile_id, profileId),
            orderBy: [desc(employeeSalarySetup.effective_from_year), desc(employeeSalarySetup.effective_from_month)],
        })

        for (const setup of setups) {
            const fromVal = setup.effective_from_year * 100 + setup.effective_from_month
            const targetVal = year * 100 + month

            if (fromVal > targetVal) continue

            if (!setup.effective_to_month || !setup.effective_to_year) {
                return setup // ongoing
            }

            const toVal = setup.effective_to_year * 100 + setup.effective_to_month
            if (targetVal <= toVal) {
                return setup
            }
        }

        return null
    }

    // ==========================================
    // ADVANCES / LOANS
    // ==========================================

    /** Add a new advance record */
    static async addAdvance({
        profileId,
        date,
        amount,
        particulars,
        createdBy,
    }: {
        profileId: string
        date: string
        amount: string
        particulars: string
        createdBy: string
    }) {
        const [advance] = await db.insert(employeeAdvances).values({
            profile_id: profileId,
            date,
            amount,
            particulars,
            status: 'pending',
            created_by: createdBy,
        }).returning()

        return advance
    }

    /** Get advances with optional filters, pagination, and sorting */
    static async getAdvances(filters?: {
        profileId?: string
        month?: number
        year?: number
        status?: 'pending' | 'adjusted'
        page?: number
        limit?: number
        sortBy?: 'date' | 'employee'
        sortOrder?: 'asc' | 'desc'
    }) {
        let conditions: any[] = []

        if (filters?.profileId) {
            conditions.push(eq(employeeAdvances.profile_id, filters.profileId))
        }
        if (filters?.status) {
            conditions.push(eq(employeeAdvances.status, filters.status))
        }
        if (filters?.month && filters?.year) {
            // Filter by date within the month
            const startDate = `${filters.year}-${String(filters.month).padStart(2, '0')}-01`
            const lastDay = new Date(filters.year, filters.month, 0).getDate()
            const endDate = `${filters.year}-${String(filters.month).padStart(2, '0')}-${lastDay}`
            conditions.push(gte(employeeAdvances.date, startDate))
            conditions.push(lte(employeeAdvances.date, endDate))
        }

        const page = filters?.page || 1
        const limit = filters?.limit || 10
        const offset = (page - 1) * limit

        // Determine sorting
        let orderByClause = [desc(employeeAdvances.date)]
        if (filters?.sortBy === 'employee') {
            // Sort by employee name - requires join logic or handled by ORM if supported directly
            // Drizzle 'with' sorting can be tricky, defaulting to date for now if complex
            // Awaiting complex sort implementation, defaulting to Date desc
            orderByClause = filters.sortOrder === 'asc' ? [desc(employeeAdvances.date)] : [desc(employeeAdvances.date)]
        } else if (filters?.sortBy === 'date') {
            orderByClause = filters.sortOrder === 'asc' ? [sql`${employeeAdvances.date} ASC`] : [desc(employeeAdvances.date)]
        }

        // Get total count for pagination and advances concurrently
        const [totalCountResult, advances] = await Promise.all([
            db.select({ count: sql<number>`count(*)` })
                .from(employeeAdvances)
                .where(conditions.length > 0 ? and(...conditions) : undefined),
            db.query.employeeAdvances.findMany({
                where: conditions.length > 0 ? and(...conditions) : undefined,
                with: {
                    profile: {
                        columns: { full_name: true, email: true, avatar_url: true, role: true },
                        with: {
                            designation: {
                                columns: { name: true }
                            }
                        }
                    }
                },
                orderBy: orderByClause,
                limit,
                offset,
            })
        ])
        const total = Number(totalCountResult[0]?.count || 0)

        return {
            advances: advances.map(a => ({
                ...a,
                employeeName: a.profile.full_name,
                designation: a.profile?.designation?.name || 'N/A'
            })),
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit)
        }
    }

    /** Update an advance record */
    static async updateAdvance({
        id,
        date,
        amount,
        particulars,
    }: {
        id: string
        date?: string
        amount?: string
        particulars?: string
    }) {
        const advance = await db.query.employeeAdvances.findFirst({
            where: eq(employeeAdvances.id, id)
        })

        if (!advance) throw new TRPCError({ code: 'NOT_FOUND', message: 'Advance not found' })
        if (advance.status === 'adjusted') {
            throw new TRPCError({ code: 'BAD_REQUEST', message: 'Cannot update an adjusted advance' })
        }
        if (advance.particulars?.startsWith('Salary deficit carry-forward from')) {
            throw new TRPCError({ code: 'BAD_REQUEST', message: 'Cannot edit a system-generated salary deficit carry-forward' })
        }

        const [updated] = await db.update(employeeAdvances).set({
            ...(date ? { date } : {}),
            ...(amount ? { amount } : {}),
            ...(particulars ? { particulars } : {}),
        }).where(eq(employeeAdvances.id, id)).returning()

        return updated
    }

    /** Get sum of pending advances for an employee */
    static async getPendingAdvancesTotal(profileId: string, month?: number, year?: number) {
        let conditions = and(
            eq(employeeAdvances.profile_id, profileId),
            eq(employeeAdvances.status, 'pending')
        )
        if (month !== undefined && year !== undefined) {
            const lastDay = new Date(year, month, 0).getDate()
            const endDate = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
            conditions = and(conditions, lte(employeeAdvances.date, endDate))
        }

        const result = await db.select({
            total: sql<string>`COALESCE(SUM(${employeeAdvances.amount}::numeric), 0)`,
        }).from(employeeAdvances).where(conditions)

        return result[0]?.total || '0'
    }

    /** Delete an advance (adjusted advances require admin or super_admin role) */
    static async deleteAdvance(
        id: string,
        options?: {
            callerRole?: string | null
            deletedBy?: string
        }
    ) {
        const advance = await db.query.employeeAdvances.findFirst({
            where: eq(employeeAdvances.id, id)
        })

        if (!advance) throw new TRPCError({ code: 'NOT_FOUND', message: 'Advance not found' })
        if (advance.particulars?.startsWith('Salary deficit carry-forward from')) {
            throw new TRPCError({ code: 'BAD_REQUEST', message: 'Cannot delete a system-generated salary deficit carry-forward' })
        }

        const wasAdjusted = advance.status === 'adjusted'
        if (wasAdjusted) {
            const role = options?.callerRole
            if (role !== 'admin' && role !== 'super_admin') {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'Only Admin or Super Admin can delete adjusted advances',
                })
            }

            if (advance.adjusted_in_month && advance.adjusted_in_year) {
                const adjustedSummary = await db.query.monthlyAttendanceSummary.findFirst({
                    where: and(
                        eq(monthlyAttendanceSummary.profile_id, advance.profile_id),
                        eq(monthlyAttendanceSummary.month, advance.adjusted_in_month),
                        eq(monthlyAttendanceSummary.year, advance.adjusted_in_year),
                        eq(monthlyAttendanceSummary.status, 'payslip_generated')
                    ),
                    with: {
                        payments: { columns: { id: true } }
                    }
                })

                const hasPayments = Boolean(
                    adjustedSummary && (
                        (Number(adjustedSummary.paid_amount) || 0) > 0 ||
                        (adjustedSummary.payments && adjustedSummary.payments.length > 0)
                    )
                )
                if (hasPayments) {
                    throw new TRPCError({
                        code: 'BAD_REQUEST',
                        message: 'Cannot delete an advance adjusted in an already-paid payslip',
                    })
                }
            }
        }

        await db.delete(employeeAdvances).where(eq(employeeAdvances.id, id))

        if (wasAdjusted && options?.deletedBy) {
            try {
                const { activities } = await import('@/lib/db/schema')
                await db.insert(activities).values({
                    user_id: options.deletedBy,
                    activity_type: 'data_delete',
                    module: 'salary',
                    description: `Deleted adjusted advance of Rs. ${advance.amount} (${advance.particulars}) for period ${advance.adjusted_in_month}/${advance.adjusted_in_year}`,
                })
            } catch (logErr) {
                console.warn('[SalaryService.deleteAdvance] Activity log skipped:', logErr)
            }
        }

        return {
            success: true,
            wasAdjusted,
            profileId: advance.profile_id,
            amount: advance.amount,
            adjustedInMonth: advance.adjusted_in_month ?? null,
            adjustedInYear: advance.adjusted_in_year ?? null,
        }
    }

    /** Find unpaid generated payslips whose stored advance_recovery no longer matches adjusted advances */
    static async getPendingAdvanceRecompiles() {
        const [generatedSummaries, adjustedAdvances] = await Promise.all([
            db.query.monthlyAttendanceSummary.findMany({
                where: eq(monthlyAttendanceSummary.status, 'payslip_generated'),
                with: {
                    profile: {
                        columns: { id: true, full_name: true, email: true }
                    },
                    payments: {
                        columns: { id: true }
                    }
                },
                orderBy: [asc(monthlyAttendanceSummary.year), asc(monthlyAttendanceSummary.month)],
            }),
            db.query.employeeAdvances.findMany({
                where: eq(employeeAdvances.status, 'adjusted'),
                columns: {
                    profile_id: true,
                    amount: true,
                    adjusted_in_month: true,
                    adjusted_in_year: true,
                }
            })
        ])

        const actualMap = new Map<string, number>()
        for (const adv of adjustedAdvances) {
            if (!adv.adjusted_in_month || !adv.adjusted_in_year) continue
            const key = `${adv.profile_id}:${adv.adjusted_in_year}:${adv.adjusted_in_month}`
            actualMap.set(key, (actualMap.get(key) || 0) + (Number(adv.amount) || 0))
        }

        const pendingRecompiles: Array<{
            summaryId: string
            profileId: string
            employeeName: string
            month: number
            year: number
            recordedRecovery: number
            actualAdjustedTotal: number
        }> = []

        for (const s of generatedSummaries) {
            const isPaid = (Number(s.paid_amount) || 0) > 0 || (s.payments && s.payments.length > 0)
            if (isPaid) continue

            const key = `${s.profile_id}:${s.year}:${s.month}`
            const actualTotal = Number((actualMap.get(key) || 0).toFixed(2))
            const recordedRecovery = Number((Number(s.advance_recovery) || 0).toFixed(2))

            if (Math.abs(actualTotal - recordedRecovery) > 0.01) {
                pendingRecompiles.push({
                    summaryId: s.id,
                    profileId: s.profile_id,
                    employeeName: s.profile?.full_name || s.profile?.email || 'Staff',
                    month: s.month,
                    year: s.year,
                    recordedRecovery,
                    actualAdjustedTotal: actualTotal,
                })
            }
        }

        return pendingRecompiles
    }

    /** Re-compile monthly advances & recalculate unpaid generated payslips (preserves attendance metrics) */
    static async recompileMonthlyAdvances({
        month,
        year,
        profileId,
        recompiledBy,
        recompilerName,
    }: {
        month: number
        year: number
        profileId?: string
        recompiledBy?: string
        recompilerName?: string
    }) {
        const summaries = await db.query.monthlyAttendanceSummary.findMany({
            where: and(
                eq(monthlyAttendanceSummary.month, month),
                eq(monthlyAttendanceSummary.year, year),
                eq(monthlyAttendanceSummary.status, 'payslip_generated'),
                ...(profileId ? [eq(monthlyAttendanceSummary.profile_id, profileId)] : [])
            ),
            with: {
                payments: { columns: { id: true } },
                profile: { columns: { id: true, full_name: true, email: true } },
            },
            orderBy: [asc(monthlyAttendanceSummary.created_at)],
        })

        if (summaries.length === 0) {
            throw new TRPCError({
                code: 'BAD_REQUEST',
                message: profileId
                    ? `No generated payslip found for ${MONTH_NAMES[month - 1]} ${year} for this employee`
                    : `No generated payslips found for ${MONTH_NAMES[month - 1]} ${year}`,
            })
        }

        const unpaidSummaries: typeof summaries = []
        let skippedPaid = 0

        for (const s of summaries) {
            const isPaid = (Number(s.paid_amount) || 0) > 0 || (s.payments && s.payments.length > 0)
            if (isPaid) {
                skippedPaid++
            } else {
                unpaidSummaries.push(s)
            }
        }

        if (profileId && unpaidSummaries.length === 0 && skippedPaid > 0) {
            throw new TRPCError({
                code: 'BAD_REQUEST',
                message: `Cannot re-compile advances for ${MONTH_NAMES[month - 1]} ${year} because the payslip is already paid`,
            })
        }

        const errors: string[] = []
        const updatedSummaries: any[] = []

        if (unpaidSummaries.length > 0) {
            await db.transaction(async (tx) => {
                for (const summary of unpaidSummaries) {
                    const salarySetup = await this.getActiveSalaryForPeriod(
                        summary.profile_id,
                        summary.month,
                        summary.year,
                        tx
                    )

                    if (!salarySetup) {
                        const empLabel = summary.profile?.full_name || summary.profile_id
                        errors.push(`No active salary setup for ${empLabel} in ${MONTH_NAMES[month - 1]} ${year}`)
                        continue
                    }

                    const updated = await this.applyPayslipCalculation({
                        summary,
                        salarySetup,
                        resetPaymentFields: false,
                        cascade: true,
                        client: tx,
                    })
                    updatedSummaries.push(updated)
                }
            })
        }

        if (updatedSummaries.length > 0 && recompiledBy) {
            try {
                const { activities } = await import('@/lib/db/schema')
                await db.insert(activities).values({
                    user_id: recompiledBy,
                    activity_type: 'data_edit',
                    module: 'salary',
                    description: `Recompiled monthly advances for ${MONTH_NAMES[month - 1]} ${year} (${updatedSummaries.length} payslip${updatedSummaries.length === 1 ? '' : 's'} recalculated${skippedPaid > 0 ? `, ${skippedPaid} paid skipped` : ''}) — by ${recompilerName || 'Admin'}`,
                })
            } catch (logErr) {
                console.warn('[SalaryService.recompileMonthlyAdvances] Activity log skipped:', logErr)
            }
        }

        return {
            recompiled: updatedSummaries.length,
            skippedPaid,
            errors,
            updatedSummaries,
        }
    }

    /** Update a monthly summary and recalculate its payslip if already generated */
    static async updateAndRecalculateSummary(
        existingSummary: {
            id: string
            profile_id: string
            month: number
            year: number
            status: string
            total_working_days?: number
            total_present_days?: number
            total_absent_days?: number
            total_half_days?: number
            total_leaves?: number
            total_working_hours?: string | null
            total_extra_hours?: string | null
            salary_breakdown?: any
        },
        metrics: {
            totalWorkingDays: number
            presentDays: number
            halfDays: number
            absentDays: number
            leaveDays: number
            totalWorkingHours: number
            totalExtraHours: number
            extraDays: number
            preJoiningDays?: number
            joiningDate?: string | null
            source?: string
        },
        tx?: any
    ) {
        const client = tx || db

        if (existingSummary.status === 'draft' || existingSummary.status === 'set_for_salary') {
            const currentBD = (existingSummary.salary_breakdown as Record<string, any>) || {}
            const [updated] = await client.update(monthlyAttendanceSummary).set({
                total_working_days: metrics.totalWorkingDays,
                total_present_days: metrics.presentDays,
                total_absent_days: metrics.absentDays,
                total_half_days: metrics.halfDays,
                total_leaves: metrics.leaveDays,
                total_working_hours: metrics.totalWorkingHours.toFixed(2),
                total_extra_hours: metrics.totalExtraHours.toFixed(2),
                salary_breakdown: {
                    ...currentBD,
                    extra_days: metrics.extraDays || 0,
                    pre_joining_days: metrics.preJoiningDays || 0,
                    joining_date: metrics.joiningDate ?? null,
                    source: metrics.source || currentBD.source || 'compiled'
                },
                updated_at: new Date(),
            }).where(eq(monthlyAttendanceSummary.id, existingSummary.id)).returning()
            return updated
        }

        if (existingSummary.status === 'payslip_generated') {
            // Never overwrite financial figures or wipe payment metadata on an already-paid payslip
            const existingPaidAmount = Number((existingSummary as any).paid_amount) || 0
            let hasPayments = existingPaidAmount > 0 || Boolean((existingSummary as any).payments?.length)
            if (!hasPayments && client.query?.salaryPayments?.findFirst) {
                const firstPayment = await client.query.salaryPayments.findFirst({
                    where: eq(salaryPayments.summary_id, existingSummary.id),
                    columns: { id: true },
                })
                hasPayments = Boolean(firstPayment)
            }
            if (hasPayments) {
                return existingSummary
            }

            // Get applicable salary setup
            const salarySetup = await this.getActiveSalaryForPeriod(
                existingSummary.profile_id,
                existingSummary.month,
                existingSummary.year,
                client
            )

            if (!salarySetup) {
                // Skip/fallback if no setup
                const currentBD = (existingSummary.salary_breakdown as Record<string, any>) || {}
                const [updated] = await client.update(monthlyAttendanceSummary).set({
                    total_working_days: metrics.totalWorkingDays,
                    total_present_days: metrics.presentDays,
                    total_absent_days: metrics.absentDays,
                    total_half_days: metrics.halfDays,
                    total_leaves: metrics.leaveDays,
                    total_working_hours: metrics.totalWorkingHours.toFixed(2),
                    total_extra_hours: metrics.totalExtraHours.toFixed(2),
                    salary_breakdown: {
                        ...currentBD,
                        extra_days: metrics.extraDays || 0,
                        pre_joining_days: metrics.preJoiningDays || 0,
                        joining_date: metrics.joiningDate ?? null,
                        source: metrics.source || currentBD.source || 'compiled',
                    },
                    updated_at: new Date(),
                }).where(eq(monthlyAttendanceSummary.id, existingSummary.id)).returning()
                return updated
            }

            return await this.applyPayslipCalculation({
                summary: existingSummary,
                salarySetup,
                metricsOverride: metrics,
                resetPaymentFields: true,
                cascade: true,
                client,
            })
        }

        return existingSummary
    }

    /**
     * Shared payslip calculation, advance allocation, carry-forward sync,
     * and chronological cascade for any subsequent unpaid generated payslips.
     */
    static async applyPayslipCalculation({
        summary,
        salarySetup,
        metricsOverride,
        resetPaymentFields = false,
        cascade = true,
        client = db,
    }: {
        summary: {
            id: string
            profile_id: string
            month: number
            year: number
            status: string
            total_working_days?: number
            total_present_days?: number
            total_absent_days?: number
            total_half_days?: number
            total_leaves?: number
            salary_breakdown?: any
        }
        salarySetup: any
        metricsOverride?: {
            totalWorkingDays: number
            presentDays: number
            halfDays: number
            absentDays: number
            leaveDays: number
            totalWorkingHours: number
            totalExtraHours: number
            extraDays: number
            preJoiningDays?: number
            joiningDate?: string | null
            source?: string
        }
        resetPaymentFields?: boolean
        cascade?: boolean
        client?: any
    }) {
        const officeSettingsData = await SmartCache.getOfficeSettingsCached()
        const multiplier = officeSettingsData?.absent_deduction_multiplier ?? 1

        const existingBD = (summary.salary_breakdown as Record<string, any> | null) || null
        const totalWorkingDays = metricsOverride ? metricsOverride.totalWorkingDays : (summary.total_working_days || 1)
        const absentDays = metricsOverride ? metricsOverride.absentDays : (summary.total_absent_days || 0)
        const halfDays = metricsOverride ? metricsOverride.halfDays : (summary.total_half_days || 0)
        const extraDays = metricsOverride ? (metricsOverride.extraDays || 0) : (existingBD?.extra_days || 0)
        const preJoiningDays = metricsOverride ? (metricsOverride.preJoiningDays || 0) : Number(existingBD?.pre_joining_days || 0)
        const joiningDateValue = metricsOverride?.joiningDate !== undefined
            ? metricsOverride.joiningDate
            : (existingBD?.joining_date ?? null)

        const lastDay = new Date(summary.year, summary.month, 0).getDate()
        const endDate = `${summary.year}-${String(summary.month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
        const targetPeriod = summary.year * 100 + summary.month

        // Find future payslip_generated summaries for this employee (used to protect paid periods and cascade)
        const futureSummaries = await client.query.monthlyAttendanceSummary.findMany({
            where: and(
                eq(monthlyAttendanceSummary.profile_id, summary.profile_id),
                eq(monthlyAttendanceSummary.status, 'payslip_generated'),
                sql`(${monthlyAttendanceSummary.year} * 100 + ${monthlyAttendanceSummary.month}) > ${targetPeriod}`
            ),
            with: {
                payments: { columns: { id: true } }
            },
            orderBy: [asc(monthlyAttendanceSummary.year), asc(monthlyAttendanceSummary.month)]
        })

        const paidFuturePeriods = new Set<number>()
        for (const fs of futureSummaries) {
            const isPaid = (Number(fs.paid_amount) || 0) > 0 || (fs.payments && fs.payments.length > 0)
            if (isPaid) {
                paidFuturePeriods.add(fs.year * 100 + fs.month)
            }
        }

        // Reset wrongly adjusted advances for this employee:
        // 1. Advances adjusted in a month strictly prior to their own date's month.
        // 2. Advances adjusted in THIS target month/year whose date is after endDate.
        await client.update(employeeAdvances).set({
            status: 'pending',
            adjusted_in_month: null,
            adjusted_in_year: null,
        }).where(and(
            eq(employeeAdvances.profile_id, summary.profile_id),
            eq(employeeAdvances.status, 'adjusted'),
            or(
                sql`(${employeeAdvances.date}::date > (${employeeAdvances.adjusted_in_year}::text || '-' || LPAD(${employeeAdvances.adjusted_in_month}::text, 2, '0') || '-01')::date + INTERVAL '1 month' - INTERVAL '1 day')`,
                and(
                    eq(employeeAdvances.adjusted_in_month, summary.month),
                    eq(employeeAdvances.adjusted_in_year, summary.year),
                    gt(employeeAdvances.date, endDate)
                )
            )
        ))

        // Reclaim advances dated <= endDate that were prematurely absorbed by a LATER unpaid month
        const prematurelyAdjusted = await client.select({
            id: employeeAdvances.id,
            adjusted_in_month: employeeAdvances.adjusted_in_month,
            adjusted_in_year: employeeAdvances.adjusted_in_year,
        }).from(employeeAdvances).where(and(
            eq(employeeAdvances.profile_id, summary.profile_id),
            eq(employeeAdvances.status, 'adjusted'),
            lte(employeeAdvances.date, endDate),
            sql`(${employeeAdvances.adjusted_in_year} * 100 + ${employeeAdvances.adjusted_in_month}) > ${targetPeriod}`
        ))

        const reclaimIds = prematurelyAdjusted
            .filter((adv: any) => {
                if (!adv.adjusted_in_year || !adv.adjusted_in_month) return false
                const adjPeriod = adv.adjusted_in_year * 100 + adv.adjusted_in_month
                return !paidFuturePeriods.has(adjPeriod)
            })
            .map((adv: any) => adv.id)

        if (reclaimIds.length > 0) {
            await client.update(employeeAdvances).set({
                status: 'pending',
                adjusted_in_month: null,
                adjusted_in_year: null,
            }).where(inArray(employeeAdvances.id, reclaimIds))
        }

        // Get pending advances (<= endDate) + advances already adjusted in this target month/year
        const advancesList = await client.select({
            amount: employeeAdvances.amount,
            particulars: employeeAdvances.particulars,
        }).from(employeeAdvances).where(and(
            eq(employeeAdvances.profile_id, summary.profile_id),
            or(
                and(
                    eq(employeeAdvances.status, 'pending'),
                    lte(employeeAdvances.date, endDate)
                ),
                and(
                    eq(employeeAdvances.status, 'adjusted'),
                    eq(employeeAdvances.adjusted_in_month, summary.month),
                    eq(employeeAdvances.adjusted_in_year, summary.year)
                )
            )
        ))

        const calc = this.calculatePayslipAmounts({
            salarySetup,
            totalWorkingDays,
            absentDays,
            halfDays,
            extraDays,
            preJoiningDays,
            multiplier,
            advances: advancesList,
        })

        const sourceValue = metricsOverride?.source || existingBD?.source
        const salaryBreakdown = {
            ...calc.salaryBreakdownBase,
            ...(joiningDateValue ? { joining_date: joiningDateValue } : {}),
            ...(sourceValue ? { source: sourceValue } : {}),
        }

        const updatePayload: Record<string, any> = {
            status: 'payslip_generated',
            gross_salary: calc.grossSalary.toFixed(2),
            absence_deduction: calc.absenceDeduction.toFixed(2),
            net_salary: calc.netSalary.toFixed(2),
            advance_recovery: calc.advanceTotal.toFixed(2),
            take_home: calc.actualTakeHome.toFixed(2),
            salary_breakdown: salaryBreakdown,
            updated_at: new Date(),
        }

        if (metricsOverride) {
            updatePayload.total_working_days = metricsOverride.totalWorkingDays
            updatePayload.total_present_days = metricsOverride.presentDays
            updatePayload.total_absent_days = metricsOverride.absentDays
            updatePayload.total_half_days = metricsOverride.halfDays
            updatePayload.total_leaves = metricsOverride.leaveDays
            updatePayload.total_working_hours = metricsOverride.totalWorkingHours.toFixed(2)
            updatePayload.total_extra_hours = metricsOverride.totalExtraHours.toFixed(2)
        }

        if (resetPaymentFields) {
            updatePayload.paid_mode = null
            updatePayload.pay_date = null
            updatePayload.pay_reference_no = null
            updatePayload.payment_remarks = null
            updatePayload.paid_by = null
            updatePayload.paid_at = null
        }

        const [updated] = await client.update(monthlyAttendanceSummary)
            .set(updatePayload)
            .where(eq(monthlyAttendanceSummary.id, summary.id))
            .returning()

        // Mark eligible advances as adjusted in this month/year, or reset if none
        if (calc.advanceTotal > 0) {
            await client.update(employeeAdvances).set({
                status: 'adjusted',
                adjusted_in_month: summary.month,
                adjusted_in_year: summary.year,
            }).where(and(
                eq(employeeAdvances.profile_id, summary.profile_id),
                or(
                    and(
                        eq(employeeAdvances.status, 'pending'),
                        lte(employeeAdvances.date, endDate)
                    ),
                    and(
                        eq(employeeAdvances.status, 'adjusted'),
                        eq(employeeAdvances.adjusted_in_month, summary.month),
                        eq(employeeAdvances.adjusted_in_year, summary.year)
                    )
                )
            ))
        } else {
            await client.update(employeeAdvances).set({
                status: 'pending',
                adjusted_in_month: null,
                adjusted_in_year: null,
            }).where(and(
                eq(employeeAdvances.profile_id, summary.profile_id),
                eq(employeeAdvances.status, 'adjusted'),
                eq(employeeAdvances.adjusted_in_month, summary.month),
                eq(employeeAdvances.adjusted_in_year, summary.year)
            ))
        }

        // Sync carry-forward advance for next month (preserve paid-period lock ONLY when carry-forward amount is unchanged)
        const carryForwardParticulars = `Salary deficit carry-forward from ${MONTH_NAMES[summary.month - 1]} ${summary.year} payslip`
        const existingCarryForwards = await client.select({
            id: employeeAdvances.id,
            amount: employeeAdvances.amount,
            status: employeeAdvances.status,
            adjusted_in_month: employeeAdvances.adjusted_in_month,
            adjusted_in_year: employeeAdvances.adjusted_in_year,
        }).from(employeeAdvances).where(and(
            eq(employeeAdvances.profile_id, summary.profile_id),
            eq(employeeAdvances.particulars, carryForwardParticulars)
        ))

        const lockedPaidCf = existingCarryForwards.some((cf: any) =>
            cf.status === 'adjusted' &&
            cf.adjusted_in_year &&
            cf.adjusted_in_month &&
            paidFuturePeriods.has(cf.adjusted_in_year * 100 + cf.adjusted_in_month)
        )

        const existingCfTotal = Number(
            existingCarryForwards.reduce((sum: number, cf: any) => sum + (Number(cf.amount) || 0), 0).toFixed(2)
        )
        const targetCfTotal = calc.isNegative && calc.carryForwardAmount > 0
            ? Number(calc.carryForwardAmount.toFixed(2))
            : 0
        const cfAmountChanged = Math.abs(existingCfTotal - targetCfTotal) >= 0.01

        if (!lockedPaidCf || cfAmountChanged) {
            await client.delete(employeeAdvances).where(and(
                eq(employeeAdvances.profile_id, summary.profile_id),
                eq(employeeAdvances.particulars, carryForwardParticulars)
            ))

            if (targetCfTotal > 0) {
                let nextMonth = summary.month + 1
                let nextYear = summary.year
                if (nextMonth > 12) {
                    nextMonth = 1
                    nextYear += 1
                }
                const advanceDate = `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`

                await client.insert(employeeAdvances).values({
                    profile_id: summary.profile_id,
                    date: advanceDate,
                    amount: targetCfTotal.toFixed(2),
                    particulars: carryForwardParticulars,
                    status: 'pending',
                    created_by: summary.profile_id, // system-generated
                })
            }
        }

        // Cascade recalculation chronologically to any subsequent unpaid generated payslips
        if (cascade && futureSummaries.length > 0) {
            for (const nextSummary of futureSummaries) {
                const nextPeriod = nextSummary.year * 100 + nextSummary.month
                if (paidFuturePeriods.has(nextPeriod)) continue

                const nextSalarySetup = await this.getActiveSalaryForPeriod(
                    nextSummary.profile_id,
                    nextSummary.month,
                    nextSummary.year,
                    client
                )
                if (!nextSalarySetup) continue

                await this.applyPayslipCalculation({
                    summary: nextSummary,
                    salarySetup: nextSalarySetup,
                    resetPaymentFields: false,
                    cascade: false,
                    client,
                })
            }
        }

        return updated
    }

    // ==========================================
    // MONTHLY ATTENDANCE COMPILATION
    // ==========================================

    /** Compile monthly attendance for all employees or a specific employee */
    static async compileMonthlyAttendance(month: number, year: number, profileId?: string) {
        // Get all active employees or a specific employee
        const employees = await db.query.profiles.findMany({
            where: profileId
                ? eq(profiles.id, profileId)
                : eq(profiles.status, 'active'),
            columns: { id: true, full_name: true, email: true, joining_date: true }
        })

        const employeeIds = employees.map(e => e.id)
        if (employeeIds.length === 0) return []

        const startDate = `${year}-${String(month).padStart(2, '0')}-01`
        const lastDay = new Date(year, month, 0).getDate()
        const endDate = `${year}-${String(month).padStart(2, '0')}-${lastDay}`

        // Fetch office settings, closures, bulk attendance records, approved leaves, and existing summaries concurrently
        const [settings, closures, allAttendanceRecords, allLeaves, allExistingSummaries] = await Promise.all([
            SmartCache.getOfficeSettingsCached(),
            db.query.officeClosures.findMany({
                where: and(
                    gte(officeClosures.date, startDate),
                    lte(officeClosures.date, endDate)
                )
            }),
            db.query.attendance.findMany({
                where: and(
                    inArray(attendance.profile_id, employeeIds),
                    gte(attendance.date, startDate),
                    lte(attendance.date, endDate)
                )
            }),
            db.query.leaves.findMany({
                where: and(
                    inArray(leaves.profile_id, employeeIds),
                    eq(leaves.status, 'approved'),
                    lte(leaves.start_date, endDate),
                    gte(leaves.end_date, startDate)
                )
            }),
            db.query.monthlyAttendanceSummary.findMany({
                where: and(
                    inArray(monthlyAttendanceSummary.profile_id, employeeIds),
                    eq(monthlyAttendanceSummary.month, month),
                    eq(monthlyAttendanceSummary.year, year)
                ),
                with: {
                    payments: { columns: { id: true } }
                }
            })
        ])

        const defaultCheckIn = settings?.default_check_in || '10:00:00'
        const defaultCheckOut = settings?.default_check_out || '19:00:00'
        const offDays = (settings?.off_days as number[] | null) || [0] // Default Sunday off

        // Calculate scheduled hours per day
        const [inH, inM] = defaultCheckIn.split(':').map(Number)
        const [outH, outM] = defaultCheckOut.split(':').map(Number)
        const scheduledHoursPerDay = ((outH * 60 + outM) - (inH * 60 + inM)) / 60

        const closureDates = new Set(closures.map(c => c.date))

        // Calculate working days & required working days
        const totalWorkingDays = lastDay // Month calendar days is the default working days
        let requiredWorkingDays = 0
        for (let d = 1; d <= lastDay; d++) {
            const dateObj = new Date(year, month - 1, d)
            const dayOfWeek = dateObj.getDay()
            const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`
            if (!offDays.includes(dayOfWeek) && !closureDates.has(dateStr)) {
                requiredWorkingDays++
            }
        }

        const results = []

        for (const employee of employees) {
            // Check if summary already exists for this month in memory
            const existingSummary = allExistingSummaries.find(s => s.profile_id === employee.id)

            // If we are doing bulk compile (profileId is omitted) and existing has source === 'excel_upload', skip!
            if (!profileId && existingSummary) {
                const existingBD = existingSummary.salary_breakdown as Record<string, any> | null
                if (existingBD?.source === 'excel_upload') {
                    results.push(existingSummary)
                    continue
                }
            }

            const joiningDate = employee.joining_date ? String(employee.joining_date).slice(0, 10) : null

            // Do not create new draft summaries for months strictly before an employee's joining date
            if (joiningDate && joiningDate > endDate) {
                if (!profileId && !existingSummary) {
                    continue
                }

                if (existingSummary) {
                    const updated = await this.updateAndRecalculateSummary(existingSummary, {
                        totalWorkingDays,
                        presentDays: 0,
                        halfDays: 0,
                        absentDays: 0,
                        leaveDays: 0,
                        totalWorkingHours: 0,
                        totalExtraHours: 0,
                        extraDays: 0,
                        preJoiningDays: totalWorkingDays,
                        joiningDate,
                        source: 'compiled',
                    })
                    results.push(updated)
                } else {
                    const [newSummary] = await db.insert(monthlyAttendanceSummary).values({
                        profile_id: employee.id,
                        month,
                        year,
                        total_working_days: totalWorkingDays,
                        total_present_days: 0,
                        total_absent_days: 0,
                        total_half_days: 0,
                        total_leaves: 0,
                        total_working_hours: '0.00',
                        total_extra_hours: '0.00',
                        salary_breakdown: {
                            extra_days: 0,
                            pre_joining_days: totalWorkingDays,
                            joining_date: joiningDate,
                            source: 'compiled',
                        },
                        status: 'draft',
                    }).returning()
                    results.push(newSummary)
                }
                continue
            }

            const isMidMonthJoin = Boolean(joiningDate && joiningDate > startDate && joiningDate <= endDate)
            const firstEmployedDay = isMidMonthJoin && joiningDate ? Number(joiningDate.split('-')[2]) : 1
            const preJoiningDays = isMidMonthJoin ? Math.max(0, firstEmployedDay - 1) : 0
            const effectiveMonthStart = isMidMonthJoin && joiningDate ? joiningDate : startDate

            // Filter attendance records in memory (strictly on/after joining date when set)
            const records = allAttendanceRecords.filter(
                r => r.profile_id === employee.id && r.date >= effectiveMonthStart
            )

            // Filter approved leaves in memory
            const employeeLeaves = allLeaves.filter(l => l.profile_id === employee.id)

            // Count leave days within the employed portion of this month
            let leaveDays = 0
            for (const leave of employeeLeaves) {
                const effStart = leave.start_date < effectiveMonthStart ? effectiveMonthStart : leave.start_date
                const effEnd = leave.end_date > endDate ? endDate : leave.end_date
                if (effStart > effEnd) continue

                const [sY, sM, sD] = effStart.split('-').map(Number)
                const [eY, eM, eD] = effEnd.split('-').map(Number)
                const cur = new Date(sY, sM - 1, sD)
                const end = new Date(eY, eM - 1, eD)

                while (cur <= end) {
                    const y = cur.getFullYear()
                    const m = String(cur.getMonth() + 1).padStart(2, '0')
                    const d = String(cur.getDate()).padStart(2, '0')
                    const dateStr = `${y}-${m}-${d}`
                    const dayOfWeek = cur.getDay()

                    if (!offDays.includes(dayOfWeek) && !closureDates.has(dateStr)) {
                        // Check if an explicit attendance record overrides this leave day
                        const attRecord = records.find(r => r.date === dateStr)
                        const isOverriddenByAbsent = attRecord && (attRecord.status === 'absent' || (attRecord.remarks && attRecord.remarks.toLowerCase().includes('absent')))
                        const isOverriddenByPresent = attRecord && Boolean(attRecord.check_in)

                        if (!isOverriddenByAbsent && !isOverriddenByPresent) {
                            leaveDays += leave.is_half_day ? 0.5 : 1
                        }
                    }
                    cur.setDate(cur.getDate() + 1)
                }
            }

            // Add explicit leaves from attendance records (excluding those already in the leaves table to avoid double-counting)
            const explicitLeaves = records.filter(r => r.status === 'leave')
            for (const el of explicitLeaves) {
                const isOverriddenByAbsent = el.remarks && el.remarks.toLowerCase().includes('absent')
                const isOverriddenByPresent = Boolean(el.check_in)
                const hasLeaveTable = employeeLeaves.some(l => el.date >= l.start_date && el.date <= l.end_date)
                if (!hasLeaveTable && !isOverriddenByAbsent && !isOverriddenByPresent) {
                    leaveDays += el.is_half_day ? 0.5 : 1
                }
            }

            // Classify attendance records (ensure Present and Absent are mutually exclusive)
            const isSystemAbsentPlaceholder = (r: { remarks?: string | null }) =>
                (r.remarks || '').trim().toLowerCase() === 'system generated (absent)'

            const isRowMarkedAbsent = (r: {
                status: string
                remarks?: string | null
                check_in?: Date | string | null
                check_out?: Date | string | null
                date: string
            }) => {
                if (r.status === 'absent') return true
                const hasAbsentRemark = Boolean(r.remarks && r.remarks.toLowerCase().includes('absent'))
                if (hasAbsentRemark) {
                    // When a virtual absent placeholder was later filled with a verified/pending check-in,
                    // do not double-count it as absent alongside present.
                    if (r.check_in && (r.status === 'verified' || r.status === 'pending') && isSystemAbsentPlaceholder(r)) {
                        return false
                    }
                    return true
                }
                if (!r.check_in && !r.check_out) {
                    const [y, m, d] = r.date.split('-').map(Number)
                    const dayOfWeek = new Date(y, m - 1, d).getDay()
                    const isWeeklyOff = offDays.includes(dayOfWeek) || r.status === 'weekly_off'
                    const isHoliday = closureDates.has(r.date) || r.status === 'holiday'
                    const hasLeave = employeeLeaves.some(l => r.date >= l.start_date && r.date <= l.end_date) || r.status === 'leave'
                    if (!isWeeklyOff && !isHoliday && !hasLeave) {
                        return true
                    }
                }
                return false
            }

            const verifiedRecords = records.filter(
                r => r.check_in && (r.status === 'verified' || r.status === 'pending') && !isRowMarkedAbsent(r)
            )

            const extraRecords = verifiedRecords.filter(r => {
                if (r.is_extra_day) return true
                const dateObj = new Date(r.date)
                const dayOfWeek = dateObj.getDay()
                const isSundayOrHoliday = offDays.includes(dayOfWeek) || closureDates.has(r.date)
                return isSundayOrHoliday
            })

            const regularRecords = verifiedRecords.filter(r => !extraRecords.includes(r))

            const presentDays = regularRecords.filter(r => !r.is_half_day).length
            const halfDays = regularRecords.filter(r => r.is_half_day).length
            const extraDays = extraRecords.length

            const explicitAbsents = records.filter(r => isRowMarkedAbsent(r)).length
            
            // Count inferred absents on required working days (from employed start day onward) that have no attendance record AND no leave record
            let inferredAbsents = 0
            for (let d = firstEmployedDay; d <= lastDay; d++) {
                const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`
                const dateObj = new Date(year, month - 1, d)
                const dayOfWeek = dateObj.getDay()
                
                if (!offDays.includes(dayOfWeek) && !closureDates.has(dateStr)) {
                    const hasRecord = records.some(r => r.date === dateStr)
                    const hasLeave = employeeLeaves.some(l => {
                        const start = l.start_date
                        const end = l.end_date
                        return dateStr >= start && dateStr <= end
                    })
                    
                    if (!hasRecord && !hasLeave) {
                        inferredAbsents++
                    }
                }
            }
            const absentDays = explicitAbsents + inferredAbsents

            const totalWorkingHours = verifiedRecords.reduce((sum, r) => sum + (Number(r.working_hours) || 0), 0)
            // Extra hours are based on full days + half days * 0.5 scheduled hours
            const totalExtraHours = Math.max(0, totalWorkingHours - ((presentDays + halfDays * 0.5) * scheduledHoursPerDay))

            if (existingSummary) {
                const existingBD = existingSummary.salary_breakdown as Record<string, any> | null
                const existingExtraDays = existingBD?.extra_days || 0

                const hasChanges = true

                if (hasChanges) {
                    const updated = await this.updateAndRecalculateSummary(existingSummary, {
                        totalWorkingDays,
                        presentDays,
                        halfDays,
                        absentDays,
                        leaveDays: Math.round(leaveDays),
                        totalWorkingHours,
                        totalExtraHours,
                        extraDays,
                        preJoiningDays,
                        joiningDate,
                        source: 'compiled'
                    })
                    results.push(updated)
                } else {
                    results.push(existingSummary)
                }
            } else {
                const [newSummary] = await db.insert(monthlyAttendanceSummary).values({
                    profile_id: employee.id,
                    month,
                    year,
                    total_working_days: totalWorkingDays,
                    total_present_days: presentDays,
                    total_absent_days: absentDays,
                    total_half_days: halfDays,
                    total_leaves: Math.round(leaveDays),
                    total_working_hours: totalWorkingHours.toFixed(2),
                    total_extra_hours: totalExtraHours.toFixed(2),
                    salary_breakdown: {
                        extra_days: extraDays,
                        pre_joining_days: preJoiningDays,
                        joining_date: joiningDate,
                        source: 'compiled',
                    },
                    status: 'draft',
                }).returning()
                results.push(newSummary)
            }
        }

        return results
    }

    /** Get monthly summaries for a month/year */
    static async getMonthlySummaries(month: number, year: number) {
        // Fetch summaries and active setups concurrently to eliminate sequential DB roundtrips
        const [summaries, activeSetups] = await Promise.all([
            db.query.monthlyAttendanceSummary.findMany({
                where: and(
                    eq(monthlyAttendanceSummary.month, month),
                    eq(monthlyAttendanceSummary.year, year)
                ),
                with: {
                    profile: {
                        columns: { id: true, full_name: true, email: true, role: true, joining_date: true },
                        with: {
                            designation: {
                                columns: { name: true }
                            }
                        }
                    },
                    payments: true
                },
                orderBy: [desc(monthlyAttendanceSummary.created_at)],
            }),
            db.query.employeeSalarySetup.findMany({
                where: eq(employeeSalarySetup.is_active, true)
            })
        ])

        const activeSetupsMap = new Map<string, boolean>()

        // Check if an active setup exists and falls within target period:
        for (const setup of activeSetups) {
            const fromVal = setup.effective_from_year * 100 + setup.effective_from_month
            const targetVal = year * 100 + month
            if (fromVal <= targetVal) {
                if (!setup.effective_to_month || !setup.effective_to_year) {
                    activeSetupsMap.set(setup.profile_id, true)
                } else {
                    const toVal = setup.effective_to_year * 100 + setup.effective_to_month
                    if (targetVal <= toVal) {
                        activeSetupsMap.set(setup.profile_id, true)
                    }
                }
            }
        }

        const staleMap = new Map<string, { needs_recompile: boolean; recompile_reason: string }>()

        if (summaries.length > 0) {
            const lastDay = new Date(year, month, 0).getDate()
            const startDate = `${year}-${String(month).padStart(2, '0')}-01`
            const endDate = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`

            const employeeIds = summaries.map(s => s.profile_id)

            // Find the earliest updated_at / created_at among summaries
            const minTimestamp = Math.min(
                ...summaries.map(s => new Date(s.updated_at || s.created_at || 0).getTime())
            )
            const minSummaryDate = new Date(minTimestamp)

            try {
                // Fetch attendance, leaves updated after minSummaryDate, and adjusted advances for this month/year
                const [recentAttendance, recentLeaves, monthAdjustedAdvances] = await Promise.all([
                    db.query.attendance.findMany({
                        where: and(
                            inArray(attendance.profile_id, employeeIds),
                            gte(attendance.date, startDate),
                            lte(attendance.date, endDate),
                            gt(attendance.updated_at, minSummaryDate)
                        ),
                        columns: {
                            profile_id: true,
                            date: true,
                            updated_at: true,
                        }
                    }),
                    db.query.leaves.findMany({
                        where: and(
                            inArray(leaves.profile_id, employeeIds),
                            lte(leaves.start_date, endDate),
                            gte(leaves.end_date, startDate),
                            gt(leaves.updated_at, minSummaryDate)
                        ),
                        columns: {
                            profile_id: true,
                            start_date: true,
                            end_date: true,
                            updated_at: true,
                        }
                    }),
                    db.query.employeeAdvances.findMany({
                        where: and(
                            inArray(employeeAdvances.profile_id, employeeIds),
                            eq(employeeAdvances.status, 'adjusted'),
                            eq(employeeAdvances.adjusted_in_month, month),
                            eq(employeeAdvances.adjusted_in_year, year)
                        ),
                        columns: {
                            profile_id: true,
                            amount: true,
                        }
                    })
                ])

                const adjustedSumByProfile = new Map<string, number>()
                for (const adv of monthAdjustedAdvances) {
                    adjustedSumByProfile.set(
                        adv.profile_id,
                        (adjustedSumByProfile.get(adv.profile_id) || 0) + (Number(adv.amount) || 0)
                    )
                }

                for (const s of summaries) {
                    const sTime = new Date(s.updated_at || s.created_at || 0).getTime()
                    // 1000ms buffer to avoid false positives from clock differences during compilation
                    const hasRecentAttendance = recentAttendance.some(
                        a => a.profile_id === s.profile_id && a.updated_at && new Date(a.updated_at).getTime() > sTime + 1000
                    )
                    const hasRecentLeaves = recentLeaves.some(
                        l => l.profile_id === s.profile_id && l.updated_at && new Date(l.updated_at).getTime() > sTime + 1000
                    )
                    const isUnpaidGenerated = s.status === 'payslip_generated' &&
                        (Number(s.paid_amount) || 0) <= 0 &&
                        (!s.payments || s.payments.length === 0)
                    const hasAdvanceMismatch = isUnpaidGenerated &&
                        Math.abs((adjustedSumByProfile.get(s.profile_id) || 0) - (Number(s.advance_recovery) || 0)) > 0.01
                    const empJoinDate = (s.profile as any)?.joining_date ? String((s.profile as any).joining_date).slice(0, 10) : null
                    const bdJoinDate = (s.salary_breakdown as any)?.joining_date ? String((s.salary_breakdown as any).joining_date).slice(0, 10) : null
                    const hasJoiningDateChange = Boolean(
                        (empJoinDate && empJoinDate > startDate && bdJoinDate !== empJoinDate) ||
                        (bdJoinDate && bdJoinDate > startDate && bdJoinDate !== empJoinDate)
                    )

                    if (hasAdvanceMismatch) {
                        staleMap.set(s.profile_id, {
                            needs_recompile: true,
                            recompile_reason: 'Adjusted advances were modified or deleted after payslip generation'
                        })
                    } else if (hasJoiningDateChange) {
                        staleMap.set(s.profile_id, {
                            needs_recompile: true,
                            recompile_reason: 'Joining date changed after compilation'
                        })
                    } else if (hasRecentAttendance && hasRecentLeaves) {
                        staleMap.set(s.profile_id, {
                            needs_recompile: true,
                            recompile_reason: 'Attendance and leave records were edited after compilation'
                        })
                    } else if (hasRecentAttendance) {
                        staleMap.set(s.profile_id, {
                            needs_recompile: true,
                            recompile_reason: 'Attendance records were edited after compilation'
                        })
                    } else if (hasRecentLeaves) {
                        staleMap.set(s.profile_id, {
                            needs_recompile: true,
                            recompile_reason: 'Leave status or dates were edited after compilation'
                        })
                    }
                }
            } catch (err) {
                console.warn('[SalaryService.getMonthlySummaries] Failed to check for stale summaries:', err)
            }
        }

        return summaries.map(s => {
            const staleInfo = staleMap.get(s.profile_id)
            return {
                ...s,
                has_salary_setup: activeSetupsMap.get(s.profile_id) || false,
                needs_recompile: staleInfo?.needs_recompile || false,
                recompile_reason: staleInfo?.recompile_reason || null,
            }
        })
    }

    // ==========================================
    // SET FOR SALARY
    // ==========================================

    /** Mark summaries as confirmed for salary */
    static async setForSalary(ids: string[], confirmedBy: string) {
        const updated = await db.update(monthlyAttendanceSummary).set({
            status: 'set_for_salary',
            set_for_salary_by: confirmedBy,
            set_for_salary_at: new Date(),
            updated_at: new Date(),
        }).where(and(
            inArray(monthlyAttendanceSummary.id, ids),
            eq(monthlyAttendanceSummary.status, 'draft')
        )).returning()

        return updated
    }

    // ==========================================
    // PAYSLIP GENERATION
    // ==========================================

    /** Generate payslips for confirmed summaries */
    static async generatePayslips(ids: string[]) {
        const summaries = await db.query.monthlyAttendanceSummary.findMany({
            where: and(
                inArray(monthlyAttendanceSummary.id, ids),
                eq(monthlyAttendanceSummary.status, 'set_for_salary')
            ),
            with: {
                profile: {
                    columns: { full_name: true, email: true }
                }
            }
        })

        if (summaries.length === 0) {
            throw new TRPCError({
                code: 'BAD_REQUEST',
                message: 'No valid summaries found for payslip generation. Ensure records are marked "Set for Salary".'
            })
        }

        // Pre-fetch all salary setups in a single query to eliminate N+1 queries
        const profileIds = summaries.map(s => s.profile_id)
        const allSalarySetups = await db.query.employeeSalarySetup.findMany({
            where: inArray(employeeSalarySetup.profile_id, profileIds),
            orderBy: [desc(employeeSalarySetup.effective_from_year), desc(employeeSalarySetup.effective_from_month)],
        })

        // Process chronologically so earlier months absorb advances and cascade carry-forwards to later months
        const sortedSummaries = [...summaries].sort(
            (a, b) => (a.year * 100 + a.month) - (b.year * 100 + b.month)
        )

        const results = []

        for (const summary of sortedSummaries) {
            // Find applicable salary setup in-memory
            const employeeSetups = allSalarySetups.filter(s => s.profile_id === summary.profile_id)
            let salarySetup = null
            for (const setup of employeeSetups) {
                const fromVal = setup.effective_from_year * 100 + setup.effective_from_month
                const targetVal = summary.year * 100 + summary.month

                if (fromVal > targetVal) continue

                if (!setup.effective_to_month || !setup.effective_to_year) {
                    salarySetup = setup // ongoing
                    break
                }

                const toVal = setup.effective_to_year * 100 + setup.effective_to_month
                if (targetVal <= toVal) {
                    salarySetup = setup
                    break
                }
            }

            if (!salarySetup) {
                // Skip employees without salary setup — don't fail entire batch
                results.push({
                    ...summary,
                    error: 'No salary setup found for this period'
                })
                continue
            }

            const updated = await this.applyPayslipCalculation({
                summary,
                salarySetup,
                resetPaymentFields: false,
                cascade: true,
                client: db,
            })

            results.push(updated)
        }

        return results
    }

    /** Get individual payslip detail */
    static async getPayslipDetail(summaryId: string) {
        const summary = await db.query.monthlyAttendanceSummary.findFirst({
            where: eq(monthlyAttendanceSummary.id, summaryId),
            with: {
                profile: {
                    columns: { full_name: true, email: true, role: true },
                    with: {
                        designation: {
                            columns: { name: true }
                        }
                    }
                },
                payments: {
                    orderBy: [desc(salaryPayments.pay_date), desc(salaryPayments.created_at)]
                }
            }
        })

        if (!summary) {
            throw new TRPCError({ code: 'NOT_FOUND', message: 'Payslip not found' })
        }

        return summary
    }

    /** Get payslips for an employee (self-service) */
    static async getMyPayslips(profileId: string, month: number, year: number) {
        const summaries = await db.query.monthlyAttendanceSummary.findMany({
            where: and(
                eq(monthlyAttendanceSummary.profile_id, profileId),
                eq(monthlyAttendanceSummary.month, month),
                eq(monthlyAttendanceSummary.year, year),
                eq(monthlyAttendanceSummary.status, 'payslip_generated')
            ),
            with: {
                profile: {
                    columns: { full_name: true, email: true, role: true },
                    with: {
                        designation: {
                            columns: { name: true }
                        }
                    }
                },
                payments: {
                    orderBy: [desc(salaryPayments.pay_date), desc(salaryPayments.created_at)]
                }
            },
            orderBy: [desc(monthlyAttendanceSummary.created_at)],
        })

        return summaries
    }

    /** Get individual payslip detail for an employee (self-service with ownership check) */
    static async getMyPayslipDetail(summaryId: string, profileId: string) {
        const summary = await db.query.monthlyAttendanceSummary.findFirst({
            where: and(
                eq(monthlyAttendanceSummary.id, summaryId),
                eq(monthlyAttendanceSummary.profile_id, profileId)
            ),
            with: {
                profile: {
                    columns: { full_name: true, email: true, role: true },
                    with: {
                        designation: {
                            columns: { name: true }
                        }
                    }
                },
                payments: {
                    orderBy: [desc(salaryPayments.pay_date), desc(salaryPayments.created_at)]
                }
            }
        })

        if (!summary) {
            throw new TRPCError({ code: 'NOT_FOUND', message: 'Payslip not found' })
        }

        return summary
    }

    /** Mark salary as paid and record payment details */
    static async markSalaryPaid({
        summaryId,
        paidAmount,
        paidMode,
        payDate,
        payReferenceNo,
        paymentRemarks,
        paidBy,
    }: {
        summaryId: string
        paidAmount: number
        paidMode: string
        payDate: string
        payReferenceNo?: string
        paymentRemarks?: string
        paidBy: string
    }) {
        const summary = await db.query.monthlyAttendanceSummary.findFirst({
            where: eq(monthlyAttendanceSummary.id, summaryId),
            with: {
                payments: true
            }
        })

        if (!summary) {
            throw new TRPCError({ code: 'NOT_FOUND', message: 'Payslip summary not found' })
        }
        if (summary.status !== 'payslip_generated') {
            throw new TRPCError({ code: 'BAD_REQUEST', message: 'Payslip must be generated before marking as paid' })
        }

        const netSalary = Number(summary.take_home) || 0
        const existingPaymentsSum = summary.payments?.reduce((s, p) => s + (Number(p.amount) || 0), 0) || 0
        const remainingBalance = netSalary - existingPaymentsSum

        if (Number(paidAmount.toFixed(2)) > Number(remainingBalance.toFixed(2))) {
            throw new TRPCError({
                code: 'BAD_REQUEST',
                message: `Payment amount of ${paidAmount} exceeds the remaining balance of ${remainingBalance}`
            })
        }

        // 1. Insert new payment record
        await db.insert(salaryPayments).values({
            summary_id: summaryId,
            amount: String(paidAmount),
            paid_mode: paidMode,
            pay_date: payDate,
            pay_reference_no: payReferenceNo || null,
            payment_remarks: paymentRemarks || null,
            paid_by: paidBy,
            created_at: new Date(),
            updated_at: new Date()
        })

        // 2. Calculate new total paid
        const newTotalPaid = existingPaymentsSum + paidAmount

        // 3. Update monthlyAttendanceSummary with denormalized payment details
        const [updated] = await db.update(monthlyAttendanceSummary).set({
            paid_amount: String(newTotalPaid),
            paid_mode: paidMode,
            pay_date: payDate,
            pay_reference_no: payReferenceNo || null,
            payment_remarks: paymentRemarks || null,
            paid_by: paidBy,
            paid_at: new Date(),
            updated_at: new Date(),
        }).where(eq(monthlyAttendanceSummary.id, summaryId)).returning()

        return updated
    }

    /** Get salary passbook/paybook for an employee (self-service, identical ledger to admin Salary Book) */
    static async getMyPaybook(
        profileId: string,
        filters?: {
            fromMonth?: number
            fromYear?: number
            toMonth?: number
            toYear?: number
        }
    ) {
        return await this.getSalaryBook({
            profileId,
            fromMonth: filters?.fromMonth,
            fromYear: filters?.fromYear,
            toMonth: filters?.toMonth,
            toYear: filters?.toYear,
        })
    }

    // ==========================================
    // BULK UPLOAD MONTHLY SUMMARY
    // ==========================================

    /** Bulk upload monthly attendance summary from Excel */
    static async bulkUploadMonthlySummary({
        month,
        year,
        records,
        uploadedBy,
        uploaderName,
        preview = false
    }: {
        month: number
        year: number
        records: Array<{
            profileId: string
            totalWorkingDays: number
            totalPresent: number
            totalHalfDays: number
            totalAbsent: number
            totalLeaves: number
            extraDays: number
        }>
        uploadedBy: string
        uploaderName: string
        preview?: boolean
    }): Promise<{
        inserted: number
        updated: number
        skipped: number
        errors: string[]
        toInsert?: number
        toUpdate?: number
        previewDetails?: Array<{
            profileId: string
            action: 'Insert' | 'Update' | 'Skip'
            details: string
            reason?: string
        }>
    }> {
        let inserted = 0
        let updated = 0
        let skipped = 0
        const errors: string[] = []
        const previewDetails: Array<{
            profileId: string
            action: 'Insert' | 'Update' | 'Skip'
            details: string
            reason?: string
        }> = []
        const summariesToRecalculate: Array<{ existing: any; record: any }> = []

        try {
            const profileIds = [...new Set(records.map(r => r.profileId))]

            // Fetch existing summaries in a single bulk query
            const existingMap = new Map<string, any>()
            if (profileIds.length > 0) {
                const existingSummaries = await db.query.monthlyAttendanceSummary.findMany({
                    where: and(
                        inArray(monthlyAttendanceSummary.profile_id, profileIds),
                        eq(monthlyAttendanceSummary.month, month),
                        eq(monthlyAttendanceSummary.year, year)
                    )
                })
                for (const s of existingSummaries) {
                    existingMap.set(s.profile_id, s)
                }
            }

            const summariesToInsert: any[] = []
            const summariesToUpdate: Array<{ id: string; values: any }> = []

            for (const record of records) {
                try {
                    const existing = existingMap.get(record.profileId)

                    if (existing) {
                        const existingBD = existing.salary_breakdown as Record<string, any> | null
                        const existingExtraDays = existingBD?.extra_days || 0
                        const hasChanges = true

                        if (hasChanges) {
                            if (existing.status === 'draft' || existing.status === 'set_for_salary') {
                                const currentBD = (existing.salary_breakdown as Record<string, any>) || {}
                                summariesToUpdate.push({
                                    id: existing.id,
                                    values: {
                                        total_working_days: record.totalWorkingDays,
                                        total_present_days: record.totalPresent,
                                        total_half_days: record.totalHalfDays,
                                        total_absent_days: record.totalAbsent,
                                        total_leaves: record.totalLeaves,
                                        salary_breakdown: {
                                            ...currentBD,
                                            extra_days: record.extraDays,
                                            source: 'excel_upload'
                                        },
                                        updated_at: new Date(),
                                    }
                                })
                                updated++
                                if (preview) {
                                    previewDetails.push({
                                        profileId: record.profileId,
                                        action: 'Update',
                                        details: `Present: ${record.totalPresent}, Absent: ${record.totalAbsent}, Leave: ${record.totalLeaves}, Half Day: ${record.totalHalfDays}, Working Days: ${record.totalWorkingDays}, Extra Days: ${record.extraDays}`
                                    })
                                }
                            } else if (existing.status === 'payslip_generated') {
                                summariesToRecalculate.push({
                                    existing,
                                    record
                                })
                                updated++
                                if (preview) {
                                    previewDetails.push({
                                        profileId: record.profileId,
                                        action: 'Update',
                                        details: `Present: ${record.totalPresent}, Absent: ${record.totalAbsent}, Leave: ${record.totalLeaves}, Half Day: ${record.totalHalfDays}, Working Days: ${record.totalWorkingDays}, Extra Days: ${record.extraDays} (Recalculating Payslip)`
                                    })
                                }
                            }
                        } else {
                            skipped++
                            if (preview) {
                                previewDetails.push({
                                    profileId: record.profileId,
                                    action: 'Skip',
                                    details: '',
                                    reason: `Existing record status is ${existing.status} and has no changes`
                                })
                            }
                        }
                    } else {
                        summariesToInsert.push({
                            profile_id: record.profileId,
                            month,
                            year,
                            total_working_days: record.totalWorkingDays,
                            total_present_days: record.totalPresent,
                            total_half_days: record.totalHalfDays,
                            total_absent_days: record.totalAbsent,
                            total_leaves: record.totalLeaves,
                            salary_breakdown: { extra_days: record.extraDays, source: 'excel_upload' },
                            status: 'draft',
                        })
                        inserted++
                        if (preview) {
                            previewDetails.push({
                                profileId: record.profileId,
                                action: 'Insert',
                                details: `Present: ${record.totalPresent}, Absent: ${record.totalAbsent}, Leave: ${record.totalLeaves}, Half Day: ${record.totalHalfDays}, Working Days: ${record.totalWorkingDays}, Extra Days: ${record.extraDays}`
                            })
                        }
                    }
                } catch (err: any) {
                    errors.push(`Failed to process record for profile ${record.profileId}: ${err.message}`)
                    if (preview) {
                        previewDetails.push({
                            profileId: record.profileId,
                            action: 'Skip',
                            details: '',
                            reason: err.message || 'Validation error'
                        })
                    }
                }
            }

            // If preview mode, return predicted insertion and update numbers instantly without writing anything
            if (preview) {
                return {
                    inserted: 0,
                    updated: 0,
                    skipped,
                    errors,
                    toInsert: summariesToInsert.length,
                    toUpdate: summariesToUpdate.length + summariesToRecalculate.length,
                    previewDetails
                }
            }

            // Run insertions and updates inside a single database transaction
            if (summariesToInsert.length > 0 || summariesToUpdate.length > 0 || summariesToRecalculate.length > 0) {
                await db.transaction(async (tx) => {
                    if (summariesToInsert.length > 0) {
                        await tx.insert(monthlyAttendanceSummary).values(summariesToInsert)
                    }
                    if (summariesToUpdate.length > 0) {
                        for (const update of summariesToUpdate) {
                            await tx.update(monthlyAttendanceSummary).set(update.values).where(eq(monthlyAttendanceSummary.id, update.id))
                        }
                    }
                    if (summariesToRecalculate.length > 0) {
                        for (const item of summariesToRecalculate) {
                            await this.updateAndRecalculateSummary(
                                item.existing,
                                {
                                    totalWorkingDays: item.record.totalWorkingDays,
                                    presentDays: item.record.totalPresent,
                                    halfDays: item.record.totalHalfDays,
                                    absentDays: item.record.totalAbsent,
                                    leaveDays: item.record.totalLeaves,
                                    totalWorkingHours: 0,
                                    totalExtraHours: 0,
                                    extraDays: item.record.extraDays,
                                    source: 'excel_upload'
                                },
                                tx
                            )
                        }
                    }
                })
            }

        } catch (setupErr: any) {
            errors.push(`General setup error in monthly bulk upload: ${setupErr.message}`)
        }

        // Log activity
        if (!preview && (inserted > 0 || updated > 0)) {
            const { activities } = await import('@/lib/db/schema')
            await db.insert(activities).values({
                user_id: uploadedBy,
                activity_type: 'data_create',
                module: 'attendance',
                description: `Bulk uploaded monthly summary for ${MONTH_NAMES[month - 1]} ${year}: ${inserted} new, ${updated} updated, ${skipped} skipped — by ${uploaderName}`,
            })
        }

        return { inserted, updated, skipped, errors }
    }

    // ==========================================
    // ADMIN / MODERATOR SALARY BOOK (PASSBOOK)
    // ==========================================

    /** Get all non-deleted staff profiles for Salary Book dropdown (active first) */
    static async getSalaryBookEmployees() {
        const rows = await db.query.profiles.findMany({
            where: ne(profiles.status, 'deleted'),
            columns: {
                id: true,
                full_name: true,
                email: true,
                mobile_no: true,
                role: true,
                status: true,
                avatar_url: true,
            },
            with: {
                designation: {
                    columns: { name: true }
                }
            },
            orderBy: [asc(profiles.full_name)],
        })

        return rows
            .map(r => ({
                id: r.id,
                full_name: r.full_name,
                email: r.email,
                mobile_no: r.mobile_no,
                role: r.role,
                status: r.status,
                avatar_url: r.avatar_url,
                designation_name: r.designation?.name || null,
            }))
            .sort((a, b) => {
                if (a.status === 'active' && b.status !== 'active') return -1
                if (a.status !== 'active' && b.status === 'active') return 1
                return (a.full_name || '').localeCompare(b.full_name || '')
            })
    }

    /** Pure bank-passbook ledger builder from payslips, advances, and salary payments */
    static buildSalaryBookLedger({
        summaries,
        advances,
        fromMonth,
        fromYear,
        toMonth,
        toYear,
    }: {
        summaries: Array<{
            id: string
            month: number
            year: number
            total_working_days?: number
            total_present_days?: number
            total_absent_days?: number
            total_half_days?: number
            total_leaves?: number
            gross_salary?: string | number | null
            absence_deduction?: string | number | null
            net_salary?: string | number | null
            advance_recovery?: string | number | null
            take_home?: string | number | null
            salary_breakdown?: any
            updated_at?: Date | string | null
            created_at?: Date | string | null
            payments?: Array<{
                id: string
                amount: string | number
                paid_mode: string
                pay_date: string
                pay_reference_no?: string | null
                payment_remarks?: string | null
                created_at?: Date | string | null
            }>
        }>
        advances: Array<{
            id: string
            date: string
            amount: string | number
            particulars: string
            status: string
            adjusted_in_month?: number | null
            adjusted_in_year?: number | null
            created_at?: Date | string | null
        }>
        fromMonth?: number
        fromYear?: number
        toMonth?: number
        toYear?: number
    }) {
        type RawEvent = {
            id: string
            date: string
            sortOrder: number
            createdMs: number
            secondaryDate: string | null
            type: 'advance' | 'salary' | 'payment'
            title: string
            particulars: string
            month: number | null
            year: number | null
            grossEarning: number
            deduction: number
            netEarning: number
            advanceTaken: number
            advanceRecovered: number
            regularAdvanceRecovered: number
            carryForwardRecovered: number
            carryForwardGenerated: number
            takeHome: number
            paidAmount: number
            statusLabel: string
            balanceDelta: number
        }

        const rawEvents: RawEvent[] = []
        let pendingAdvanceBalance = 0

        for (const adv of advances) {
            const amt = Number(adv.amount) || 0
            if (adv.status === 'pending') {
                pendingAdvanceBalance += amt
            }
            // Carry-forward rows are internal transfers of an already-recorded advance deficit, not fresh cash advances
            if (adv.particulars?.startsWith('Salary deficit carry-forward from')) {
                continue
            }

            const [yStr, mStr] = (adv.date || '').split('-')
            const statusLabel = adv.status === 'adjusted' && adv.adjusted_in_month && adv.adjusted_in_year
                ? `Adjusted (${MONTH_NAMES[adv.adjusted_in_month - 1]?.slice(0, 3) || adv.adjusted_in_month} ${adv.adjusted_in_year})`
                : 'Pending'

            rawEvents.push({
                id: `adv-${adv.id}`,
                date: adv.date,
                sortOrder: 1,
                createdMs: adv.created_at ? new Date(adv.created_at).getTime() : 0,
                secondaryDate: null,
                type: 'advance',
                title: 'Advance Taken',
                particulars: adv.particulars || 'Advance',
                month: Number(mStr) || null,
                year: Number(yStr) || null,
                grossEarning: 0,
                deduction: 0,
                netEarning: 0,
                advanceTaken: Number(amt.toFixed(2)),
                advanceRecovered: 0,
                regularAdvanceRecovered: 0,
                carryForwardRecovered: 0,
                carryForwardGenerated: 0,
                takeHome: 0,
                paidAmount: 0,
                statusLabel,
                balanceDelta: -amt,
            })
        }

        for (const s of summaries) {
            const bd = (s.salary_breakdown as Record<string, any> | null) || null
            const lastDay = new Date(s.year, s.month, 0).getDate()
            const monthEndDate = `${s.year}-${String(s.month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
            const monthName = MONTH_NAMES[s.month - 1] || String(s.month)

            const grossEarning = bd
                ? (Number(bd.gross_salary ?? s.gross_salary ?? 0) + Number(bd.extra_day_payment || 0))
                : (Number(s.gross_salary) || 0)
            const absenceAndOtherDed = bd
                ? (Number(s.absence_deduction ?? bd.absence_deduction ?? 0) + Number(bd.other_deductions || 0))
                : (Number(s.absence_deduction) || 0)
            const netEarning = Number(s.net_salary ?? (grossEarning - absenceAndOtherDed)) || 0

            const regularAdvRec = bd?.carry_forward_recovery !== undefined
                ? Number(bd.advance_recovery || 0)
                : Number(s.advance_recovery ?? bd?.advance_recovery ?? 0)
            const cfRec = Number(bd?.carry_forward_recovery || 0)
            const totalAdvRec = Number(s.advance_recovery ?? bd?.total_advance_recovery ?? (regularAdvRec + cfRec)) || 0
            const cfGenerated = Number(bd?.carry_forward || 0)
            const takeHome = Number(s.take_home) || 0
            const extraDays = Number(bd?.extra_days || 0)

            const payments = s.payments || []
            const paidForSlip = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)

            let salaryStatus = 'Unpaid'
            if (takeHome === 0 && totalAdvRec > 0) {
                salaryStatus = cfGenerated > 0 ? 'Adjusted + CF' : 'Adjusted via Adv.'
            } else if (paidForSlip >= takeHome && takeHome > 0) {
                salaryStatus = 'Paid'
            } else if (paidForSlip > 0) {
                salaryStatus = 'Partially Paid'
            }

            const attendanceDetail = `P: ${s.total_present_days ?? 0}, A: ${s.total_absent_days ?? 0}, H: ${s.total_half_days ?? 0}, L: ${s.total_leaves ?? 0}${extraDays > 0 ? `, Ex: ${extraDays}` : ''}`
            const genDate = s.updated_at || s.created_at
            const secondaryDate = genDate ? new Date(genDate).toISOString().slice(0, 10) : null

            rawEvents.push({
                id: `sal-${s.id}`,
                date: monthEndDate,
                sortOrder: 2,
                createdMs: genDate ? new Date(genDate).getTime() : 0,
                secondaryDate,
                type: 'salary',
                title: `${monthName} ${s.year} Salary`,
                particulars: attendanceDetail,
                month: s.month,
                year: s.year,
                grossEarning: Number(grossEarning.toFixed(2)),
                deduction: Number(absenceAndOtherDed.toFixed(2)),
                netEarning: Number(netEarning.toFixed(2)),
                advanceTaken: 0,
                advanceRecovered: Number(totalAdvRec.toFixed(2)),
                regularAdvanceRecovered: Number(regularAdvRec.toFixed(2)),
                carryForwardRecovered: Number(cfRec.toFixed(2)),
                carryForwardGenerated: Number(cfGenerated.toFixed(2)),
                takeHome: Number(takeHome.toFixed(2)),
                paidAmount: 0,
                statusLabel: salaryStatus,
                balanceDelta: netEarning,
            })

            for (const pm of payments) {
                const paidAmt = Number(pm.amount) || 0
                if (paidAmt <= 0) continue
                const modeLabel = (pm.paid_mode || 'paid').replace(/_/g, ' ').toUpperCase()
                const parts = [
                    modeLabel,
                    pm.pay_reference_no ? `Ref: ${pm.pay_reference_no}` : null,
                    pm.payment_remarks || null,
                ].filter(Boolean)

                rawEvents.push({
                    id: `pay-${pm.id}`,
                    date: pm.pay_date,
                    sortOrder: 3,
                    createdMs: pm.created_at ? new Date(pm.created_at).getTime() : 0,
                    secondaryDate: null,
                    type: 'payment',
                    title: `Payment (${monthName.slice(0, 3)} ${s.year})`,
                    particulars: parts.join(' · '),
                    month: s.month,
                    year: s.year,
                    grossEarning: 0,
                    deduction: 0,
                    netEarning: 0,
                    advanceTaken: 0,
                    advanceRecovered: 0,
                    regularAdvanceRecovered: 0,
                    carryForwardRecovered: 0,
                    carryForwardGenerated: 0,
                    takeHome: 0,
                    paidAmount: Number(paidAmt.toFixed(2)),
                    statusLabel: 'Paid',
                    balanceDelta: -paidAmt,
                })
            }
        }

        rawEvents.sort((a, b) => {
            if (a.date !== b.date) return a.date.localeCompare(b.date)
            if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder
            return a.createdMs - b.createdMs
        })

        const fromDateStr = fromYear && fromMonth
            ? `${fromYear}-${String(fromMonth).padStart(2, '0')}-01`
            : null
        const toDateStr = toYear && toMonth
            ? `${toYear}-${String(toMonth).padStart(2, '0')}-${String(new Date(toYear, toMonth, 0).getDate()).padStart(2, '0')}`
            : null

        let running = 0
        let openingBalance = 0
        let hasSetOpening = false

        let lifetimeGross = 0
        let lifetimeDeductions = 0
        let lifetimeNet = 0
        let lifetimeAdvances = 0
        let lifetimePaid = 0

        let periodGross = 0
        let periodDeductions = 0
        let periodNet = 0
        let periodTakeHome = 0
        let periodAdvances = 0
        let periodAdvanceRecovered = 0
        let periodCarryForwardGenerated = 0
        let periodPaid = 0

        const entries: Array<RawEvent & { runningBalance: number }> = []

        for (const ev of rawEvents) {
            lifetimeGross += ev.grossEarning
            lifetimeDeductions += ev.deduction
            lifetimeNet += ev.netEarning
            lifetimeAdvances += ev.advanceTaken
            lifetimePaid += ev.paidAmount

            const beforeFrom = fromDateStr ? ev.date < fromDateStr : false
            const afterTo = toDateStr ? ev.date > toDateStr : false

            if (!beforeFrom && !hasSetOpening) {
                openingBalance = Number(running.toFixed(2))
                hasSetOpening = true
            }

            running += ev.balanceDelta

            if (!beforeFrom && !afterTo) {
                periodGross += ev.grossEarning
                periodDeductions += ev.deduction
                periodNet += ev.netEarning
                periodTakeHome += ev.takeHome
                periodAdvances += ev.advanceTaken
                periodAdvanceRecovered += ev.advanceRecovered
                periodCarryForwardGenerated += ev.carryForwardGenerated
                periodPaid += ev.paidAmount

                entries.push({
                    ...ev,
                    runningBalance: Number(running.toFixed(2)),
                })
            }
        }

        if (!hasSetOpening) {
            openingBalance = Number(running.toFixed(2))
        }

        const closingBalance = entries.length > 0
            ? entries[entries.length - 1].runningBalance
            : openingBalance

        const overallAmountDue = Number((lifetimeNet - lifetimeAdvances - lifetimePaid).toFixed(2))

        return {
            openingBalance,
            entries,
            summary: {
                totalGrossEarning: Number(periodGross.toFixed(2)),
                totalDeductions: Number(periodDeductions.toFixed(2)),
                totalNetEarning: Number(periodNet.toFixed(2)),
                totalTakeHome: Number(periodTakeHome.toFixed(2)),
                totalAdvancesTaken: Number(periodAdvances.toFixed(2)),
                totalAdvanceRecovered: Number(periodAdvanceRecovered.toFixed(2)),
                totalCarryForwardGenerated: Number(periodCarryForwardGenerated.toFixed(2)),
                totalPaid: Number(periodPaid.toFixed(2)),
                closingBalance: Number(closingBalance.toFixed(2)),
                pendingAdvanceBalance: Number(pendingAdvanceBalance.toFixed(2)),
                overallAmountDue,
                lifetimeGrossEarning: Number(lifetimeGross.toFixed(2)),
                lifetimeDeductions: Number(lifetimeDeductions.toFixed(2)),
                lifetimeNetEarning: Number(lifetimeNet.toFixed(2)),
                lifetimeAdvancesTaken: Number(lifetimeAdvances.toFixed(2)),
                lifetimePaid: Number(lifetimePaid.toFixed(2)),
            }
        }
    }

    /** Fetch full Salary Book passbook for a staff member and optional month/year range */
    static async getSalaryBook({
        profileId,
        fromMonth,
        fromYear,
        toMonth,
        toYear,
    }: {
        profileId: string
        fromMonth?: number
        fromYear?: number
        toMonth?: number
        toYear?: number
    }) {
        const [employee, summaries, advances] = await Promise.all([
            db.query.profiles.findFirst({
                where: eq(profiles.id, profileId),
                columns: {
                    id: true,
                    full_name: true,
                    email: true,
                    mobile_no: true,
                    role: true,
                    status: true,
                    avatar_url: true,
                },
                with: {
                    designation: {
                        columns: { name: true }
                    }
                }
            }),
            db.query.monthlyAttendanceSummary.findMany({
                where: and(
                    eq(monthlyAttendanceSummary.profile_id, profileId),
                    eq(monthlyAttendanceSummary.status, 'payslip_generated')
                ),
                with: {
                    payments: {
                        orderBy: [asc(salaryPayments.pay_date), asc(salaryPayments.created_at)]
                    }
                },
                orderBy: [asc(monthlyAttendanceSummary.year), asc(monthlyAttendanceSummary.month)],
            }),
            db.query.employeeAdvances.findMany({
                where: eq(employeeAdvances.profile_id, profileId),
                orderBy: [asc(employeeAdvances.date), asc(employeeAdvances.created_at)],
            }),
        ])

        if (!employee) {
            throw new TRPCError({ code: 'NOT_FOUND', message: 'Staff member not found' })
        }

        const ledger = this.buildSalaryBookLedger({
            summaries,
            advances,
            fromMonth,
            fromYear,
            toMonth,
            toYear,
        })

        return {
            employee: {
                id: employee.id,
                full_name: employee.full_name,
                email: employee.email,
                mobile_no: employee.mobile_no,
                role: employee.role,
                status: employee.status,
                avatar_url: employee.avatar_url,
                designation_name: employee.designation?.name || null,
            },
            ...ledger,
        }
    }
}

