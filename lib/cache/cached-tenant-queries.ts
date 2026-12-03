import { cacheLife, cacheTag } from 'next/cache'
import { desc, eq } from 'drizzle-orm'
import { db, runWithTenantSchema } from '@/lib/db'
import { masterDb } from '@/lib/db/master-connection'
import { tenants, tenantBranding } from '@/lib/db/master-schema'
import { officeSettings, officeLocations, designations, officeClosures } from '@/lib/db/schema'
import { tenantTag } from './tenant-cache'

/**
 * Cross-deployment cached tenant branding loader.
 *
 * Uses Next.js 16.5 `'use cache: remote'` with explicit `tenantId` argument,
 * tenant-scoped cache tags, and no dynamic `process.env[key]` reads so entries
 * persist across deployments when this function and its dependencies are unchanged.
 */
export async function getCachedTenantBranding(tenantId: string) {
  'use cache: remote'
  if (process.env.NODE_ENV !== 'test') {
    cacheLife('hours')
    cacheTag(tenantTag(tenantId, 'branding'))
  }

  const [tenantRecord, brandingRecord] = await Promise.all([
    masterDb.query.tenants.findFirst({
      where: eq(tenants.id, tenantId),
    }),
    masterDb.query.tenantBranding
      .findFirst({
        where: eq(tenantBranding.tenant_id, tenantId),
      })
      .catch(() => null),
  ])

  if (!tenantRecord) {
    return null
  }

  return {
    tenantId: tenantRecord.id,
    slug: tenantRecord.slug,
    companyName: tenantRecord.company_name,
    adminEmail: tenantRecord.admin_email,
    branding: brandingRecord
      ? {
          appName: brandingRecord.app_name || tenantRecord.company_name,
          shortName: brandingRecord.short_name || tenantRecord.company_name,
          tagline: brandingRecord.tagline || null,
          logoUrl: brandingRecord.logo_url || null,
          faviconUrl: brandingRecord.favicon_url || null,
          splashUrl: brandingRecord.splash_url || null,
          primaryColor: brandingRecord.primary_color || '#4f46e5',
          secondaryColor: brandingRecord.secondary_color || '#0f172a',
          accentColor: brandingRecord.accent_color || '#f59e0b',
          companyLegalName: brandingRecord.company_legal_name || tenantRecord.company_name,
          companyAddress: brandingRecord.company_address || null,
          city: brandingRecord.city || null,
          state: brandingRecord.state || null,
          pincode: brandingRecord.pincode || null,
          country: brandingRecord.country || 'India',
          contactEmail: brandingRecord.contact_email || tenantRecord.admin_email,
          contactPhone: brandingRecord.contact_phone || null,
          website: brandingRecord.website || null,
          taxId: brandingRecord.tax_id || null,
          reportLogoHeight: brandingRecord.report_logo_height ?? 24,
          reportLogoAlignment:
            (brandingRecord.report_logo_alignment as 'left' | 'center' | 'right') || 'left',
          payslipNotes:
            brandingRecord.payslip_notes ||
            'This is a computer generated payslip and does not require a signature.',
        }
      : {
          appName: tenantRecord.company_name,
          shortName: tenantRecord.company_name,
          tagline: null,
          logoUrl: null,
          faviconUrl: null,
          splashUrl: null,
          primaryColor: '#4f46e5',
          secondaryColor: '#0f172a',
          accentColor: '#f59e0b',
          companyLegalName: tenantRecord.company_name,
          companyAddress: null,
          city: null,
          state: null,
          pincode: null,
          country: 'India',
          contactEmail: tenantRecord.admin_email,
          contactPhone: null,
          website: null,
          taxId: null,
          reportLogoHeight: 24,
          reportLogoAlignment: 'left' as const,
          payslipNotes:
            'This is a computer generated payslip and does not require a signature.',
        },
  }
}

export async function getCachedOfficeSettingsRemote(tenantId: string, tenantSchema: string) {
  'use cache: remote'
  if (process.env.NODE_ENV !== 'test') {
    cacheLife('hours')
    cacheTag(tenantTag(tenantId, 'settings'))
  }

  return runWithTenantSchema(tenantSchema, async () => {
    const data = await db
      .select({
        id: officeSettings.id,
        default_check_in: officeSettings.default_check_in,
        default_check_out: officeSettings.default_check_out,
        off_days: officeSettings.off_days,
        daily_working_hours: officeSettings.daily_working_hours,
        absent_deduction_multiplier: officeSettings.absent_deduction_multiplier,
        pf_enabled: officeSettings.pf_enabled,
        esi_enabled: officeSettings.esi_enabled,
        annual_paid_leaves: officeSettings.annual_paid_leaves,
        leave_structure: officeSettings.leave_structure,
      })
      .from(officeSettings)
      .limit(1)

    return data[0] || null
  })
}

export async function getCachedActiveOfficeLocationsRemote(tenantId: string, tenantSchema: string) {
  'use cache: remote'
  if (process.env.NODE_ENV !== 'test') {
    cacheLife('hours')
    cacheTag(tenantTag(tenantId, 'locations'))
  }

  return runWithTenantSchema(tenantSchema, async () => {
    return db
      .select({
        id: officeLocations.id,
        name: officeLocations.name,
        address: officeLocations.address,
        latitude: officeLocations.latitude,
        longitude: officeLocations.longitude,
        radius_meters: officeLocations.radius_meters,
        is_active: officeLocations.is_active,
        check_in_time: officeLocations.check_in_time,
        check_out_time: officeLocations.check_out_time,
        buffer_minutes: officeLocations.buffer_minutes,
        off_days: officeLocations.off_days,
        daily_working_hours: officeLocations.daily_working_hours,
        absent_deduction_multiplier: officeLocations.absent_deduction_multiplier,
      })
      .from(officeLocations)
      .where(eq(officeLocations.is_active, true))
  })
}

export async function getCachedDesignationsRemote(tenantId: string, tenantSchema: string) {
  'use cache: remote'
  if (process.env.NODE_ENV !== 'test') {
    cacheLife('hours')
    cacheTag(tenantTag(tenantId, 'designations'))
  }

  return runWithTenantSchema(tenantSchema, async () => {
    return db
      .select({
        id: designations.id,
        name: designations.name,
        department_id: designations.department_id,
        description: designations.description,
        role: designations.role,
        created_at: designations.created_at,
        updated_at: designations.updated_at,
      })
      .from(designations)
      .orderBy(desc(designations.name))
  })
}

export async function getCachedOfficeClosuresRemote(tenantId: string, tenantSchema: string) {
  'use cache: remote'
  if (process.env.NODE_ENV !== 'test') {
    cacheLife('hours')
    cacheTag(tenantTag(tenantId, 'closures'))
  }

  return runWithTenantSchema(tenantSchema, async () => {
    return db
      .select({
        id: officeClosures.id,
        date: officeClosures.date,
        reason: officeClosures.reason,
        type: officeClosures.type,
        location_id: officeClosures.location_id,
        created_at: officeClosures.created_at,
      })
      .from(officeClosures)
      .orderBy(desc(officeClosures.date))
  })
}
