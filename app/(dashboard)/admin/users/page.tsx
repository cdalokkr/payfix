import { Suspense } from 'react'
import type { Metadata } from 'next'
import UserManagement from '@/features/users/components/user-management'
import { UserManagementErrorBoundary } from './user-management-error-boundary'
import UsersPageLoading from './loading'
import { getServerClient } from '@/lib/trpc/server-client'
import { headers } from 'next/headers'
import { connection } from 'next/server'

export const metadata: Metadata = {
  title: 'Manage Users - Admin Dashboard',
  description: 'Comprehensive user management interface with advanced filtering, role management, and bulk operations for system administrators.',
  keywords: ['admin', 'users', 'management', 'user administration', 'roles', 'permissions'],
  robots: 'noindex, nofollow', // Admin pages should not be indexed
}

async function UsersPageContent() {
  await connection()
  let initialData: any = undefined
  // The proxy derives this value from the registry-backed tenant. It is only
  // used to partition the browser cache; the server verifies it against the
  // trusted context before querying any data.
  const headerStore = await headers()
  const tenantScope = headerStore.get('x-tenant-id') || 'unresolved'

  try {
    // Stream users prefetch inside Suspense so the shell renders immediately
    const trpc = await getServerClient()
    initialData = await trpc.admin.users.getUsers({
      page: 1,
      limit: 9999,
      getAll: true,
      tenantScope,
    })
  } catch (error) {
    console.error('[USERS-PAGE] Prefetch failed:', error)
    // initialData remains undefined, hook will fetch on client as fallback
  }

  return <UserManagement initialData={initialData} tenantScope={tenantScope} />
}

export default function UsersPage() {
  return (
    <UserManagementErrorBoundary>
      <Suspense fallback={<UsersPageLoading />}>
        <UsersPageContent />
      </Suspense>
    </UserManagementErrorBoundary>
  )
}