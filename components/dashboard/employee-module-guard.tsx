'use client'

import { ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { ShieldAlert, ArrowLeft } from 'lucide-react'
import { useOptionalProfile } from '@/lib/context/profile-context'
import { Button } from '@/components/ui/button'
import {
  EMPLOYEE_MODULES,
  getEmployeeModuleForPath,
  getFirstAllowedEmployeeRoute,
  hasModuleAccess,
} from '@/lib/auth/modules'

interface EmployeeModuleGuardProps {
  children: ReactNode
  mode?: 'desktop' | 'mobile'
  /** Optional server-provided profile so mobile routes don't wait on client context */
  serverProfile?: {
    role?: string | null
    allowed_modules?: string[] | null
  } | null
}

/**
 * Blocks direct URL access to employee/mobile pages whose moduleId is excluded
 * from the employee's `allowed_modules`.
 * - Non-employee roles are always allowed.
 * - Employees with `allowed_modules == null` keep full access (legacy compatibility).
 * - If landing on /employee or /mobile without `dashboard` access, automatically
 *   redirects to the user's first allowed module route (if any).
 */
export function EmployeeModuleGuard({
  children,
  mode = 'desktop',
  serverProfile,
}: EmployeeModuleGuardProps) {
  const pathname = usePathname()
  const router = useRouter()
  const profileContext = useOptionalProfile()
  const activeProfile = serverProfile ?? profileContext?.profile

  const moduleId = getEmployeeModuleForPath(pathname || '')
  const isAllowed = !moduleId || !activeProfile || hasModuleAccess(activeProfile, moduleId)
  const isLandingDashboard =
    (mode === 'desktop' && pathname === '/employee') ||
    (mode === 'mobile' && pathname === '/mobile')
  const firstAllowedHref = activeProfile
    ? getFirstAllowedEmployeeRoute(activeProfile, mode === 'mobile')
    : null

  useEffect(() => {
    if (!isAllowed && isLandingDashboard && firstAllowedHref && firstAllowedHref !== pathname) {
      router.replace(firstAllowedHref)
    }
  }, [isAllowed, isLandingDashboard, firstAllowedHref, pathname, router])

  if (isAllowed) {
    return <>{children}</>
  }

  if (isLandingDashboard && firstAllowedHref && firstAllowedHref !== pathname) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center p-6">
        <p className="text-sm text-muted-foreground">Redirecting to your allowed workspace...</p>
      </div>
    )
  }

  const moduleMeta = EMPLOYEE_MODULES.find((m) => m.id === moduleId)

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl border border-amber-200 dark:border-amber-900/40 bg-card p-6 text-center shadow-sm space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-lg font-bold text-foreground">Access Restricted</h2>
          <p className="text-sm text-muted-foreground">
            {firstAllowedHref
              ? `You do not have permission to access the ${moduleMeta?.label || 'requested'} module. Contact your administrator if you need access.`
              : 'No modules have been assigned to your account yet. Please contact your administrator.'}
          </p>
        </div>
        {firstAllowedHref && (
          <Button asChild variant="default" className="gap-2">
            <Link href={firstAllowedHref}>
              <ArrowLeft className="h-4 w-4" />
              Go to Allowed Module
            </Link>
          </Button>
        )}
      </div>
    </div>
  )
}
