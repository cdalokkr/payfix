import type { Metadata } from 'next'
import NiyamoParallaxSite from '@/components/landing/NiyamoParallaxSite'

export const metadata: Metadata = {
  title: 'NIYAMO — Biometric Attendance, Geofencing & Automated Payroll Cloud',
  description:
    'Multi-tenant workforce platform unifying 512-d AI face verification, entrance kiosks, GPS geofencing, eSSL hardware sync, shift rostering, and automated payroll.',
}

export default async function HomePage() {
  return <NiyamoParallaxSite />
}
