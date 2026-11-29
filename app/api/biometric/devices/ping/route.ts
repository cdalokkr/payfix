import net from 'net';
import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { biometricDevices, biometricRawLogs } from '@/lib/db/schema';
import { tenantStorage } from '@/lib/tenant/store';
import { requireBiometricStaffContext } from '@/lib/services/biometric-tenant.service';

const HEARTBEAT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const RAW_LOG_WINDOW_MS = 60 * 60 * 1000; // 60 minutes

function getDefaultPort(deviceType: string): number {
    switch (deviceType.toLowerCase()) {
        case 'adms':
            return 4370;
        case 'timewatch':
        case 'fkweb':
        case 'biomax':
        case 'socket':
        default:
            return 5005;
    }
}

function parseHostAndPort(ipAddress: string, deviceType: string): { host: string; port: number } {
    const cleaned = ipAddress.trim().replace(/^https?:\/\//i, '').split('/')[0];
    const lastColon = cleaned.lastIndexOf(':');
    if (lastColon > 0) {
        const parsedPort = Number(cleaned.slice(lastColon + 1));
        if (Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535) {
            return { host: cleaned.slice(0, lastColon), port: parsedPort };
        }
    }
    return { host: cleaned, port: getDefaultPort(deviceType) };
}

function probeTcp(host: string, port: number, timeoutMs = 2500): Promise<{ reachable: boolean; latency: number; error?: string }> {
    return new Promise((resolve) => {
        if (!host) {
            resolve({ reachable: false, latency: 0, error: 'Missing host/IP address' });
            return;
        }
        const startedAt = Date.now();
        const socket = new net.Socket();
        let settled = false;

        const finish = (reachable: boolean, error?: string) => {
            if (settled) return;
            settled = true;
            socket.destroy();
            resolve({ reachable, latency: Date.now() - startedAt, error });
        };

        socket.setTimeout(timeoutMs);
        socket.on('connect', () => finish(true));
        socket.on('timeout', () => finish(false, `TCP timeout after ${timeoutMs}ms`));
        socket.on('error', (err) => finish(false, err.message));
        socket.connect(port, host);
    });
}

/**
 * POST /api/biometric/devices/ping
 * Checks connectivity for a device strictly within the authenticated tenant schema.
 * Prioritizes Local Server PC Cloud Bridge heartbeat/sync timestamps over direct cloud-to-LAN TCP probes.
 */
export async function POST(req: NextRequest) {
    try {
        const auth = await requireBiometricStaffContext(req);
        if (!auth.ok) {
            return NextResponse.json({ error: auth.error }, { status: auth.status });
        }

        const body = await req.json();
        const deviceId = typeof body.id === 'string' && body.id.trim()
            ? body.id.trim()
            : typeof body.deviceId === 'string' && body.deviceId.trim()
                ? body.deviceId.trim()
                : null;
        const ipAddress = typeof body.ipAddress === 'string' ? body.ipAddress.trim() : '';
        const deviceType = typeof body.deviceType === 'string' && body.deviceType.trim() ? body.deviceType.trim() : 'timewatch';
        const serialNumber = typeof body.serialNumber === 'string' ? body.serialNumber.trim() : '';

        const checkedAt = new Date().toISOString();

        const outcome = await tenantStorage.run(auth.context, async () => {
            let device = deviceId
                ? await db.query.biometricDevices.findFirst({ where: eq(biometricDevices.id, deviceId) })
                : null;

            if (!device && serialNumber) {
                device = await db.query.biometricDevices.findFirst({
                    where: sql`LOWER(TRIM(${biometricDevices.serial_number})) = LOWER(${serialNumber})`,
                });
            }

            if (!device && ipAddress) {
                device = await db.query.biometricDevices.findFirst({
                    where: eq(biometricDevices.ip_address, ipAddress),
                });
            }

            const nowMs = Date.now();
            const isRevoked = device?.status === 'disabled' || device?.status === 'revoked';

            // 1. Check recent Cloud Bridge heartbeat / push sync
            if (device?.last_sync_time && !isRevoked) {
                const ageMs = nowMs - device.last_sync_time.getTime();
                if (ageMs <= HEARTBEAT_WINDOW_MS) {
                    if (device.status !== 'active') {
                        await db.update(biometricDevices)
                            .set({ status: 'active', updated_at: new Date() })
                            .where(eq(biometricDevices.id, device.id));
                    }
                    const minsAgo = Math.max(0, Math.round(ageMs / 60000));
                    return {
                        reachable: true,
                        status: 'active' as const,
                        latency: 1,
                        mode: 'cloud_bridge',
                        message: `Online via Local Server PC Cloud Bridge (last heartbeat ${minsAgo === 0 ? 'just now' : `${minsAgo}m ago`}).`,
                        detectedSerialNumber: device.serial_number,
                    };
                }
            }

            // 2. Check recent raw punch activity strictly inside THIS tenant schema
            if (device?.serial_number && !isRevoked) {
                const recentSince = new Date(nowMs - RAW_LOG_WINDOW_MS);
                const recentLog = await db.query.biometricRawLogs.findFirst({
                    where: and(
                        sql`LOWER(TRIM(${biometricRawLogs.device_id})) = LOWER(TRIM(${device.serial_number}))`,
                        gte(biometricRawLogs.punch_time, recentSince)
                    ),
                    orderBy: [desc(biometricRawLogs.punch_time)],
                    columns: { id: true, punch_time: true },
                });

                if (recentLog) {
                    if (device.status !== 'active') {
                        await db.update(biometricDevices)
                            .set({ status: 'active', updated_at: new Date() })
                            .where(eq(biometricDevices.id, device.id));
                    }
                    return {
                        reachable: true,
                        status: 'active' as const,
                        latency: 2,
                        mode: 'recent_logs',
                        message: `Active punch activity logged at ${recentLog.punch_time.toLocaleTimeString('en-IN')}.`,
                        detectedSerialNumber: device.serial_number,
                    };
                }
            }

            // 3. Direct TCP socket probe (works when backend and terminal share LAN)
            const targetIp = ipAddress || device?.ip_address || '';
            const { host, port } = parseHostAndPort(targetIp, deviceType || device?.device_type || 'timewatch');
            const tcp = await probeTcp(host, port);

            if (tcp.reachable) {
                if (device && !isRevoked) {
                    await db.update(biometricDevices)
                        .set({ status: 'active', updated_at: new Date() })
                        .where(eq(biometricDevices.id, device.id));
                }
                return {
                    reachable: true,
                    status: 'active' as const,
                    latency: tcp.latency,
                    mode: 'direct_tcp',
                    message: `Direct TCP connection succeeded on ${host}:${port} (${tcp.latency}ms).`,
                    detectedSerialNumber: device?.serial_number || null,
                };
            }

            // 4. Mark unreachable
            if (device && !isRevoked) {
                await db.update(biometricDevices)
                    .set({ status: 'offline', updated_at: new Date() })
                    .where(eq(biometricDevices.id, device.id));
            }

            return {
                reachable: false,
                status: 'offline' as const,
                latency: tcp.latency,
                mode: 'offline',
                message: `No Local PC Cloud Bridge heartbeat received in the last 15 mins (${tcp.error || `TCP ${host}:${port} unreachable from cloud`}). Start NIYAMO Sync Agent on the office PC.`,
                detectedSerialNumber: device?.serial_number || null,
            };
        });

        return NextResponse.json({
            success: true,
            ...outcome,
            checkedAt,
        });
    } catch (error: any) {
        console.error('[BiometricDevices Ping] Error:', error);
        return NextResponse.json({ error: error.message || 'Failed to ping device' }, { status: 500 });
    }
}
