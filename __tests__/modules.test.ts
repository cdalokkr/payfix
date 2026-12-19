import {
  DEFAULT_EMPLOYEE_MODULES,
  EMPLOYEE_MODULE_IDS,
  filterEmployeeNavGroups,
  getEmployeeModuleForPath,
  getFirstAllowedEmployeeRoute,
  hasModuleAccess,
  normalizeAllowedModules,
} from '@/lib/auth/modules'
import { employeeNavItems } from '@/components/dashboard/nav-items'

describe('lib/auth/modules', () => {
  test('DEFAULT_EMPLOYEE_MODULES includes every canonical employee module', () => {
    expect(DEFAULT_EMPLOYEE_MODULES).toEqual(EMPLOYEE_MODULE_IDS)
    expect(DEFAULT_EMPLOYEE_MODULES).toEqual(
      expect.arrayContaining([
        'dashboard',
        'attendance',
        'leaves',
        'salary',
        'tickets',
        'reports',
        'profile',
      ]),
    )
  })

  test('normalizeAllowedModules maps legacy payroll alias, dedupes, and drops unknown keys', () => {
    expect(
      normalizeAllowedModules(['tickets', 'payroll', 'salary', 'users', 'billing', 'dashboard', 'tickets']),
    ).toEqual(['dashboard', 'salary', 'tickets'])
    expect(normalizeAllowedModules(null)).toEqual([])
    expect(normalizeAllowedModules(undefined)).toEqual([])
  })

  test('hasModuleAccess enforces role and legacy null compatibility', () => {
    // Non-employee roles always allowed
    expect(hasModuleAccess({ role: 'admin', allowed_modules: [] }, 'tickets')).toBe(true)
    expect(hasModuleAccess({ role: 'moderator', allowed_modules: [] }, 'leaves')).toBe(true)
    expect(hasModuleAccess({ role: 'super_admin', allowed_modules: [] }, 'salary')).toBe(true)

    // Legacy employees with null/undefined allowed_modules keep full access
    expect(hasModuleAccess({ role: 'employee', allowed_modules: null }, 'tickets')).toBe(true)
    expect(hasModuleAccess({ role: 'employee', allowed_modules: undefined }, 'attendance')).toBe(true)

    // Custom allowed_modules strictly restrict access
    const restricted = { role: 'employee', allowed_modules: ['dashboard', 'attendance', 'payroll'] }
    expect(hasModuleAccess(restricted, 'dashboard')).toBe(true)
    expect(hasModuleAccess(restricted, 'attendance')).toBe(true)
    expect(hasModuleAccess(restricted, 'salary')).toBe(true) // via 'payroll' alias
    expect(hasModuleAccess(restricted, 'leaves')).toBe(false)
    expect(hasModuleAccess(restricted, 'tickets')).toBe(false)
    expect(hasModuleAccess(restricted, 'reports')).toBe(false)
    expect(hasModuleAccess(restricted, 'profile')).toBe(false)

    // Explicit empty array denies all employee modules
    expect(hasModuleAccess({ role: 'employee', allowed_modules: [] }, 'dashboard')).toBe(false)
    expect(hasModuleAccess({ role: 'employee', allowed_modules: [] }, 'profile')).toBe(false)

    // Missing profile denied
    expect(hasModuleAccess(null, 'dashboard')).toBe(false)
  })

  test('getEmployeeModuleForPath maps desktop and mobile routes accurately', () => {
    expect(getEmployeeModuleForPath('/employee')).toBe('dashboard')
    expect(getEmployeeModuleForPath('/employee/')).toBe('dashboard')
    expect(getEmployeeModuleForPath('/employee/attendance-history')).toBe('attendance')
    expect(getEmployeeModuleForPath('/employee/attendance')).toBe('attendance')
    expect(getEmployeeModuleForPath('/employee/payroll/leaves?tab=pending')).toBe('leaves')
    expect(getEmployeeModuleForPath('/employee/payroll/advances')).toBe('salary')
    expect(getEmployeeModuleForPath('/employee/tickets')).toBe('tickets')
    expect(getEmployeeModuleForPath('/employee/tickets/abc-123')).toBe('tickets')
    expect(getEmployeeModuleForPath('/employee/reports')).toBe('reports')
    expect(getEmployeeModuleForPath('/employee/profile')).toBe('profile')

    expect(getEmployeeModuleForPath('/mobile')).toBe('dashboard')
    expect(getEmployeeModuleForPath('/mobile/attendance')).toBe('attendance')
    expect(getEmployeeModuleForPath('/mobile/history')).toBe('attendance')
    expect(getEmployeeModuleForPath('/mobile/leaves')).toBe('leaves')
    expect(getEmployeeModuleForPath('/mobile/advances')).toBe('salary')
    expect(getEmployeeModuleForPath('/mobile/payslip')).toBe('salary')
    expect(getEmployeeModuleForPath('/mobile/tickets/xyz')).toBe('tickets')
    expect(getEmployeeModuleForPath('/mobile/profile')).toBe('profile')
    expect(getEmployeeModuleForPath('/mobile/edit-profile')).toBe('profile')
    expect(getEmployeeModuleForPath('/mobile/change-password')).toBe('profile')
    expect(getEmployeeModuleForPath('/mobile/update-photo')).toBe('profile')

    expect(getEmployeeModuleForPath('/admin/users')).toBeNull()
    expect(getEmployeeModuleForPath('/login')).toBeNull()
  })

  test('getFirstAllowedEmployeeRoute resolves desktop/mobile landing routes or null', () => {
    expect(getFirstAllowedEmployeeRoute({ role: 'employee', allowed_modules: ['tickets', 'profile'] }, false)).toBe(
      '/employee/tickets',
    )
    expect(getFirstAllowedEmployeeRoute({ role: 'employee', allowed_modules: ['tickets', 'profile'] }, true)).toBe(
      '/mobile/tickets',
    )
    // Reports has no mobile route, so mobile skips to profile
    expect(getFirstAllowedEmployeeRoute({ role: 'employee', allowed_modules: ['reports', 'profile'] }, true)).toBe(
      '/mobile/profile',
    )
    expect(getFirstAllowedEmployeeRoute({ role: 'employee', allowed_modules: [] }, false)).toBeNull()
    expect(getFirstAllowedEmployeeRoute({ role: 'employee', allowed_modules: ['reports'] }, true)).toBeNull()
  })

  test('filterEmployeeNavGroups filters items and drops empty groups', () => {
    // Legacy null keeps all groups
    expect(filterEmployeeNavGroups(employeeNavItems, { role: 'employee', allowed_modules: null })).toHaveLength(
      employeeNavItems.length,
    )

    // Non-employee keeps all groups
    expect(filterEmployeeNavGroups(employeeNavItems, { role: 'admin', allowed_modules: [] })).toHaveLength(
      employeeNavItems.length,
    )

    // Only dashboard + attendance -> Payroll keeps Attendance only, Service Desk & Personalize dropped
    const filtered = filterEmployeeNavGroups(employeeNavItems, {
      role: 'employee',
      allowed_modules: ['dashboard', 'attendance'],
    })
    expect(filtered.map((g) => g.label)).toEqual(['Workspace', 'Payroll'])
    expect(filtered[0].items.map((i) => i.moduleId)).toEqual(['dashboard'])
    expect(filtered[1].items.map((i) => i.moduleId)).toEqual(['attendance'])

    // Explicit empty array hides everything
    expect(filterEmployeeNavGroups(employeeNavItems, { role: 'employee', allowed_modules: [] })).toEqual([])
  })
})
