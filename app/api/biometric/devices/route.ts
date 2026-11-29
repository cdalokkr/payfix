import { NextRequest, NextResponse } from 'next/server';
import { asc, desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { biometricDevices, officeLocations } from '@/lib/db/schema';
import { tenantStorage } from '@/lib/tenant/store';
import {
    findSerialOwnerAcrossTenants,
    requireBiometricStaffContext,
} from '@/lib/services/biometric-tenant.service';

function formatDeviceRecord(
    d: {
        id: string;
        name: string;
        serial_number: string;
        location_id: string | null;
        location: string | null;
        ip_address: string | null;
        device_type: string | null;
        status: string | null;
        last_sync_time: Date | null;
        api_key: string | null;
    },
    locationMap: Map<string, string>
) {
    return {
        id: d.id,
        name: d.name,
        serialNumber: d.serial_number,
        locationId: d.location_id,
        locationName: (d.location_id ? locationMap.get(d.location_id) : null) || d.location || null,
        ipAddress: d.ip_address || '',
        deviceType: d.device_type || 'timewatch',
        status: (d.status === 'offline' ? 'offline' : 'active') as 'active' | 'offline',
        lastSyncTime: d.last_sync_time ? d.last_sync_time.toLocaleString('en-IN') : 'Never',
        lastSyncDate: d.last_sync_time ? d.last_sync_time.toISOString() : null,
        apiKey: d.api_key || undefined,
    };
}

/**
 * GET /api/biometric/devices
 * Returns biometric terminals and office locations strictly for the authenticated tenant workspace.
 */
export async function GET(req: NextRequest) {
    try {
        const auth = await requireBiometricStaffContext(req);
        if (!auth.ok) {
            return NextResponse.json({ error: auth.error }, { status: auth.status });
        }

        const data = await tenantStorage.run(auth.context, async () => {
            const [devices, locations] = await Promise.all([
                db.query.biometricDevices.findMany({
                    orderBy: [desc(biometricDevices.created_at)],
                }),
                db.query.officeLocations.findMany({
                    orderBy: [asc(officeLocations.name)],
                    columns: { id: true, name: true },
                }),
            ]);

            const locationMap = new Map<string, string>(
                locations.map((loc: { id: string; name: string }) => [loc.id, loc.name])
            );
            return {
                devices: devices.map((d: any) => formatDeviceRecord(d, locationMap)),
                locations,
            };
        });

        return NextResponse.json({
            success: true,
            devices: data.devices,
            locations: data.locations,
            apiKey: auth.tenantRecord.biometric_api_key,
            tenantName: auth.tenantRecord.company_name,
            tenantSlug: auth.tenantRecord.slug,
        });
    } catch (error: any) {
        console.error('[BiometricDevices GET] Error:', error);
        return NextResponse.json({ error: error.message || 'Failed to fetch devices' }, { status: 500 });
    }
}

/**
 * POST /api/biometric/devices
 * Registers a physical biometric device in the current tenant schema with global 1:1 serial exclusivity.
 */
export async function POST(req: NextRequest) {
    try {
        const auth = await requireBiometricStaffContext(req);
        if (!auth.ok) {
            return NextResponse.json({ error: auth.error }, { status: auth.status });
        }

        const body = await req.json();
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const serialNumber = typeof body.serialNumber === 'string' ? body.serialNumber.trim() : '';
        const locationId = typeof body.locationId === 'string' && body.locationId.trim() ? body.locationId.trim() : null;
        const ipAddress = typeof body.ipAddress === 'string' ? body.ipAddress.trim() : '';
        const deviceType = typeof body.deviceType === 'string' && body.deviceType.trim() ? body.deviceType.trim() : 'timewatch';

        if (!name || !serialNumber) {
            return NextResponse.json({ error: 'Device Name and Serial Number are required.' }, { status: 400 });
        }

        // Enforce strict 1:1 physical machine -> single tenant exclusivity across ALL tenants
        const existingOwner = await findSerialOwnerAcrossTenants(serialNumber);
        if (existingOwner) {
            const msg = existingOwner.tenantId === auth.tenantRecord.id
                ? `A device with serial number "${serialNumber}" is already registered in this workspace ("${existingOwner.deviceName}").`
                : `Physical terminal "${serialNumber}" is already linked to another tenant workspace (${existingOwner.companyName}). Remove it from that workspace before linking here.`;
            return NextResponse.json({ error: msg }, { status: 409 });
        }

        const inserted = await tenantStorage.run(auth.context, async () => {
            let resolvedLocationName = typeof body.locationName === 'string' && body.locationName.trim() ? body.locationName.trim() : null;
            if (locationId) {
                const loc = await db.query.officeLocations.findFirst({
                    where: eq(officeLocations.id, locationId),
                    columns: { id: true, name: true },
                });
                if (loc) resolvedLocationName = loc.name;
            }

            const [created] = await db.insert(biometricDevices).values({
                tenant_id: auth.tenantRecord.id,
                name,
                serial_number: serialNumber,
                location_id: locationId,
                location: resolvedLocationName,
                ip_address: ipAddress || null,
                device_type: deviceType,
                api_key: auth.tenantRecord.biometric_api_key,
                status: 'active',
            }).returning();

            const locMap = new Map<string, string>();
            if (created.location_id && resolvedLocationName) {
                locMap.set(created.location_id, resolvedLocationName);
            }
            return formatDeviceRecord(created, locMap);
        });

        return NextResponse.json({ success: true, device: inserted }, { status: 201 });
    } catch (error: any) {
        console.error('[BiometricDevices POST] Error:', error);
        return NextResponse.json({ error: error.message || 'Failed to register device' }, { status: 500 });
    }
}

/**
 * PUT /api/biometric/devices
 * Updates an existing biometric terminal inside the authenticated tenant workspace.
 */
export async function PUT(req: NextRequest) {
    try {
        const auth = await requireBiometricStaffContext(req);
        if (!auth.ok) {
            return NextResponse.json({ error: auth.error }, { status: auth.status });
        }

        const body = await req.json();
        const id = typeof body.id === 'string' ? body.id.trim() : '';
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const serialNumber = typeof body.serialNumber === 'string' ? body.serialNumber.trim() : '';
        const locationId = typeof body.locationId === 'string' && body.locationId.trim() ? body.locationId.trim() : null;
        const ipAddress = typeof body.ipAddress === 'string' ? body.ipAddress.trim() : '';
        const deviceType = typeof body.deviceType === 'string' && body.deviceType.trim() ? body.deviceType.trim() : 'timewatch';
        const status = body.status === 'offline' ? 'offline' : 'active';

        if (!id || !name || !serialNumber) {
            return NextResponse.json({ error: 'Device ID, Name, and Serial Number are required.' }, { status: 400 });
        }

        const existingDevice = await tenantStorage.run(auth.context, async () => {
            return db.query.biometricDevices.findFirst({
                where: eq(biometricDevices.id, id),
                columns: { id: true },
            });
        });

        if (!existingDevice) {
            return NextResponse.json({ error: 'Device not found in this workspace.' }, { status: 404 });
        }

        const conflictingOwner = await findSerialOwnerAcrossTenants(serialNumber, {
            tenantId: auth.tenantRecord.id,
            deviceId: id,
        });
        if (conflictingOwner) {
            const msg = conflictingOwner.tenantId === auth.tenantRecord.id
                ? `Serial number "${serialNumber}" is already used by "${conflictingOwner.deviceName}" in this workspace.`
                : `Physical terminal "${serialNumber}" is already linked to another tenant workspace (${conflictingOwner.companyName}).`;
            return NextResponse.json({ error: msg }, { status: 409 });
        }

        const updated = await tenantStorage.run(auth.context, async () => {
            let resolvedLocationName = typeof body.locationName === 'string' && body.locationName.trim() ? body.locationName.trim() : null;
            if (locationId) {
                const loc = await db.query.officeLocations.findFirst({
                    where: eq(officeLocations.id, locationId),
                    columns: { id: true, name: true },
                });
                if (loc) resolvedLocationName = loc.name;
            }

            const [row] = await db.update(biometricDevices)
                .set({
                    name,
                    serial_number: serialNumber,
                    location_id: locationId,
                    location: resolvedLocationName,
                    ip_address: ipAddress || null,
                    device_type: deviceType,
                    status,
                    updated_at: new Date(),
                })
                .where(eq(biometricDevices.id, id))
                .returning();

            const locMap = new Map<string, string>();
            if (row.location_id && resolvedLocationName) {
                locMap.set(row.location_id, resolvedLocationName);
            }
            return formatDeviceRecord(row, locMap);
        });

        return NextResponse.json({ success: true, device: updated });
    } catch (error: any) {
        console.error('[BiometricDevices PUT] Error:', error);
        return NextResponse.json({ error: error.message || 'Failed to update device' }, { status: 500 });
    }
}

export const PATCH = PUT;

/**
 * DELETE /api/biometric/devices
 * Deletes a biometric terminal from the authenticated tenant workspace.
 */
export async function DELETE(req: NextRequest) {
    try {
        const auth = await requireBiometricStaffContext(req);
        if (!auth.ok) {
            return NextResponse.json({ error: auth.error }, { status: auth.status });
        }

        let id = req.nextUrl.searchParams.get('id')?.trim() || '';
        if (!id) {
            try {
                const body = await req.json();
                id = typeof body.id === 'string' ? body.id.trim() : '';
            } catch {
                // Ignore empty body
            }
        }

        if (!id) {
            return NextResponse.json({ error: 'Device ID is required.' }, { status: 400 });
        }

        const deleted = await tenantStorage.run(auth.context, async () => {
            const rows = await db.delete(biometricDevices)
                .where(eq(biometricDevices.id, id))
                .returning({ id: biometricDevices.id });
            return rows[0] || null;
        });

        if (!deleted) {
            return NextResponse.json({ error: 'Device not found in this workspace.' }, { status: 404 });
        }

        return NextResponse.json({ success: true });
    } catch (error: any) {
        console.error('[BiometricDevices DELETE] Error:', error);
        return NextResponse.json({ error: error.message || 'Failed to delete device' }, { status: 500 });
    }
}
