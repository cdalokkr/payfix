import {
    resolveEffectiveDayStatus,
    resolveStatusFromSessions,
} from '@/features/attendance/attendance-sessions-drawer'

describe('AttendanceSessionsDrawer status resolution', () => {
    describe('resolveEffectiveDayStatus', () => {
        it('auto-verifies a pending Present record when Approve & Verify Day is clicked without touching Status dropdown', () => {
            expect(
                resolveEffectiveDayStatus({
                    selectedDay: 'Present',
                    selectedStatus: 'pending',
                    explicitPendingSelected: false,
                })
            ).toBe('verified')
        })

        it('auto-verifies pending Half Day, Extra Day, Weekly Off, and Holiday records on Approve & Verify Day', () => {
            for (const day of ['Half Day', 'Extra Day', 'Weekly Off', 'Holiday'] as const) {
                expect(
                    resolveEffectiveDayStatus({
                        selectedDay: day,
                        selectedStatus: 'pending',
                        explicitPendingSelected: false,
                    })
                ).toBe('verified')
            }
        })

        it('preserves pending only when the admin explicitly selects Pending in the Status dropdown', () => {
            expect(
                resolveEffectiveDayStatus({
                    selectedDay: 'Present',
                    selectedStatus: 'pending',
                    explicitPendingSelected: true,
                })
            ).toBe('pending')

            expect(
                resolveEffectiveDayStatus({
                    selectedDay: 'Weekly Off',
                    selectedStatus: 'pending',
                    explicitPendingSelected: true,
                })
            ).toBe('pending')
        })

        it('preserves Absent, Rejected, and On Leave statuses', () => {
            expect(
                resolveEffectiveDayStatus({
                    selectedDay: 'Absent',
                    selectedStatus: 'pending',
                    explicitPendingSelected: true,
                })
            ).toBe('absent')

            expect(
                resolveEffectiveDayStatus({
                    selectedDay: 'Present',
                    selectedStatus: 'absent',
                    explicitPendingSelected: false,
                })
            ).toBe('absent')

            expect(
                resolveEffectiveDayStatus({
                    selectedDay: 'Present',
                    selectedStatus: 'rejected',
                    explicitPendingSelected: false,
                })
            ).toBe('rejected')

            expect(
                resolveEffectiveDayStatus({
                    selectedDay: 'On Leave',
                    selectedStatus: 'pending',
                    explicitPendingSelected: true,
                })
            ).toBe('verified')
        })
    })

    describe('resolveStatusFromSessions', () => {
        it('promotes header status to verified when all non-rejected sessions are verified', () => {
            expect(
                resolveStatusFromSessions({
                    sessions: [{ status: 'verified' }, { status: 'rejected' }],
                    currentDay: 'Present',
                    currentStatus: 'pending',
                })
            ).toBe('verified')
        })

        it('reverts header status to pending when a verified session is toggled back to unverified', () => {
            expect(
                resolveStatusFromSessions({
                    sessions: [{ status: 'completed' }],
                    currentDay: 'Present',
                    currentStatus: 'verified',
                })
            ).toBe('pending')
        })

        it('does not override Absent, On Leave, or Rejected day statuses', () => {
            expect(
                resolveStatusFromSessions({
                    sessions: [{ status: 'verified' }],
                    currentDay: 'Absent',
                    currentStatus: 'absent',
                })
            ).toBe('absent')

            expect(
                resolveStatusFromSessions({
                    sessions: [{ status: 'verified' }],
                    currentDay: 'Present',
                    currentStatus: 'rejected',
                })
            ).toBe('rejected')
        })
    })
})
