import '@testing-library/jest-dom'
import { render, screen, fireEvent } from '@testing-library/react'
import { createUserSchema } from '@/lib/validations/auth'
import { DEFAULT_USER_PASSWORD } from '@/lib/auth/constants'
import {
  getCachedProxyProfile,
  invalidateProxyProfileCache,
  setCachedProxyProfile,
} from '@/lib/auth/proxy-cache'
import { ModernAddUserForm } from '@/features/users/components/ModernAddUserForm'

jest.mock('@/lib/trpc/client', () => ({
  trpc: {
    useUtils: () => ({
      admin: {
        users: { getUsers: { invalidate: jest.fn() } },
        dashboard: { getUnifiedDashboardData: { invalidate: jest.fn() } },
      },
      profile: { get: { invalidate: jest.fn() } },
    }),
    admin: {
      designation: {
        getDesignations: {
          useQuery: () => ({ data: [], isLoading: false }),
        },
      },
      dashboard: {
        invalidateCache: {
          useMutation: () => ({ mutateAsync: jest.fn(), isPending: false }),
        },
      },
      users: {
        resetPassword: {
          useMutation: () => ({ mutateAsync: jest.fn(), isPending: false }),
        },
        createUser: {
          useMutation: () => ({ mutateAsync: jest.fn(), isPending: false }),
        },
        updateUser: {
          useMutation: () => ({ mutateAsync: jest.fn(), isPending: false }),
        },
        deleteUser: {
          useMutation: () => ({ mutateAsync: jest.fn(), isPending: false }),
        },
      },
    },
    departments: {
      getAll: {
        useQuery: () => ({ data: [], isLoading: false }),
      },
    },
    profile: {
      invalidateCache: {
        useMutation: () => ({ mutateAsync: jest.fn(), isPending: false }),
      },
      update: {
        useMutation: () => ({ mutateAsync: jest.fn(), isPending: false }),
      },
    },
  },
}))

jest.mock('@/hooks/use-dashboard-prefetch', () => ({
  useDashboardPrefetch: () => ({
    prefetch: jest.fn().mockResolvedValue(undefined),
    clearPrefetch: jest.fn(),
  }),
}))

jest.mock('@/lib/prefetch-status', () => ({
  broadcastCacheInvalidation: jest.fn(),
}))

jest.mock('@/lib/events/event-broadcaster', () => ({
  getEventBroadcaster: () => ({
    broadcastEvent: jest.fn().mockResolvedValue(undefined),
  }),
}))

describe('Create User schema & proxy cache', () => {
  test('createUserSchema succeeds without password or confirmPassword and supports optional joiningDate', () => {
    const validPayload = {
      firstName: 'Aarav',
      middleName: '',
      lastName: 'Sharma',
      email: 'aarav@example.com',
      mobileNo: '9876543210',
      dateOfBirth: '1995-05-15',
      joiningDate: '2026-12-19',
      sex: 'male' as const,
      role: 'employee' as const,
      allowedModules: ['dashboard', 'attendance', 'profile'],
    }

    expect(createUserSchema.safeParse(validPayload).success).toBe(true)
    expect(createUserSchema.safeParse({ ...validPayload, joiningDate: '' }).success).toBe(true)
    expect(createUserSchema.safeParse({ ...validPayload, joiningDate: null }).success).toBe(true)
    expect(createUserSchema.safeParse({ ...validPayload, joiningDate: '19/12/2026' }).success).toBe(false)
  })

  test('DEFAULT_USER_PASSWORD matches shared temporary password', () => {
    expect(DEFAULT_USER_PASSWORD).toBe('#User@1234$')
  })

  test('proxy-cache stores, retrieves, expires, and invalidates entries', () => {
    const userId = 'user-cache-test'
    setCachedProxyProfile(userId, { profile: { must_change_password: true }, tenant: null }, 5000)
    expect(getCachedProxyProfile(userId)?.profile?.must_change_password).toBe(true)

    invalidateProxyProfileCache(userId)
    expect(getCachedProxyProfile(userId)).toBeUndefined()

    setCachedProxyProfile(userId, { profile: { must_change_password: true }, tenant: null }, -1)
    expect(getCachedProxyProfile(userId)).toBeUndefined()
  })
})

describe('ModernAddUserForm (Create Mode UI)', () => {
  test('renders aligned email/joining row, no inline temp password banner or removed remarks, and default allowed modules', () => {
    const { container } = render(<ModernAddUserForm useSheet={false} />)

    // 1. Password and Confirm Password removed; default temp password banner NOT shown inside form
    expect(container.querySelector('#password')).not.toBeInTheDocument()
    expect(container.querySelector('#confirmPassword')).not.toBeInTheDocument()
    expect(screen.queryByText(DEFAULT_USER_PASSWORD)).not.toBeInTheDocument()

    // 2. Mobile label simplified to "Mobile Number *"
    expect(screen.getByText('Mobile Number *')).toBeInTheDocument()
    expect(screen.queryByText(/Required for Login/i)).not.toBeInTheDocument()

    // 3. Email Address spans 2 columns (to align with Sex) and Joining Date aligns with Date of Birth in a 3-col grid
    const emailInput = container.querySelector('#email')
    const joiningInput = container.querySelector('#joiningDate')
    const joiningPickerBtn = container.querySelector('#joiningDate-picker')
    expect(emailInput).toBeInTheDocument()
    expect(joiningInput).toBeInTheDocument()
    expect(joiningPickerBtn).toHaveAttribute('type', 'button')
    const credentialsGrid = emailInput?.closest('.grid')
    expect(credentialsGrid).toBe(joiningInput?.closest('.grid'))
    expect(credentialsGrid?.className).toContain('md:grid-cols-3')
    expect(emailInput?.closest('[data-slot="field"]')?.className).toContain('md:col-span-2')
    expect(screen.queryByText(/Pre-joining days/i)).not.toBeInTheDocument()

    // 4. Department + Designation share Row 1; User Role + Biometric Machine ID share Row 2; helper text removed
    const deptLabel = screen.getByText('Department')
    const desigLabel = screen.getByText('Designation')
    const roleLabel = screen.getByText('User Role *')
    const bioInput = container.querySelector('#biometricDeviceId')
    expect(deptLabel.closest('.grid')).toBe(desigLabel.closest('.grid'))
    expect(roleLabel.closest('.grid')).toBe(bioInput?.closest('.grid'))
    expect(deptLabel.closest('.grid')).not.toBe(roleLabel.closest('.grid'))
    expect(screen.queryByText(/Auto-syncs hardware attendance/i)).not.toBeInTheDocument()

    // 5. Allowed Modules accordion — expand it and verify all 7 real employee modules are checked by default
    fireEvent.click(screen.getByText('Allowed Modules'))
    for (const modId of ['dashboard', 'attendance', 'leaves', 'salary', 'tickets', 'reports', 'profile']) {
      const checkbox = container.querySelector(`#module-${modId}`)
      expect(checkbox).toBeInTheDocument()
      expect(checkbox).toHaveAttribute('aria-checked', 'true')
    }
    // Non-employee legacy checkboxes are gone
    for (const removedId of ['users', 'settings', 'analytics', 'notifications', 'billing']) {
      expect(container.querySelector(`#module-${removedId}`)).not.toBeInTheDocument()
    }

    // Clear All / Select All toggle works
    fireEvent.click(screen.getByRole('button', { name: /clear all/i }))
    expect(container.querySelector('#module-dashboard')).toHaveAttribute('aria-checked', 'false')
    fireEvent.click(screen.getByRole('button', { name: /select all/i }))
    expect(container.querySelector('#module-dashboard')).toHaveAttribute('aria-checked', 'true')
  })
})
