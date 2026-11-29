/** @jest-environment node */

import fs from 'fs';
import os from 'os';
import path from 'path';

jest.mock('@/lib/db', () => ({
    centralDb: {
        execute: jest.fn(),
    },
    db: {
        query: {
            biometricDevices: {
                findFirst: jest.fn(),
                findMany: jest.fn(),
            },
            biometricRawLogs: {
                findFirst: jest.fn(),
                findMany: jest.fn(),
            },
            officeLocations: {
                findFirst: jest.fn(),
                findMany: jest.fn(),
            },
            employeeSettings: {
                findFirst: jest.fn(),
            },
            attendanceSessions: {
                findFirst: jest.fn(),
            },
            profiles: {
                findFirst: jest.fn(),
                findMany: jest.fn(),
            },
        },
        update: jest.fn(),
        insert: jest.fn(),
        delete: jest.fn(),
    },
}));

jest.mock('@/lib/db/master-connection', () => ({
    masterDb: {
        query: {
            tenants: {
                findFirst: jest.fn(),
                findMany: jest.fn(),
            },
        },
        update: jest.fn(),
    },
}));

jest.mock('@/lib/supabase/server', () => ({
    createServerSupabaseClient: jest.fn(),
}));

jest.mock('@/lib/tenant/trusted-context', () => {
    const actual = jest.requireActual('@/lib/tenant/trusted-context');
    return {
        ...actual,
        resolveTrustedTenantFromRequest: jest.fn(),
    };
});

jest.mock('@/lib/services/attendance.service', () => ({
    AttendanceService: {
        clockIn: jest.fn(),
        clockOut: jest.fn(),
    },
}));

import { NextRequest } from 'next/server';
import { POST as syncBiometric } from '@/app/api/biometric/sync/route';
import { GET as getDevices, POST as registerDevice } from '@/app/api/biometric/devices/route';
import { POST as pingDevice } from '@/app/api/biometric/devices/ping/route';
import { centralDb, db } from '@/lib/db';
import { masterDb } from '@/lib/db/master-connection';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { resolveTrustedTenantFromRequest } from '@/lib/tenant/trusted-context';

const syncAgent = require('../sync-agent/sync-punch.js');

const tenantA = {
    id: '11111111-1111-4111-8111-111111111111',
    slug: 'alpha',
    database_url: null,
    tenant_schema: 'tenant_alpha',
    company_name: 'Alpha Corp',
    biometric_api_key: 'bfx_live_alpha_key_1234567890',
    status: 'active',
    plan: null,
};

const tenantB = {
    id: '22222222-2222-4222-8222-222222222222',
    slug: 'beta',
    database_url: null,
    tenant_schema: 'tenant_beta',
    company_name: 'Beta Industries',
    biometric_api_key: 'bfx_live_beta_key_0987654321',
    status: 'active',
    plan: null,
};

function setupUpdateMock(returningRows: unknown[] = []) {
    jest.mocked(db.update).mockImplementation(() => ({
        set: jest.fn(() => ({
            where: jest.fn(() => ({
                returning: jest.fn().mockResolvedValue(returningRows),
            })),
        })),
    } as never));
}

describe('strict single-tenant biometric isolation', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        setupUpdateMock();
    });

    it('rejects sync requests with missing or unknown API keys (401)', async () => {
        jest.mocked(masterDb.query.tenants.findFirst).mockResolvedValue(null as never);

        const req = new NextRequest('http://localhost/api/biometric/sync', {
            method: 'POST',
            headers: { authorization: 'Bearer bfx_live_wrong_key' },
            body: JSON.stringify({
                deviceId: 'TIPL596270523057',
                heartbeat: true,
                logs: [],
            }),
        });

        const res = await syncBiometric(req);
        expect(res.status).toBe(401);
    });

    it('recovers an offline device to active on heartbeat and returns verified tenant metadata', async () => {
        jest.mocked(masterDb.query.tenants.findFirst).mockResolvedValue(tenantA as never);
        jest.mocked(db.query.biometricDevices.findFirst).mockResolvedValue({
            id: 'dev-alpha-1',
            name: 'Main Gate ATF-305',
            serial_number: 'TIPL596270523057',
            status: 'offline',
            location_id: null,
        } as never);

        const req = new NextRequest('http://localhost/api/biometric/sync', {
            method: 'POST',
            headers: { authorization: `Bearer ${tenantA.biometric_api_key}` },
            body: JSON.stringify({
                deviceId: 'TIPL596270523057',
                heartbeat: true,
                logs: [],
            }),
        });

        const res = await syncBiometric(req);
        expect(res.status).toBe(200);
        const json = await res.json();
        expect(json).toMatchObject({
            success: true,
            heartbeat: true,
            tenantSlug: 'alpha',
            companyName: 'Alpha Corp',
            deviceSerial: 'TIPL596270523057',
        });
        expect(db.update).toHaveBeenCalledTimes(1);
    });

    it('blocks disabled or revoked devices even when bearer key is valid (403)', async () => {
        jest.mocked(masterDb.query.tenants.findFirst).mockResolvedValue(tenantA as never);
        jest.mocked(db.query.biometricDevices.findFirst).mockResolvedValue({
            id: 'dev-alpha-1',
            serial_number: 'TIPL596270523057',
            status: 'disabled',
        } as never);

        const req = new NextRequest('http://localhost/api/biometric/sync', {
            method: 'POST',
            headers: { authorization: `Bearer ${tenantA.biometric_api_key}` },
            body: JSON.stringify({
                deviceId: 'TIPL596270523057',
                heartbeat: true,
                logs: [],
            }),
        });

        const res = await syncBiometric(req);
        expect(res.status).toBe(403);
    });

    it('fails closed on GET /api/biometric/devices when verified tenant context is missing (no primary fallback)', async () => {
        jest.mocked(resolveTrustedTenantFromRequest).mockResolvedValue(null);

        const req = new NextRequest('http://localhost/api/biometric/devices');
        const res = await getDevices(req);

        expect(res.status).toBe(400);
        const body = await res.json();
        expect(body.error).toContain('Verified tenant workspace context is required');
    });

    it('blocks registering a serial number already linked to another tenant (409 Conflict)', async () => {
        jest.mocked(resolveTrustedTenantFromRequest).mockResolvedValue({
            tenantId: tenantB.id,
            slug: tenantB.slug,
            databaseUrl: null,
            tenantSchema: tenantB.tenant_schema,
            brandName: tenantB.company_name,
            licenseExpiresAt: null,
            trusted: true,
        });
        jest.mocked(createServerSupabaseClient).mockResolvedValue({
            auth: {
                getUser: jest.fn().mockResolvedValue({ data: { user: { id: 'admin-b' } } }),
            },
        } as never);
        jest.mocked(db.query.profiles.findFirst).mockResolvedValue({
            id: 'admin-b',
            role: 'admin',
            status: 'active',
        } as never);
        jest.mocked(masterDb.query.tenants.findFirst).mockResolvedValue(tenantB as never);
        jest.mocked(masterDb.query.tenants.findMany).mockResolvedValue([tenantA, tenantB] as never);

        // Tenant A schema already owns TIPL596270523057
        jest.mocked(centralDb.execute).mockResolvedValueOnce([
            { id: 'dev-alpha-1', name: 'Alpha Gate' },
        ] as never);

        const req = new NextRequest('http://localhost/api/biometric/devices', {
            method: 'POST',
            body: JSON.stringify({
                name: 'Beta Gate',
                serialNumber: 'TIPL596270523057',
                deviceType: 'timewatch',
            }),
        });

        const res = await registerDevice(req);
        expect(res.status).toBe(409);
        const json = await res.json();
        expect(json.error).toContain('Alpha Corp');
        expect(db.insert).not.toHaveBeenCalled();
    });

    it('reports device online via Cloud Bridge heartbeat on ping without requiring inbound LAN access', async () => {
        jest.mocked(resolveTrustedTenantFromRequest).mockResolvedValue({
            tenantId: tenantA.id,
            slug: tenantA.slug,
            databaseUrl: null,
            tenantSchema: tenantA.tenant_schema,
            brandName: tenantA.company_name,
            licenseExpiresAt: null,
            trusted: true,
        });
        jest.mocked(createServerSupabaseClient).mockResolvedValue({
            auth: {
                getUser: jest.fn().mockResolvedValue({ data: { user: { id: 'admin-a' } } }),
            },
        } as never);
        jest.mocked(db.query.profiles.findFirst).mockResolvedValue({
            id: 'admin-a',
            role: 'admin',
            status: 'active',
        } as never);
        jest.mocked(masterDb.query.tenants.findFirst).mockResolvedValue(tenantA as never);
        jest.mocked(db.query.biometricDevices.findFirst).mockResolvedValue({
            id: 'dev-alpha-1',
            name: 'Main Gate',
            serial_number: 'TIPL596270523057',
            status: 'active',
            last_sync_time: new Date(Date.now() - 2 * 60 * 1000), // 2 minutes ago
        } as never);

        const req = new NextRequest('http://localhost/api/biometric/devices/ping', {
            method: 'POST',
            body: JSON.stringify({
                id: 'dev-alpha-1',
                ipAddress: '192.168.1.101:5005',
                deviceType: 'timewatch',
                serialNumber: 'TIPL596270523057',
            }),
        });

        const res = await pingDevice(req);
        expect(res.status).toBe(200);
        const json = await res.json();
        expect(json.reachable).toBe(true);
        expect(json.mode).toBe('cloud_bridge');
        expect(json.status).toBe('active');
    });

    it('isolates sync-agent offline queue by API key fingerprint so punches never cross tenants', () => {
        const tmpFile = path.join(os.tmpdir(), `niyamo-queue-test-${Date.now()}.json`);
        try {
            const hashAlpha = syncAgent.computeKeyHash(tenantA.biometric_api_key);
            const hashBeta = syncAgent.computeKeyHash(tenantB.biometric_api_key);
            expect(hashAlpha).not.toBe(hashBeta);

            syncAgent.enqueuePunch(
                {
                    apiKeyHash: hashAlpha,
                    deviceId: 'TIPL596270523057',
                    userId: '80',
                    timestamp: '2026-11-29T09:00:00+05:30',
                    punchType: 0,
                },
                tmpFile
            );
            syncAgent.enqueuePunch(
                {
                    apiKeyHash: hashBeta,
                    deviceId: 'BETA999999',
                    userId: '12',
                    timestamp: '2026-11-29T09:05:00+05:30',
                    punchType: 0,
                },
                tmpFile
            );

            const queued = syncAgent.readQueueFile(tmpFile);
            expect(queued).toHaveLength(2);
            expect(queued.filter((q: { apiKeyHash: string }) => q.apiKeyHash === hashAlpha)).toHaveLength(1);
            expect(queued.filter((q: { apiKeyHash: string }) => q.apiKeyHash === hashBeta)).toHaveLength(1);
        } finally {
            if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
        }
    });
});
