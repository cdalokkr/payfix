import { NextRequest, NextResponse } from 'next/server';
import { and, asc, desc, eq, inArray, ne, or, isNull } from 'drizzle-orm';
import { db } from '@/lib/db';
import { biometricRawLogs, employeeSettings, profiles } from '@/lib/db/schema';
import { tenantStorage } from '@/lib/tenant/store';
import { requireBiometricStaffContext } from '@/lib/services/biometric-tenant.service';

/**
 * GET /api/biometric/users/mapping
 * Lists employees/moderators, biometric Machine ID mappings, and unmapped hardware punches
 * strictly inside the authenticated tenant schema.
 */
export async function GET(req: NextRequest) {
    try {
        const auth = await requireBiometricStaffContext(req);
        if (!auth.ok) {
            return NextResponse.json({ error: auth.error }, { status: auth.status });
        }

        const result = await tenantStorage.run(auth.context, async () => {
            const [staffProfiles, recentLogs] = await Promise.all([
                db.query.profiles.findMany({
                    where: and(
                        inArray(profiles.role, ['employee', 'moderator']),
                        or(isNull(profiles.status), ne(profiles.status, 'deleted'))
                    ),
                    with: {
                        department: { columns: { name: true } },
                        designation: { columns: { name: true } },
                        settings: { columns: { profile_id: true, biometric_device_user_id: true } },
                    },
                    orderBy: [asc(profiles.full_name)],
                }),
                db.query.biometricRawLogs.findMany({
                    orderBy: [desc(biometricRawLogs.punch_time)],
                    limit: 500,
                    columns: {
                        biometric_user_id: true,
                        device_id: true,
                        punch_time: true,
                    },
                }),
            ]);

            const users = staffProfiles.map((p: any) => ({
                id: p.id,
                fullName: p.full_name || p.email || 'Unnamed Staff',
                email: p.email || '',
                role: p.role || 'employee',
                departmentName: p.department?.name || null,
                designationName: p.designation?.name || null,
                biometricDeviceId: p.settings?.biometric_device_user_id?.trim() || null,
                hasSettings: !!p.settings,
            }));

            const linkedIds = new Set<string>();
            let maxNumericId = 0;
            for (const u of users) {
                if (u.biometricDeviceId) {
                    linkedIds.add(u.biometricDeviceId);
                    const parsed = Number(u.biometricDeviceId);
                    if (Number.isInteger(parsed) && parsed > maxNumericId) {
                        maxNumericId = parsed;
                    }
                }
            }

            // Aggregate unmapped biometric user IDs in the exact shape expected by BiometricDevicesManager
            const unmappedMap = new Map<string, { biometricUserId: string; deviceId: string | null; punchTime: string; count: number }>();
            for (const log of recentLogs) {
                const rawUserId = log.biometric_user_id?.trim();
                if (!rawUserId || linkedIds.has(rawUserId)) continue;

                const existing = unmappedMap.get(rawUserId);
                if (!existing) {
                    unmappedMap.set(rawUserId, {
                        biometricUserId: rawUserId,
                        deviceId: log.device_id || null,
                        punchTime: log.punch_time.toISOString(),
                        count: 1,
                    });
                } else {
                    existing.count += 1;
                }
            }

            const linkedCount = linkedIds.size;
            return {
                users,
                stats: {
                    totalUsers: users.length,
                    linkedCount,
                    unlinkedCount: users.length - linkedCount,
                    nextRecommendedId: String(maxNumericId + 1),
                },
                unmappedPunches: Array.from(unmappedMap.values()).slice(0, 50),
            };
        });

        return NextResponse.json({
            success: true,
            ...result,
        });
    } catch (error: any) {
        console.error('[BiometricUsersMapping GET] Error:', error);
        return NextResponse.json({ error: error.message || 'Failed to load biometric user mappings' }, { status: 500 });
    }
}

/**
 * POST /api/biometric/users/mapping
 * Links or unlinks a single employee/moderator Machine ID inside the current tenant schema.
 */
export async function POST(req: NextRequest) {
    try {
        const auth = await requireBiometricStaffContext(req);
        if (!auth.ok) {
            return NextResponse.json({ error: auth.error }, { status: auth.status });
        }

        const body = await req.json();
        const profileId = typeof body.profileId === 'string' ? body.profileId.trim() : '';
        const biometricDeviceId = typeof body.biometricDeviceId === 'string' && body.biometricDeviceId.trim()
            ? body.biometricDeviceId.trim()
            : null;

        if (!profileId) {
            return NextResponse.json({ error: 'profileId is required.' }, { status: 400 });
        }

        const outcome = await tenantStorage.run(auth.context, async () => {
            const targetProfile = await db.query.profiles.findFirst({
                where: eq(profiles.id, profileId),
                columns: { id: true },
            });
            if (!targetProfile) {
                return { status: 404 as const, error: 'Staff profile not found in this workspace.' };
            }

            if (biometricDeviceId) {
                const duplicate = await db.query.employeeSettings.findFirst({
                    where: and(
                        eq(employeeSettings.biometric_device_user_id, biometricDeviceId),
                        ne(employeeSettings.profile_id, profileId)
                    ),
                    columns: { profile_id: true },
                });
                if (duplicate) {
                    return {
                        status: 409 as const,
                        error: `Machine ID #${biometricDeviceId} is already assigned to another staff member in this workspace.`,
                    };
                }
            }

            await db.insert(employeeSettings)
                .values({
                    profile_id: profileId,
                    biometric_device_user_id: biometricDeviceId,
                    updated_at: new Date(),
                })
                .onConflictDoUpdate({
                    target: employeeSettings.profile_id,
                    set: {
                        biometric_device_user_id: biometricDeviceId,
                        updated_at: new Date(),
                    },
                });

            return { status: 200 as const };
        });

        if (outcome.status !== 200) {
            return NextResponse.json({ error: outcome.error }, { status: outcome.status });
        }

        return NextResponse.json({
            success: true,
            message: biometricDeviceId ? `Machine ID #${biometricDeviceId} assigned.` : 'Machine ID cleared.',
        });
    } catch (error: any) {
        console.error('[BiometricUsersMapping POST] Error:', error);
        return NextResponse.json({ error: error.message || 'Failed to update machine mapping' }, { status: 500 });
    }
}

/**
 * PUT /api/biometric/users/mapping
 * Auto-assigns sequential numeric biometric IDs to all unlinked employees/moderators in the current tenant.
 */
export async function PUT(req: NextRequest) {
    try {
        const auth = await requireBiometricStaffContext(req);
        if (!auth.ok) {
            return NextResponse.json({ error: auth.error }, { status: auth.status });
        }

        const assignedCount = await tenantStorage.run(auth.context, async () => {
            const staffProfiles = await db.query.profiles.findMany({
                where: and(
                    inArray(profiles.role, ['employee', 'moderator']),
                    or(isNull(profiles.status), ne(profiles.status, 'deleted'))
                ),
                with: {
                    settings: { columns: { profile_id: true, biometric_device_user_id: true } },
                },
                orderBy: [asc(profiles.full_name)],
            });

            const usedIds = new Set<string>();
            let maxNumericId = 0;

            for (const p of staffProfiles as any[]) {
                const existingId = p.settings?.biometric_device_user_id?.trim();
                if (existingId) {
                    usedIds.add(existingId);
                    const n = Number(existingId);
                    if (Number.isInteger(n) && n > maxNumericId) {
                        maxNumericId = n;
                    }
                }
            }

            let nextId = maxNumericId + 1;
            let count = 0;

            for (const p of staffProfiles as any[]) {
                const existingId = p.settings?.biometric_device_user_id?.trim();
                if (existingId) continue;

                while (usedIds.has(String(nextId))) {
                    nextId += 1;
                }
                const assigned = String(nextId);
                usedIds.add(assigned);
                nextId += 1;

                await db.insert(employeeSettings)
                    .values({
                        profile_id: p.id,
                        biometric_device_user_id: assigned,
                        updated_at: new Date(),
                    })
                    .onConflictDoUpdate({
                        target: employeeSettings.profile_id,
                        set: {
                            biometric_device_user_id: assigned,
                            updated_at: new Date(),
                        },
                    });
                count += 1;
            }

            return count;
        });

        return NextResponse.json({
            success: true,
            assignedCount,
            message: assignedCount > 0
                ? `Auto-assigned sequential Machine IDs to ${assignedCount} staff member(s).`
                : 'All active staff members already have Machine IDs assigned.',
        });
    } catch (error: any) {
        console.error('[BiometricUsersMapping PUT] Error:', error);
        return NextResponse.json({ error: error.message || 'Auto-assign failed' }, { status: 500 });
    }
}
