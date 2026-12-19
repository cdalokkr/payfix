// ============================================
// Single source of truth for employee Allowed Modules
// ============================================

export type EmployeeModuleId =
  | 'dashboard'
  | 'attendance'
  | 'leaves'
  | 'salary'
  | 'tickets'
  | 'reports'
  | 'profile'

export interface EmployeeModuleDefinition {
  id: EmployeeModuleId
  label: string
  description: string
  desktopHref: string
  mobileHref?: string
}

export const EMPLOYEE_MODULES: readonly EmployeeModuleDefinition[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    description: 'Overview and quick actions',
    desktopHref: '/employee',
    mobileHref: '/mobile',
  },
  {
    id: 'attendance',
    label: 'Attendance History',
    description: 'Mark attendance and view logs',
    desktopHref: '/employee/attendance-history',
    mobileHref: '/mobile/attendance',
  },
  {
    id: 'leaves',
    label: 'Leaves',
    description: 'Apply and track leave requests',
    desktopHref: '/employee/payroll/leaves',
    mobileHref: '/mobile/leaves',
  },
  {
    id: 'salary',
    label: 'Advances & Payslip',
    description: 'View advances, loans and payslips',
    desktopHref: '/employee/payroll/advances',
    mobileHref: '/mobile/advances',
  },
  {
    id: 'tickets',
    label: 'My Tickets',
    description: 'View and work on assigned tickets',
    desktopHref: '/employee/tickets',
    mobileHref: '/mobile/tickets',
  },
  {
    id: 'reports',
    label: 'Reports',
    description: 'Personal activity reports',
    desktopHref: '/employee/reports',
  },
  {
    id: 'profile',
    label: 'Profile',
    description: 'Account details and password',
    desktopHref: '/employee/profile',
    mobileHref: '/mobile/profile',
  },
] as const

export const EMPLOYEE_MODULE_IDS: EmployeeModuleId[] = EMPLOYEE_MODULES.map((m) => m.id)

export const DEFAULT_EMPLOYEE_MODULES: EmployeeModuleId[] = [...EMPLOYEE_MODULE_IDS]

const EMPLOYEE_MODULE_SET = new Set<string>(EMPLOYEE_MODULE_IDS)

const MODULE_ALIASES: Record<string, EmployeeModuleId> = {
  payroll: 'salary',
}

/**
 * Normalizes a raw module id (e.g. legacy 'payroll' -> 'salary').
 */
export function normalizeModuleId(moduleId: string): EmployeeModuleId | null {
  const cleaned = moduleId.trim().toLowerCase()
  const mapped = MODULE_ALIASES[cleaned] || cleaned
  return EMPLOYEE_MODULE_SET.has(mapped) ? (mapped as EmployeeModuleId) : null
}

/**
 * Normalizes an allowed_modules array:
 * - maps legacy aliases ('payroll' -> 'salary')
 * - drops unknown / non-employee module IDs
 * - removes duplicates while preserving canonical order
 */
export function normalizeAllowedModules(modules?: readonly string[] | null): EmployeeModuleId[] {
  if (!Array.isArray(modules)) return []
  const seen = new Set<EmployeeModuleId>()
  for (const mod of modules) {
    if (typeof mod !== 'string') continue
    const normalized = normalizeModuleId(mod)
    if (normalized) {
      seen.add(normalized)
    }
  }
  return EMPLOYEE_MODULE_IDS.filter((id) => seen.has(id))
}

export interface ModuleAccessProfile {
  role?: string | null
  allowed_modules?: readonly string[] | null
}

/**
 * Checks whether a profile can access the given moduleId.
 * - Non-employee roles (super_admin, admin, moderator) always have access.
 * - Legacy employees with allowed_modules === null/undefined keep all modules enabled.
 * - Employees with an explicit allowed_modules array (including []) are restricted strictly to it.
 */
export function hasModuleAccess(
  profile: ModuleAccessProfile | null | undefined,
  moduleId: string,
): boolean {
  if (!profile) return false
  if (profile.role !== 'employee') return true
  if (profile.allowed_modules === null || profile.allowed_modules === undefined) {
    return true
  }
  const target = normalizeModuleId(moduleId)
  if (!target) return true
  const allowed = normalizeAllowedModules(profile.allowed_modules)
  return allowed.includes(target)
}

/**
 * Maps an /employee/* or /mobile/* pathname to its controlling EmployeeModuleId.
 * Returns null for paths that are not module-gated.
 */
export function getEmployeeModuleForPath(pathname: string): EmployeeModuleId | null {
  if (!pathname) return null
  const cleanPath = pathname.split('?')[0].split('#')[0].replace(/\/+$/, '') || '/'

  // Desktop employee routes
  if (cleanPath === '/employee') return 'dashboard'
  if (
    cleanPath === '/employee/attendance' ||
    cleanPath.startsWith('/employee/attendance/') ||
    cleanPath === '/employee/attendance-history' ||
    cleanPath.startsWith('/employee/attendance-history/')
  ) {
    return 'attendance'
  }
  if (cleanPath === '/employee/payroll/leaves' || cleanPath.startsWith('/employee/payroll/leaves/')) {
    return 'leaves'
  }
  if (cleanPath === '/employee/payroll/advances' || cleanPath.startsWith('/employee/payroll/advances/')) {
    return 'salary'
  }
  if (cleanPath === '/employee/tickets' || cleanPath.startsWith('/employee/tickets/')) {
    return 'tickets'
  }
  if (cleanPath === '/employee/reports' || cleanPath.startsWith('/employee/reports/')) {
    return 'reports'
  }
  if (cleanPath === '/employee/profile' || cleanPath.startsWith('/employee/profile/')) {
    return 'profile'
  }

  // Mobile routes
  if (cleanPath === '/mobile') return 'dashboard'
  if (
    cleanPath === '/mobile/attendance' ||
    cleanPath.startsWith('/mobile/attendance/') ||
    cleanPath === '/mobile/history' ||
    cleanPath.startsWith('/mobile/history/')
  ) {
    return 'attendance'
  }
  if (cleanPath === '/mobile/leaves' || cleanPath.startsWith('/mobile/leaves/')) {
    return 'leaves'
  }
  if (
    cleanPath === '/mobile/advances' ||
    cleanPath.startsWith('/mobile/advances/') ||
    cleanPath === '/mobile/payslip' ||
    cleanPath.startsWith('/mobile/payslip/')
  ) {
    return 'salary'
  }
  if (cleanPath === '/mobile/tickets' || cleanPath.startsWith('/mobile/tickets/')) {
    return 'tickets'
  }
  if (
    cleanPath === '/mobile/profile' ||
    cleanPath.startsWith('/mobile/profile/') ||
    cleanPath === '/mobile/edit-profile' ||
    cleanPath.startsWith('/mobile/edit-profile/') ||
    cleanPath === '/mobile/change-password' ||
    cleanPath.startsWith('/mobile/change-password/') ||
    cleanPath === '/mobile/update-photo' ||
    cleanPath.startsWith('/mobile/update-photo/')
  ) {
    return 'profile'
  }

  return null
}

/**
 * Returns the first allowed route for an employee, or null if zero modules are permitted.
 */
export function getFirstAllowedEmployeeRoute(
  profile: ModuleAccessProfile | null | undefined,
  isMobile = false,
): string | null {
  for (const mod of EMPLOYEE_MODULES) {
    const href = isMobile ? mod.mobileHref : mod.desktopHref
    if (!href) continue
    if (hasModuleAccess(profile, mod.id)) {
      return href
    }
  }
  return null
}

/**
 * Filters sidebar nav groups for employees based on allowed_modules,
 * removing unauthorized items and any groups that become empty.
 */
export function filterEmployeeNavGroups<
  TItem extends { moduleId?: string },
  TGroup extends { items: TItem[] },
>(groups: readonly TGroup[], profile: ModuleAccessProfile | null | undefined): TGroup[] {
  if (!profile || profile.role !== 'employee') {
    return [...groups]
  }
  if (profile.allowed_modules === null || profile.allowed_modules === undefined) {
    return [...groups]
  }

  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        item.moduleId ? hasModuleAccess(profile, item.moduleId) : true,
      ),
    }))
    .filter((group) => group.items.length > 0)
}
