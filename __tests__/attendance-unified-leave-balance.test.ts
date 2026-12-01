/** @jest-environment node */

jest.mock('@/lib/db', () => ({
    db: {
        query: {
            employeeSettings: { findFirst: jest.fn() },
            leaves: { findMany: jest.fn() },
            attendance: { findFirst: jest.fn(), findMany: jest.fn() },
            attendanceSessions: { findMany: jest.fn() },
        },
        insert: jest.fn(),
        update: jest.fn(),
    },
}))

jest.mock('@/lib/cache/smart-cache', () => ({
    SmartCache: {
        getOfficeSettingsCached: jest.fn(),
        getOfficeClosuresCached: jest.fn(),
        getOfficeLocationsCached: jest.fn(),
    },
}))

jest.mock('@/lib/biometric-attendance-proof', () => ({
    consumeAttendanceProof: jest.fn(),
}))

import { db } from '@/lib/db'
import { SmartCache } from '@/lib/cache/smart-cache'
import { AttendanceService } from '@/lib/services/attendance.service'
import {
    LeaveBalanceService,
    resolveLeaveCycleWindow,
    isSplitHalfPaidHalfLopRemark,
} from '@/lib/services/leave-balance.service'

const profileId = '11111111-1111-4111-8111-111111111111'
const actorId = '99999999-9999-4999-8999-999999999999'

function mockDbWriteBuilders() {
    const inserted: any[] = []
    const updated: any[] = []

    jest.mocked(db.insert).mockImplementation((table: any) => ({
        values: jest.fn((vals: any) => {
            inserted.push({ table, vals })
            const chain = {
                returning: jest.fn().mockResolvedValue([{ id: `new-${inserted.length}`, ...vals }]),
                onConflictDoUpdate: jest.fn(() => ({
                    returning: jest.fn().mockResolvedValue([{ id: `new-${inserted.length}`, ...vals }]),
                })),
            }
            return chain
        }),
    } as never))

    jest.mocked(db.update).mockImplementation((table: any) => ({
        set: jest.fn((vals: any) => {
            updated.push({ table, vals })
            return {
                where: jest.fn(() => ({
                    returning: jest.fn().mockResolvedValue([{ id: 'att-1', profile_id: profileId, date: '2026-11-30', ...vals }]),
                })),
            }
        }),
    } as never))

    return { inserted, updated }
}

describe('Leave cycle windows, Option A LOP conversion, and out-of-area manual attendance', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        jest.mocked(SmartCache.getOfficeClosuresCached).mockResolvedValue([] as never)
        jest.mocked(SmartCache.getOfficeLocationsCached).mockResolvedValue([] as never)
    })

    it('resolves Jan-Dec calendar_year and Apr-Mar financial_year windows cleanly', () => {
        expect(resolveLeaveCycleWindow('2026-11-30', 'calendar_year')).toEqual({
            periodStart: '2026-01-01',
            periodEnd: '2026-12-31',
            periodLabel: 'Jan – Dec 2026',
        })
        expect(resolveLeaveCycleWindow('2026-11-30', 'financial_year')).toEqual({
            periodStart: '2026-04-01',
            periodEnd: '2027-03-31',
            periodLabel: 'Apr 2026 – Mar 2027',
        })
        expect(resolveLeaveCycleWindow('2026-02-15', 'financial_year')).toEqual({
            periodStart: '2025-04-01',
            periodEnd: '2026-03-31',
            periodLabel: 'Apr 2025 – Mar 2026',
        })
    })

    it('calculates remaining leave balance with employee override and excludes LOP rows', async () => {
        jest.mocked(SmartCache.getOfficeSettingsCached).mockResolvedValue({
            annual_paid_leaves: '18',
            leave_structure: { resetCycle: 'financial_year', types: { Casual: 6, Sick: 6, Earned: 6 } },
            off_days: [0],
        } as never)
        jest.mocked(db.query.employeeSettings.findFirst).mockResolvedValue({
            annual_paid_leaves_override: '12',
            leave_structure_override: null,
        } as never)
        jest.mocked(db.query.leaves.findMany).mockResolvedValue([
            { start_date: '2026-05-01', end_date: '2026-05-02', status: 'approved', is_half_day: false, leave_type: 'Casual', remarks: '' },
            { start_date: '2026-06-05', end_date: '2026-06-05', status: 'approved', is_half_day: true, leave_type: 'Sick', remarks: '' },
        ] as never)
        jest.mocked(db.query.attendance.findMany).mockResolvedValue([
            { date: '2026-07-01', status: 'absent', is_half_day: false, check_in: null, remarks: '[System] Absent (Without Pay / LOP)' },
        ] as never)

        const bal = await LeaveBalanceService.getEmployeeLeaveBalance(profileId, '2026-11-30')
        expect(bal.resetCycle).toBe('financial_year')
        expect(bal.allottedTotal).toBe(12)
        expect(bal.usedPaid).toBe(2.5)
        expect(bal.remainingPaid).toBe(9.5)
        expect(bal.lopDaysInCycle).toBe(1)
        expect(bal.isCustomOverride).toBe(true)
    })

    it('records Out-of-Area manual session on virtual row with calculated hours and [System] audit remark', async () => {
        const { inserted } = mockDbWriteBuilders()
        jest.mocked(SmartCache.getOfficeSettingsCached).mockResolvedValue({ off_days: [0] } as never)
        jest.mocked(db.query.attendance.findFirst).mockResolvedValue(null as never)
        jest.mocked(db.query.attendanceSessions.findMany)
            .mockResolvedValueOnce([] as never)
            .mockResolvedValueOnce([
                {
                    id: 'sess-1',
                    check_in: new Date('2026-11-30T10:00:00+05:30'),
                    check_out: new Date('2026-11-30T19:00:00+05:30'),
                    working_hours: '9.00',
                    status: 'verified',
                    session_number: 1,
                },
            ] as never)

        const res = await AttendanceService.addManualSession({
            id: `virtual_${profileId}_2026-11-30`,
            profileId,
            date: '2026-11-30',
            checkIn: '10:00',
            checkOut: '19:00',
            locationLabel: 'Out-of-Area Field Work',
            remarks: 'Noida client site',
            verifyImmediately: true,
            actorId,
            actorName: 'Admin User',
        })

        expect(res.session).toMatchObject({
            session_number: 1,
            working_hours: '9.00',
            status: 'verified',
        })
        expect(res.sessions).toHaveLength(1)
        expect(res.session.remarks).toContain('[System] Manual attendance added by Admin User')
        expect(res.session.remarks).toContain('Noida client site')
        expect(inserted.some((i) => i.vals?.working_hours === '9.00')).toBe(true)
    })

    it('supports adding multiple sequential manual sessions and returns cumulative sessions', async () => {
        mockDbWriteBuilders()
        jest.mocked(SmartCache.getOfficeSettingsCached).mockResolvedValue({ off_days: [0] } as never)
        jest.mocked(db.query.attendance.findFirst).mockResolvedValue({
            id: 'att-multi-1',
            profile_id: profileId,
            date: '2026-11-30',
        } as never)
        jest.mocked(db.query.attendanceSessions.findMany)
            .mockResolvedValueOnce([
                {
                    id: 'sess-1',
                    check_in: new Date('2026-11-30T10:00:00+05:30'),
                    check_out: new Date('2026-11-30T13:00:00+05:30'),
                    working_hours: '3.00',
                    status: 'verified',
                    session_number: 1,
                },
            ] as never)
            .mockResolvedValueOnce([
                {
                    id: 'sess-1',
                    check_in: new Date('2026-11-30T10:00:00+05:30'),
                    check_out: new Date('2026-11-30T13:00:00+05:30'),
                    working_hours: '3.00',
                    status: 'verified',
                    session_number: 1,
                },
                {
                    id: 'sess-2',
                    check_in: new Date('2026-11-30T14:00:00+05:30'),
                    check_out: new Date('2026-11-30T18:00:00+05:30'),
                    working_hours: '4.00',
                    status: 'verified',
                    session_number: 2,
                },
            ] as never)

        const res = await AttendanceService.addManualSession({
            id: 'att-multi-1',
            profileId,
            date: '2026-11-30',
            checkIn: '14:00',
            checkOut: '18:00',
            locationLabel: 'Client Site Visit',
            verifyImmediately: true,
            actorId,
            actorName: 'Admin User',
        })

        expect(res.session).toMatchObject({
            session_number: 2,
            working_hours: '4.00',
            status: 'verified',
        })
        expect(res.sessions).toHaveLength(2)
        expect(res.attendance.working_hours).toBe('7.00')
    })

    it('tags [Prior present session(s) excluded] when converting present punches to Absent', async () => {
        const { updated } = mockDbWriteBuilders()
        jest.mocked(db.query.attendance.findFirst).mockResolvedValue({
            id: 'att-present-1',
            profile_id: profileId,
            date: '2026-11-30',
            check_in: new Date('2026-11-30T10:00:00+05:30'),
            working_hours: '4.00',
            status: 'pending',
        } as never)

        const result = await AttendanceService.markLeaveOrAbsent({
            id: 'att-present-1',
            profileId,
            date: '2026-11-30',
            mode: 'absent',
            reason: 'Invalid remote login',
            actorId,
            actorName: 'Moderator Raj',
        })

        expect(result.outcome).toBe('absent')
        expect(result.attendance.remarks).toContain('[Prior present session(s) excluded]')
        expect(result.attendance.remarks).toContain('[System] Marked Absent (Without Pay) by Moderator Raj')
        expect(updated.some((u) => u.vals?.status === 'rejected')).toBe(true)
    })

    it('uses remaining 0.5 Paid Leave and converts other 0.5 to Without Pay (Option A) when full day leave requested', async () => {
        const { inserted } = mockDbWriteBuilders()
        jest.mocked(SmartCache.getOfficeSettingsCached).mockResolvedValue({
            annual_paid_leaves: '2',
            leave_structure: { resetCycle: 'calendar_year', types: { Casual: 2 } },
            off_days: [0],
        } as never)
        jest.mocked(db.query.employeeSettings.findFirst).mockResolvedValue(null as never)
        jest.mocked(db.query.attendance.findFirst).mockResolvedValue({
            id: 'att-1',
            profile_id: profileId,
            date: '2026-11-30',
        } as never)
        jest.mocked(db.query.leaves.findMany)
            // getEmployeeLeaveBalance before
            .mockResolvedValueOnce([
                { start_date: '2026-04-01', end_date: '2026-04-01', status: 'approved', is_half_day: false, leave_type: 'Casual', remarks: '' },
                { start_date: '2026-05-01', end_date: '2026-05-01', status: 'approved', is_half_day: true, leave_type: 'Casual', remarks: '' },
            ] as never)
            // existing leaves on target date
            .mockResolvedValueOnce([] as never)
            // getEmployeeLeaveBalance after
            .mockResolvedValueOnce([
                { start_date: '2026-04-01', end_date: '2026-04-01', status: 'approved', is_half_day: false, leave_type: 'Casual', remarks: '' },
                { start_date: '2026-05-01', end_date: '2026-05-01', status: 'approved', is_half_day: true, leave_type: 'Casual', remarks: '' },
                { start_date: '2026-11-30', end_date: '2026-11-30', status: 'approved', is_half_day: true, leave_type: 'Casual', remarks: '0.5 Paid + 0.5 Without Pay / LOP' },
            ] as never)
        jest.mocked(db.query.attendance.findMany).mockResolvedValue([] as never)

        const result = await AttendanceService.markLeaveOrAbsent({
            id: 'att-1',
            profileId,
            date: '2026-11-30',
            mode: 'leave',
            leaveType: 'Casual',
            isHalfDay: false,
            reason: 'Urgent family emergency',
            actorId,
            actorName: 'Moderator Raj',
        })

        expect(result.outcome).toBe('split_half_paid_half_lop')
        expect(result.paidUnits).toBe(0.5)
        expect(result.lopUnits).toBe(0.5)
        expect(isSplitHalfPaidHalfLopRemark(result.attendance.remarks)).toBe(true)
        expect(inserted.some((i) => i.vals?.is_half_day === true && i.vals?.status === 'approved')).toBe(true)
    })

    it('auto-converts urgent leave to Absent (Without Pay / LOP) when remaining paid balance is 0', async () => {
        mockDbWriteBuilders()
        jest.mocked(SmartCache.getOfficeSettingsCached).mockResolvedValue({
            annual_paid_leaves: '1',
            leave_structure: { resetCycle: 'calendar_year', types: { Casual: 1 } },
            off_days: [0],
        } as never)
        jest.mocked(db.query.employeeSettings.findFirst).mockResolvedValue(null as never)
        jest.mocked(db.query.attendance.findFirst).mockResolvedValue({
            id: 'att-2',
            profile_id: profileId,
            date: '2026-11-30',
        } as never)
        jest.mocked(db.query.leaves.findMany).mockResolvedValue([
            { start_date: '2026-04-01', end_date: '2026-04-01', status: 'approved', is_half_day: false, leave_type: 'Casual', remarks: '' },
        ] as never)
        jest.mocked(db.query.attendance.findMany).mockResolvedValue([] as never)

        const result = await AttendanceService.markLeaveOrAbsent({
            id: 'att-2',
            profileId,
            date: '2026-11-30',
            mode: 'leave',
            leaveType: 'Casual',
            isHalfDay: false,
            actorId,
            actorName: 'Admin User',
        })

        expect(result.outcome).toBe('absent_lop')
        expect(result.paidUnits).toBe(0)
        expect(result.lopUnits).toBe(1)
        expect(result.attendance.status).toBe('absent')
        expect(result.attendance.remarks).toContain('Without Pay / LOP')
    })

    it('marks an employee directly Absent, zeroes hours, and rejects conflicting sessions', async () => {
        const { updated } = mockDbWriteBuilders()
        jest.mocked(db.query.attendance.findFirst).mockResolvedValue({
            id: 'att-3',
            profile_id: profileId,
            date: '2026-11-30',
        } as never)

        const result = await AttendanceService.markLeaveOrAbsent({
            id: 'att-3',
            profileId,
            date: '2026-11-30',
            mode: 'absent',
            reason: 'No show without notice',
            actorId,
            actorName: 'Admin User',
        })

        expect(result.outcome).toBe('absent')
        expect(result.attendance.status).toBe('absent')
        expect(result.attendance.working_hours).toBe('0.00')
        expect(updated.some((u) => u.vals?.status === 'rejected')).toBe(true)
    })

    it('persists default office schedule draft ISO timestamps when converting Absent to Present & Verified', async () => {
        const { inserted, updated } = mockDbWriteBuilders()
        jest.mocked(SmartCache.getOfficeSettingsCached).mockResolvedValue({ off_days: [0] } as never)
        jest.mocked(db.query.attendance.findFirst).mockResolvedValue({
            id: 'att-absent-to-present',
            profile_id: profileId,
            date: '2026-11-30',
            status: 'absent',
        } as never)
        jest.mocked(db.query.attendanceSessions.findMany)
            .mockResolvedValueOnce([] as never)
            .mockResolvedValueOnce([
                {
                    id: 'sess-sched-1',
                    check_in: new Date('2026-11-30T09:30:00+05:30'),
                    check_out: new Date('2026-11-30T18:30:00+05:30'),
                    working_hours: '9.00',
                    status: 'verified',
                    session_number: 1,
                },
            ] as never)

        const res = await AttendanceService.addManualSession({
            id: 'att-absent-to-present',
            profileId,
            date: '2026-11-30',
            checkIn: new Date('2026-11-30T09:30:00+05:30').toISOString(),
            checkOut: new Date('2026-11-30T18:30:00+05:30').toISOString(),
            dayType: 'Present',
            locationLabel: 'Office Schedule Default',
            remarks: 'Default office schedule session (09:30 – 18:30)',
            verifyImmediately: true,
            actorId,
            actorName: 'Admin User',
        })

        expect(res.session).toMatchObject({
            session_number: 1,
            working_hours: '9.00',
            status: 'verified',
        })
        expect(updated.some((u) => u.vals?.status === 'verified')).toBe(true)
        expect(res.attendance.working_hours).toBe('9.00')
        expect(inserted.some((i) => i.vals?.working_hours === '9.00' && i.vals?.status === 'verified')).toBe(true)
    })

    it('auto-promotes verified Present attendance on a Weekly Off / Holiday to Extra Day', async () => {
        const { updated } = mockDbWriteBuilders()
        // 2026-11-29 is Sunday (off_days: [0])
        jest.mocked(SmartCache.getOfficeSettingsCached).mockResolvedValue({ off_days: [0] } as never)
        jest.mocked(SmartCache.getOfficeClosuresCached).mockResolvedValue([] as never)
        jest.mocked(SmartCache.getOfficeLocationsCached).mockResolvedValue([] as never)
        jest.mocked(db.query.attendance.findFirst).mockResolvedValue({
            id: 'att-sunday-duty',
            profile_id: profileId,
            date: '2026-11-29',
            location_id: null,
            is_extra_day: false,
        } as never)
        jest.mocked(db.query.attendanceSessions.findMany).mockResolvedValue([
            { id: 'sess-sun-1', working_hours: '8.00', status: 'verified' },
        ] as never)
        jest.mocked(db.query.leaves.findMany).mockResolvedValue([] as never)

        const verified = await AttendanceService.verifyAttendance({
            id: 'att-sunday-duty',
            status: 'verified',
            verifiedBy: actorId,
            verifierName: 'Admin User',
        })

        expect(verified.is_extra_day).toBe(true)
        expect(updated.some((u) => u.vals?.is_extra_day === true && u.vals?.status === 'verified')).toBe(true)
    })

    it('applies independent Extra Shift add-on (Half/Full) alongside a Present day', async () => {
        const { updated } = mockDbWriteBuilders()
        jest.mocked(SmartCache.getOfficeSettingsCached).mockResolvedValue({ off_days: [0] } as never)
        jest.mocked(db.query.attendance.findFirst).mockResolvedValue({
            id: 'att-present-extra-shift',
            profile_id: profileId,
            date: '2026-11-30',
            is_extra_day: false,
        } as never)
        jest.mocked(db.query.attendanceSessions.findMany)
            .mockResolvedValueOnce([] as never)
            .mockResolvedValueOnce([
                {
                    id: 'sess-ext-1',
                    check_in: new Date('2026-11-30T10:00:00+05:30'),
                    check_out: new Date('2026-11-30T23:00:00+05:30'),
                    working_hours: '13.00',
                    status: 'verified',
                    session_number: 1,
                },
            ] as never)

        await AttendanceService.addManualSession({
            id: 'att-present-extra-shift',
            profileId,
            date: '2026-11-30',
            checkIn: '10:00',
            checkOut: '23:00',
            dayType: 'Present',
            isExtraShift: true,
            extraShiftType: 'half',
            verifyImmediately: true,
            actorId,
            actorName: 'Admin User',
        })

        expect(updated.some((u) => u.vals?.is_extra_shift === true && u.vals?.extra_shift_type === 'half')).toBe(true)
    })
})
