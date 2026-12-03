'use client'

import dynamic from 'next/dynamic'

const WebVitalsReporter = dynamic(
  () => import('@/components/monitoring/web-vitals-reporter'),
  { ssr: false }
)

const PWARegister = dynamic(
  () => import('@/components/pwa/pwa-register'),
  { ssr: false }
)

export function ClientRuntimeIslands({ debug = false }: { debug?: boolean }) {
  return (
    <>
      <WebVitalsReporter debug={debug} />
      <PWARegister />
    </>
  )
}
