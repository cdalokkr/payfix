import { Suspense } from 'react'
import { cookies } from 'next/headers'
import { MobileDashboard } from './mobile-dashboard'
import MobileDashboardLoading from './loading'
import { getRequestAuthProfile } from '@/lib/auth/request-auth'
import { runWithRequestHeaders } from '@/lib/tenant/with-context'
import { db } from '@/lib/db'
import { attendance } from '@/lib/db/schema'
import { eq, and } from 'drizzle-orm'


export const metadata = {
    title: 'Mobile Dashboard',
}

// Get today's date in IST (Asia/Kolkata timezone)
function getLocalDateIST(): string {
    const dateStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' })
    console.log('[MOBILE-PAGE] IST date calculated:', dateStr)
    return dateStr
}

async function MobileDashboardContent() {
    const [cookieStore, { user, profile }] = await Promise.all([
        cookies(),
        getRequestAuthProfile(),
    ])
    const isPwa = cookieStore.get('pwa_standalone')?.value === 'true'

    if (!user) {
        return null
    }

    const today = getLocalDateIST()

    const todayAttendance = await runWithRequestHeaders(async () => {
        const attRecord = await db.query.attendance.findFirst({
            where: and(
                eq(attendance.profile_id, user.id),
                eq(attendance.date, today)
            )
        })
        return attRecord ? {
            id: attRecord.id,
            check_in: attRecord.check_in ? new Date(attRecord.check_in).toISOString() : null,
            check_out: attRecord.check_out ? new Date(attRecord.check_out).toISOString() : null,
            first_check_in: attRecord.first_check_in ? new Date(attRecord.first_check_in).toISOString() : null,
            last_check_out: attRecord.last_check_out ? new Date(attRecord.last_check_out).toISOString() : null,
            total_sessions: attRecord.total_sessions || 0,
            working_hours: attRecord.working_hours ? String(attRecord.working_hours) : null,
            status: attRecord.status,
            current_session_status: attRecord.current_session_status || null,
            date: attRecord.date
        } : null
    })

    return (
        <MobileDashboard
            profile={profile!}
            todayAttendance={todayAttendance as any}
            isPwaServer={isPwa}
        />
    )
}

export default function MobilePage() {
    return (
        <Suspense fallback={<MobileDashboardLoading />}>
            <MobileDashboardContent />
        </Suspense>
    )
}
