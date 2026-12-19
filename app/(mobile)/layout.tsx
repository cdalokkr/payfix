import { headers, cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { getRequestAuthProfile } from '@/lib/auth/request-auth'
import '@/app/globals.css'
import { MobileHeader } from './mobile-header'
import { MobileBottomNav } from './mobile-bottom-nav'
import { PermissionGuard } from '@/features/mobile/PermissionGuard'
import { OfflineBanner } from '@/components/ui/offline-banner'
import { BiometricCameraPrewarm } from '@/features/mobile/biometric-camera-prewarm'
import { MobileCameraTransitionProvider } from './mobile-camera-transition'
import { EmployeeModuleGuard } from '@/components/dashboard/employee-module-guard'

export default async function MobileLayout({
    children,
}: {
    children: React.ReactNode
}) {
    // Check PWA standalone status from server-side cookies and tenant branding headers
    const [cookieStore, headersList] = await Promise.all([cookies(), headers()])
    const isPwa = cookieStore.get('pwa_standalone')?.value === 'true'
    const fallbackBrandName = headersList.get('x-tenant-brand') || null
    const fallbackLogoUrl = headersList.get('x-tenant-logo') || null

    // Check authentication & tenant profile (deduplicated per request across layout + page)
    const { user, profile } = await getRequestAuthProfile()

    if (!user) {
        redirect('/login')
    }

    if (!profile) {
        redirect('/login')
    }

    // Only employees and moderators can use mobile app
    if (profile.role !== 'employee' && profile.role !== 'moderator') {
        redirect(`/${profile.role}`)
    }

    if (profile.status === 'deactive') {
        redirect('/deactive-account')
    }

    if (Boolean((user.user_metadata as any)?.must_change_password || profile.must_change_password)) {
        redirect('/setup-password')
    }

    return (
        <MobileCameraTransitionProvider>
            <div className="min-h-screen bg-gradient-to-b from-slate-50 to-slate-100 dark:from-slate-950 dark:to-slate-900">
                <BiometricCameraPrewarm />
                {/* Sticky Header */}
                <MobileHeader
                    profile={profile}
                    fallbackBrandName={fallbackBrandName}
                    fallbackLogoUrl={fallbackLogoUrl}
                />

                {/* Offline Network Resilience Banner */}
                <OfflineBanner message="Offline Mode: Punches will sync automatically when reconnected." />

                {/* Main Content with padding for header and bottom nav */}
                <main className="max-w-md mx-auto px-4 pt-20 pb-24 min-h-screen">
                    <PermissionGuard isPwaServer={isPwa}>
                        <EmployeeModuleGuard mode="mobile" serverProfile={profile}>
                            {children}
                        </EmployeeModuleGuard>
                    </PermissionGuard>
                </main>

                {/* Bottom Navigation */}
                <MobileBottomNav profile={profile} />
            </div>
        </MobileCameraTransitionProvider>
    )
}
