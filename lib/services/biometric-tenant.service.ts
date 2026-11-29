import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { eq, sql } from 'drizzle-orm';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { centralDb, db } from '@/lib/db';
import { masterDb } from '@/lib/db/master-connection';
import { tenants } from '@/lib/db/master-schema';
import { biometricDevices, profiles } from '@/lib/db/schema';
import { tenantStorage } from '@/lib/tenant/store';
import {
    assertTenantSchemaName,
    PRIMARY_TENANT_FALLBACK,
} from '@/lib/tenant/schema-contract';
import {
    resolveTrustedTenantFromRequest,
    tenantMetadataToTrustedContext,
    type TrustedTenantContext,
} from '@/lib/tenant/trusted-context';
import type { TenantMetadata } from '@/lib/tenant/resolver';

export interface BiometricStaffAuthSuccess {
    ok: true;
    context: TrustedTenantContext;
    userId: string;
    role: string;
    tenantRecord: {
        id: string;
        slug: string;
        company_name: string;
        tenant_schema: string | null;
        biometric_api_key: string;
    };
}

export interface BiometricStaffAuthFailure {
    ok: false;
    status: 400 | 401 | 403 | 404;
    error: string;
}

export type BiometricStaffAuthResult = BiometricStaffAuthSuccess | BiometricStaffAuthFailure;

export interface SerialOwnerMatch {
    tenantId: string;
    tenantSlug: string;
    companyName: string;
    deviceId: string;
    deviceName: string;
}

const ALLOWED_STAFF_ROLES = new Set(['admin', 'moderator', 'super_admin']);

/**
 * Generates a unique, high-entropy tenant biometric bearer key and persists it
 * on the tenant registry row so no tenant falls back to a shared placeholder.
 */
async function ensureTenantBiometricApiKey(tenantId: string, existingKey: string | null | undefined): Promise<string> {
    if (existingKey && existingKey.trim().length >= 16) {
        return existingKey.trim();
    }

    const generated = `bfx_live_${crypto.randomBytes(18).toString('hex')}`;
    await masterDb
        .update(tenants)
        .set({ biometric_api_key: generated, updated_at: new Date() })
        .where(eq(tenants.id, tenantId));
    return generated;
}

/**
 * Authenticates an Admin/Moderator request strictly inside its verified tenant context.
 * Never falls back to 'primary' or trusts unverified headers when context is absent.
 */
export async function requireBiometricStaffContext(req: NextRequest): Promise<BiometricStaffAuthResult> {
    const context = await resolveTrustedTenantFromRequest(req);
    if (!context) {
        return { ok: false, status: 400, error: 'Verified tenant workspace context is required.' };
    }

    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
        return { ok: false, status: 401, error: 'Authentication required.' };
    }

    const staffProfile = await tenantStorage.run(context, async () => {
        return db.query.profiles.findFirst({
            where: eq(profiles.id, user.id),
            columns: { id: true, role: true, status: true },
        });
    });

    if (!staffProfile || !ALLOWED_STAFF_ROLES.has(staffProfile.role)) {
        return { ok: false, status: 403, error: 'Admin or moderator permissions are required to manage biometric hardware.' };
    }

    if (staffProfile.status === 'deactive' || staffProfile.status === 'deleted') {
        return { ok: false, status: 403, error: 'Your workspace account is inactive.' };
    }

    const tenantRow = await masterDb.query.tenants.findFirst({
        where: eq(tenants.id, context.tenantId),
        columns: {
            id: true,
            slug: true,
            company_name: true,
            tenant_schema: true,
            biometric_api_key: true,
        },
    });

    if (!tenantRow) {
        return { ok: false, status: 404, error: 'Workspace registry record not found.' };
    }

    const apiKey = await ensureTenantBiometricApiKey(tenantRow.id, tenantRow.biometric_api_key);

    return {
        ok: true,
        context,
        userId: user.id,
        role: staffProfile.role,
        tenantRecord: {
            id: tenantRow.id,
            slug: tenantRow.slug,
            company_name: tenantRow.company_name,
            tenant_schema: tenantRow.tenant_schema,
            biometric_api_key: apiKey,
        },
    };
}

/**
 * Checks whether a physical biometric terminal serial number is already registered in
 * ANY tenant schema, enforcing strict 1:1 physical machine-to-workspace exclusivity.
 */
export async function findSerialOwnerAcrossTenants(
    serialNumber: string,
    exclude?: { tenantId: string; deviceId: string }
): Promise<SerialOwnerMatch | null> {
    const cleanSerial = serialNumber.trim();
    if (!cleanSerial) return null;

    const allTenants = await masterDb.query.tenants.findMany({
        columns: {
            id: true,
            slug: true,
            company_name: true,
            status: true,
            tenant_schema: true,
            database_url: true,
            trial_start: true,
            trial_end: true,
            license_expires_at: true,
        },
    });

    const candidates = allTenants.length > 0
        ? allTenants
        : [PRIMARY_TENANT_FALLBACK];

    for (const tenant of candidates) {
        if (tenant.status === 'cancelled') continue;

        try {
            if (tenant.database_url) {
                const trustedCtx = tenantMetadataToTrustedContext(tenant as unknown as TenantMetadata);
                if (!trustedCtx) continue;
                const match = await tenantStorage.run(trustedCtx, async () => {
                    return db.query.biometricDevices.findFirst({
                        where: sql`LOWER(${biometricDevices.serial_number}) = LOWER(${cleanSerial})`,
                        columns: { id: true, name: true },
                    });
                });
                if (match && !(exclude && exclude.tenantId === tenant.id && exclude.deviceId === match.id)) {
                    return {
                        tenantId: tenant.id,
                        tenantSlug: tenant.slug,
                        companyName: tenant.company_name,
                        deviceId: match.id,
                        deviceName: match.name,
                    };
                }
                continue;
            }

            if (!tenant.tenant_schema) continue;
            assertTenantSchemaName(tenant.tenant_schema);
            const schemaName = tenant.tenant_schema;
            const rows = await centralDb.execute(sql`
                SELECT id, name
                FROM ${sql.raw(schemaName)}.biometric_devices
                WHERE LOWER(serial_number) = LOWER(${cleanSerial})
                LIMIT 1
            `);
            const match = rows[0] as { id?: string; name?: string } | undefined;
            if (match?.id && !(exclude && exclude.tenantId === tenant.id && exclude.deviceId === match.id)) {
                return {
                    tenantId: tenant.id,
                    tenantSlug: tenant.slug,
                    companyName: tenant.company_name,
                    deviceId: match.id,
                    deviceName: match.name || cleanSerial,
                };
            }
        } catch (err) {
            console.warn(`[BiometricTenant] Skipping schema probe for tenant ${tenant.slug}:`, err);
        }
    }

    return null;
}
