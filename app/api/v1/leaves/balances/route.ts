import { NextRequest, NextResponse, connection } from 'next/server'
import { validateBearerToken } from '@/lib/security/auth-middleware'
import { LeaveBalanceService } from '@/lib/services/leave-balance.service'

export async function GET(req: NextRequest) {
    await connection()
    try {
        const authHeader = req.headers.get('Authorization')
        const { profile } = await validateBearerToken(authHeader)

        const snapshot = await LeaveBalanceService.getEmployeeLeaveBalance(profile.id)

        return NextResponse.json({
            success: true,
            balances: {
                totalAllocated: snapshot.allottedTotal,
                approved: snapshot.usedPaid,
                pending: snapshot.pendingApplied,
                remaining: snapshot.remainingPaid,
                lopDays: snapshot.lopDaysInCycle,
                resetCycle: snapshot.resetCycle,
                periodLabel: snapshot.periodLabel,
                types: snapshot.types,
                usedByType: snapshot.usedByType,
            }
        })
    } catch (err: any) {
        console.error('[API-V1-LEAVEBALANCES] error:', err)
        return NextResponse.json(
            { error: err.message || 'Internal Server Error' },
            { status: err.message?.includes('header') || err.message?.includes('token') ? 401 : 400 }
        )
    }
}
