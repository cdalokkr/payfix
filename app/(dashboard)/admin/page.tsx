import { Suspense } from 'react'
import { PageErrorBoundary } from '@/components/ui/error-boundary'
import { AdminDashboardStreaming } from '@/components/dashboard/admin-dashboard-streaming'
import AdminDashboardLoading from './loading'
import { getServerClient } from '@/lib/trpc/server-client'
import { DASHBOARD_QUERY_PARAMS } from '@/lib/dashboard-config'
import { connection } from 'next/server'

async function AdminDashboardContent() {
  await connection()
  let initialData = null

  try {
    // Prefetch data on the server to eliminate initial loading skeletons
    const trpc = await getServerClient()
    initialData = await trpc.admin.dashboard.getUnifiedDashboardData(DASHBOARD_QUERY_PARAMS)
  } catch (error) {
    console.error('[ADMIN-PAGE] Prefetch failed:', error)
    // Fallback to client-side loading if prefetch fails
  }

  return <AdminDashboardStreaming initialData={initialData} />
}

export default function AdminDashboardPage() {
  return (
    <PageErrorBoundary>
      <Suspense fallback={<AdminDashboardLoading />}>
        <AdminDashboardContent />
      </Suspense>
    </PageErrorBoundary>
  )
}