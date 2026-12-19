import { db } from '@/lib/db'
import { attendance, attendanceSessions, officeShifts, biometricRawLogs, activities, officeSettings, officeClosures, officeLocations, notifications, leaves, profiles, biometricConsumedProofs } from '@/lib/db/schema'
import { eq, and, gte, lte, desc, sql, inArray, isNotNull } from 'drizzle-orm'
import { throwAppError } from '@/lib/errors/app-errors'
import { SmartCache } from '@/lib/cache/smart-cache'
import { getLocalDateIST, getLocalTimeIST12Hour } from '@/lib/utils/date-utils'
import { differenceInMinutes } from 'date-fns'

import { tenantStorage } from '@/lib/tenant/store'
import { consumeAttendanceProof } from '@/lib/biometric-attendance-proof'
import { LeaveBalanceService } from '@/lib/services/leave-balance.service'

// ─ One-time flag per tenant schema — skips repeated CREATE TABLE IF NOT EXISTS round-trips
const _attendanceSchemaEnsured = new Set<string>()

// Helper: Safe weekday (0-6) without UTC midnight timezone drift
function getWeekdayFromYYYYMMDD(dateStr: string): number {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr)
    if (!match) {
        return new Date(dateStr).getDay()
    }
    const [, y, m, d] = match
    return new Date(Number(y), Number(m) - 1, Number(d)).getDay()
}

export class AttendanceService {
    /**
     * Get attendance records with optional filters
     */
    static async getAttendance({
        profileId,
        role,
        startDate,
        endDate,
        mode = 'all'
    }: {
        profileId?: string
        role: string
        startDate?: string
        endDate?: string
        mode?: 'default' | 'all'
    }) {
        // Resolve date range
        let finalStartDate = startDate || getLocalDateIST()
        let finalEndDate = endDate || getLocalDateIST()

        if (mode === 'default' && !startDate && !endDate) {
            finalStartDate = getLocalDateIST()
            finalEndDate = getLocalDateIST()
        }

        // Parse date objects safely to construct the dates list
        const startParts = finalStartDate.split('-').map(Number)
        const endParts = finalEndDate.split('-').map(Number)
        const start = new Date(startParts[0], startParts[1] - 1, startParts[2])
        const end = new Date(endParts[0], endParts[1] - 1, endParts[2])

        // Cap date range to prevent infinite loops (max 31 days)
        const diffTime = Math.abs(end.getTime() - start.getTime())
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24))
        if (diffDays > 31) {
            start.setFullYear(end.getFullYear(), end.getMonth(), end.getDate() - 31)
        }

        const dates: string[] = []
        const curr = new Date(start)
        while (curr <= end) {
            const y = curr.getFullYear()
            const m = String(curr.getMonth() + 1).padStart(2, '0')
            const d = String(curr.getDate()).padStart(2, '0')
            dates.push(`${y}-${m}-${d}`)
            curr.setDate(curr.getDate() + 1)
        }

        if (dates.length === 0) return []

        // Resolve profiles
        const isEmployee = role === 'employee'
        const filterProfileId = isEmployee ? profileId : profileId
        
        if (isEmployee && !filterProfileId) {
            throwAppError('UNAUTHORIZED', 'Profile ID is required for employee role')
        }

        const [targetProfiles, settings, allClosures, allLocations] = await Promise.all([
            db.query.profiles.findMany({
                where: filterProfileId ? eq(profiles.id, filterProfileId) : eq(profiles.status, 'active'),
                columns: {
                    id: true,
                    email: true,
                    full_name: true,
                    role: true,
                    avatar_url: true,
                    sex: true,
                    joining_date: true
                },
                with: {
                    department: {
                        columns: {
                            name: true
                        }
                    },
                    designation: {
                        columns: {
                            name: true
                        },
                        with: {
                            department: {
                                columns: {
                                    name: true
                                }
                            }
                        }
                    }
                }
            }),
            SmartCache.getOfficeSettingsCached(),
            SmartCache.getOfficeClosuresCached(),
            SmartCache.getOfficeLocationsCached()
        ])

        if (targetProfiles.length === 0) return []
        const employeeIds = targetProfiles.map(p => p.id)

        const defaultOffDays = settings?.off_days || [0]
        const closures = allClosures.filter(c => c.date >= dates[0] && c.date <= dates[dates.length - 1])
        const locationsMap = new Map<string, any>(allLocations.map((l: any) => [l.id, l]))

        // Fetch leaves, actual attendance records & all sessions concurrently
        const [leavesList, actualRecords, allSessions] = await Promise.all([
            db.query.leaves.findMany({
                where: and(
                    inArray(leaves.profile_id, employeeIds),
                    inArray(leaves.status, ['approved', 'pending']),
                    lte(leaves.start_date, dates[dates.length - 1]),
                    gte(leaves.end_date, dates[0])
                )
            }),
            db.query.attendance.findMany({
                where: and(
                    inArray(attendance.profile_id, employeeIds),
                    gte(attendance.date, dates[0]),
                    lte(attendance.date, dates[dates.length - 1])
                )
            }),
            db.query.attendanceSessions.findMany({
                where: and(
                    inArray(attendanceSessions.profile_id, employeeIds),
                    gte(attendanceSessions.date, dates[0]),
                    lte(attendanceSessions.date, dates[dates.length - 1])
                )
            })
        ])

        // Build a profile lookup map from targetProfiles to stitch profiles in memory (avoiding redundant DB joins)
        const profilesMap = new Map<string, any>(targetProfiles.map((p: any) => [p.id, p]))

        // Infer primary office location for each employee from punch records (or fallback to single active branch)
        const profileLocationMap = new Map<string, any>()
        for (const r of actualRecords) {
            if (r.location_id && !profileLocationMap.has(r.profile_id)) {
                const loc = locationsMap.get(r.location_id)
                if (loc) profileLocationMap.set(r.profile_id, loc)
            }
        }
        if (allLocations.length === 1) {
            for (const p of targetProfiles) {
                if (!profileLocationMap.has(p.id)) {
                    profileLocationMap.set(p.id, allLocations[0])
                }
            }
        }

        const actualMap = new Map<string, any>()
        for (const r of actualRecords) {
            const profile = profilesMap.get(r.profile_id)
            const recordSessions = (allSessions || [])
                .filter(s => s.attendance_id === r.id || (s.profile_id === r.profile_id && s.date === r.date))
                .sort((a, b) => (a.session_number || 1) - (b.session_number || 1))
            actualMap.set(`${r.profile_id}_${r.date}`, {
                ...r,
                location: r.location_id ? (locationsMap.get(r.location_id) || null) : (profileLocationMap.get(r.profile_id) || null),
                sessions: recordSessions,
                profile: profile ? {
                    id: profile.id,
                    email: profile.email,
                    full_name: profile.full_name,
                    role: profile.role,
                    avatar_url: profile.avatar_url,
                    sex: profile.sex,
                    designation: profile.designation,
                    department: profile.department || profile.designation?.department || null
                } : null
            })
        }

        const results: any[] = []

        for (const dateStr of dates) {
            for (const profile of targetProfiles) {
                const key = `${profile.id}_${dateStr}`
                const actual = actualMap.get(key)
                if (actual) {
                    results.push({
                        ...actual,
                        sessions: actual.sessions || [],
                        working_hours: actual.working_hours ? Number(actual.working_hours) : null
                    })
                } else {
                    const joinDate = (profile as any).joining_date ? String((profile as any).joining_date).slice(0, 10) : null
                    if (joinDate && dateStr < joinDate) {
                        continue
                    }

                    const matchedLeave = leavesList.find(l => 
                        l.profile_id === profile.id && 
                        dateStr >= l.start_date && 
                        dateStr <= l.end_date
                    )
                    const dayOfWeek = getWeekdayFromYYYYMMDD(dateStr)
                    const empLocation = profileLocationMap.get(profile.id) || (allLocations.length === 1 ? allLocations[0] : null)
                    const offDays = (empLocation?.off_days && empLocation.off_days.length > 0)
                        ? empLocation.off_days
                        : defaultOffDays
                    const isWeeklyOff = offDays.includes(dayOfWeek)
                    const holidayClosure = closures.find(c =>
                        c.date === dateStr &&
                        (!c.location_id || (empLocation && c.location_id === empLocation.id))
                    )
                    const holidayReason = holidayClosure ? holidayClosure.reason : null

                    let status: string = 'absent'
                    let isHalfDay = false
                    let remarks = 'System Generated (Absent)'

                    if (matchedLeave) {
                        if (matchedLeave.status === 'approved') {
                            status = 'verified'
                            remarks = `Leave: ${matchedLeave.leave_type || 'Casual'} (approved)`
                        } else {
                            status = 'leave'
                            remarks = `Leave: ${matchedLeave.leave_type || 'Casual'} (pending)`
                        }
                        isHalfDay = matchedLeave.is_half_day || false
                    } else if (holidayReason) {
                        status = 'verified'
                        remarks = `Holiday: ${holidayReason}`
                    } else if (isWeeklyOff) {
                        status = 'verified'
                        remarks = 'Weekly Off'
                    }

                    results.push({
                        id: `virtual_${profile.id}_${dateStr}`,
                        profile_id: profile.id,
                        date: dateStr,
                        check_in: null,
                        check_out: null,
                        working_hours: null,
                        status: status,
                        remarks: remarks,
                        verified_by: null,
                        is_extra_day: false,
                        is_half_day: isHalfDay,
                        source: 'bulk',
                        device_id: null,
                        location_id: empLocation?.id || null,
                        location: empLocation || null,
                        selfie_url: null,
                        checkin_latitude: null,
                        checkin_longitude: null,
                        checkin_location_name: null,
                        face_match_score: null,
                        created_at: new Date(`${dateStr}T00:00:00.000Z`),
                        updated_at: new Date(`${dateStr}T00:00:00.000Z`),
                        profile: {
                            id: profile.id,
                            email: profile.email,
                            full_name: profile.full_name,
                            role: profile.role,
                            avatar_url: profile.avatar_url,
                            sex: profile.sex,
                            designation: profile.designation,
                            department: profile.department || profile.designation?.department || null
                        }
                    })
                }
            }
        }

        // Sort: date descending, then full name ascending
        return results.sort((a, b) => 
            b.date.localeCompare(a.date) || 
            (a.profile?.full_name || '').localeCompare(b.profile?.full_name || '')
        )
    }

    static async ensureAttendanceSchema() {
        const schemaKey = tenantStorage.getStore()?.tenantSchema || 'public'
        if (_attendanceSchemaEnsured.has(schemaKey)) return // Skip if already ensured this process lifetime
        if (process.env.ALLOW_RUNTIME_SCHEMA_FALLBACK !== 'true') {
            _attendanceSchemaEnsured.add(schemaKey)
            return
        }
        try {
            await db.execute(sql`
                DO $$ 
                BEGIN 
                    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'attendance_source') THEN
                        CREATE TYPE "attendance_source" AS ENUM ('mobile', 'biometric', 'manual', 'bulk', 'kiosk');
                    ELSE
                        ALTER TYPE "attendance_source" ADD VALUE IF NOT EXISTS 'kiosk';
                    END IF;
                END $$;

                ALTER TABLE IF EXISTS "attendance" 
                ADD COLUMN IF NOT EXISTS "first_check_in" timestamp with time zone,
                ADD COLUMN IF NOT EXISTS "last_check_out" timestamp with time zone,
                ADD COLUMN IF NOT EXISTS "total_sessions" integer DEFAULT 0,
                ADD COLUMN IF NOT EXISTS "current_session_status" text DEFAULT 'checked_out',
                ADD COLUMN IF NOT EXISTS "location_id" uuid;

                ALTER TABLE IF EXISTS "attendance_sessions"
                ADD COLUMN IF NOT EXISTS "remarks" text;

                CREATE TABLE IF NOT EXISTS "attendance_sessions" (
                    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                    "attendance_id" uuid REFERENCES "attendance"("id") ON DELETE CASCADE,
                    "profile_id" uuid NOT NULL REFERENCES "profiles"("id") ON DELETE CASCADE,
                    "date" date NOT NULL,
                    "session_number" integer NOT NULL DEFAULT 1,
                    "check_in" timestamp with time zone NOT NULL,
                    "check_out" timestamp with time zone,
                    "working_hours" numeric,
                    "source" text DEFAULT 'mobile',
                    "device_id" text,
                    "location_id" uuid,
                    "selfie_url" text,
                    "checkin_latitude" numeric(10, 7),
                    "checkin_longitude" numeric(10, 7),
                    "checkin_location_name" text,
                    "checkout_latitude" numeric(10, 7),
                    "checkout_longitude" numeric(10, 7),
                    "checkout_location_name" text,
                    "status" text NOT NULL DEFAULT 'active',
                    "created_at" timestamp with time zone DEFAULT now(),
                    "updated_at" timestamp with time zone DEFAULT now()
                );

                CREATE TABLE IF NOT EXISTS "biometric_raw_logs" (
                    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                    "profile_id" uuid REFERENCES "profiles"("id") ON DELETE SET NULL,
                    "biometric_user_id" text NOT NULL,
                    "device_id" text,
                    "location_id" uuid,
                    "punch_time" timestamp with time zone NOT NULL,
                    "punch_type" integer,
                    "raw_payload" jsonb,
                    "created_at" timestamp with time zone DEFAULT now()
                );

                 -- The active-session index is the final concurrency guard for
                 -- kiosk/mobile requests that arrive in different processes.
                 CREATE UNIQUE INDEX IF NOT EXISTS "attendance_sessions_one_active_per_profile_day"
                     ON "attendance_sessions" ("profile_id", "date")
                     WHERE "status" = 'active';
            `);
            _attendanceSchemaEnsured.add(schemaKey)
        } catch (e) {
            // Ignore schema check error if already up to date
        }
    }

    static async assertActiveSubscription() {
        const tenantStore = tenantStorage.getStore();
        if (!tenantStore || !tenantStore.tenantId) {
            throwAppError('FORBIDDEN', 'Tenant context is required for attendance operations.');
        }
        if (tenantStore.trusted) return;

        // 1. Check licenseExpiresAt from tenantStore if available
        if (tenantStore.licenseExpiresAt) {
            const expTime = new Date(tenantStore.licenseExpiresAt).getTime();
            if (Date.now() > expTime) {
                const expDateStr = new Date(tenantStore.licenseExpiresAt).toLocaleDateString('en-GB', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric'
                });
                throwAppError('FORBIDDEN', `Workspace subscription expired on ${expDateStr}. Attendance operations are disabled until renewed.`);
            }
        }

        // 2. Authoritative check from masterDb
        const { masterDb } = await import('@/lib/db/master-connection');
        const { tenants: tenantsTable } = await import('@/lib/db/master-schema');
        const { eq } = await import('drizzle-orm');

        const tenant = await masterDb.query.tenants.findFirst({
            where: eq(tenantsTable.id, tenantStore.tenantId),
            columns: { status: true, license_expires_at: true }
        });

        if (!tenant) {
            throwAppError('FORBIDDEN', 'Workspace subscription record not found.');
        }
        if (tenant.status === 'suspended' || tenant.status === 'cancelled') {
            throwAppError('FORBIDDEN', 'Workspace is currently suspended. Attendance operations are disabled.');
        }
        if (tenant.license_expires_at && Date.now() > new Date(tenant.license_expires_at).getTime()) {
            const expDateStr = new Date(tenant.license_expires_at).toLocaleDateString('en-GB', {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric'
            });
            throwAppError('FORBIDDEN', `Workspace subscription expired on ${expDateStr}. Attendance operations are disabled until renewed.`);
        }
    }

    /**
     * Clock in a user
     */
    static async clockIn({
        profileId,
        fullName,
        email,
        localDate,
        punchTime,
        trustedHardwareSync,
        remarks,
        isExtraDay,
        latitude,
        longitude,
        source = 'mobile',
        deviceId,
        locationId,
        selfieUrl,
        verificationProof
    }: {
        profileId: string
        fullName?: string
        email: string
        localDate?: string
        punchTime?: Date
        trustedHardwareSync?: boolean
        remarks?: string
        isExtraDay?: boolean
        latitude?: number
        longitude?: number
        source?: string
        deviceId?: string
        locationId?: string
        selfieUrl?: string
        verificationProof?: string
    }) {
        await AttendanceService.assertActiveSubscription()
        await AttendanceService.ensureAttendanceSchema()
        const today = localDate || getLocalDateIST()

        const isTrustedHardware = (trustedHardwareSync === true && source === 'biometric') || source === 'kiosk'
        const requiresBiometricProof = !isTrustedHardware

        let consumedProof: ReturnType<typeof consumeAttendanceProof> = null
        if (requiresBiometricProof) {
            const tenantId = tenantStorage.getStore()?.tenantId
            consumedProof = consumeAttendanceProof(verificationProof, {
                subject: profileId,
                tenantId: tenantId || '',
                action: 'clock_in',
                localDate: today,
            })
            if (!consumedProof) throwAppError('FORBIDDEN', 'A fresh biometric verification is required before clocking in.')
        }
        const dayOfWeek = getWeekdayFromYYYYMMDD(today)

        const settings = await SmartCache.getOfficeSettingsCached()
        const closures = await SmartCache.getOfficeClosuresCached()

        const isOffDay = settings?.off_days?.includes(dayOfWeek)
        const isHoliday = closures?.some(c => c.date === today)

        // For off days and holidays, they are automatically clocked in as pending extra days
        const autoExtraDay = isOffDay || isHoliday

        // Resolve location name & Validate Geofence
        let locationName: string | null = null

        // Get active office locations (for potential validation)
        const activeLocations = await SmartCache.getOfficeLocationsCached()

        if (source === 'mobile') {
            // Strict Geofencing: If no office location is setup, employee cannot mark attendance
            if (activeLocations.length === 0) {
                throwAppError('FORBIDDEN', 'No office locations configured. Office check-in is not allowed until an office location is set up by your administrator.')
            }

            // Strict Geofencing: Location access is mandatory for mobile punches
            if (latitude === undefined || latitude === null || longitude === undefined || longitude === null) {
                throwAppError('FORBIDDEN', 'Location access is required to clock in.')
            }

            const { getDistanceFromLatLonInMeters } = await import('@/lib/utils/geo-utils')
            for (const office of activeLocations) {
                const dist = getDistanceFromLatLonInMeters(
                    latitude,
                    longitude,
                    Number(office.latitude),
                    Number(office.longitude)
                )

                if (dist <= (office.radius_meters || 200)) {
                    locationName = office.name
                    break
                }
            }

            if (!locationName) {
                throwAppError('FORBIDDEN', 'You are outside the allowed office location range.')
            }
        } else if (latitude && longitude) {
            try {
                // Dynamically import geo-utils
                const { getDistanceFromLatLonInMeters } = await import('@/lib/utils/geo-utils')

                // Check distance against each
                for (const office of activeLocations) {
                    const dist = getDistanceFromLatLonInMeters(
                        latitude,
                        longitude,
                        Number(office.latitude),
                        Number(office.longitude)
                    )

                    if (dist <= (office.radius_meters || 200)) {
                        locationName = office.name
                        break
                    }
                }

                if (!locationName) {
                    locationName = activeLocations.length > 0 ? 'Remote' : 'Office'
                }
            } catch (err: any) {
                if (err?.code === 'FORBIDDEN') throw err
                console.error('Error resolving location:', err)
                locationName = 'Unknown'
            }
        }

        const now = punchTime ?? new Date()

        let resolvedShiftId: string | null = null
        let effectiveShift: {
            shift?: { id?: string; name?: string; duration_hours?: number } | null
            dutyHours?: number
            isExtraShift?: boolean
        } = { shift: null, dutyHours: 8.0, isExtraShift: false }

        try {
            const { ShiftService } = await import('@/lib/services/shifts.service')
            const resolved = await ShiftService.getEffectiveShiftForDate(profileId, today)
            if (resolved) {
                effectiveShift = resolved
                resolvedShiftId = (resolved.shift?.id && resolved.shift.id.length === 36) ? resolved.shift.id : null
            }
        } catch {
            // Ignore shift resolution failure in restricted or mock environments
        }

        // Keep the active-session check and both writes in one transaction.
        // The unique partial index above protects this invariant across
        // concurrent requests and across multiple application instances.
        const parentRecord = await db.transaction(async (tx) => {
            const activeSession = await tx.query.attendanceSessions.findFirst({
                where: and(
                    eq(attendanceSessions.profile_id, profileId),
                    eq(attendanceSessions.status, 'active')
                ),
                orderBy: [desc(attendanceSessions.created_at)]
            })

            if (activeSession) {
                if (activeSession.date !== today) {
                    const sessionAgeHours = (now.getTime() - new Date(activeSession.check_in).getTime()) / (1000 * 60 * 60)
                    if (sessionAgeHours <= 18) {
                        // Ongoing overnight shift in progress across midnight! User must clock out first.
                        throwAppError('ALREADY_CLOCKED_IN', 'An active attendance session from your overnight shift is currently in progress. Please clock out first.')
                    } else {
                        // Truly stale session from earlier date (> 18h) -> auto-close so current day can start
                        await tx.update(attendanceSessions)
                            .set({ status: 'completed', check_out: activeSession.check_in })
                            .where(eq(attendanceSessions.id, activeSession.id))
                    }
                } else {
                    throwAppError('ALREADY_CLOCKED_IN', 'An active attendance session is currently in progress. Please clock out first.')
                }
            }

            let record = await tx.query.attendance.findFirst({
                where: and(
                    eq(attendance.profile_id, profileId),
                    eq(attendance.date, today)
                )
            })
            const currentTotalSessions = (record?.total_sessions || 0) + 1
            const validSource = (source === 'kiosk' ? 'biometric' : (source || 'mobile')) as any

            if (!record) {
                const [newParent] = await tx.insert(attendance).values({
                    profile_id: profileId,
                    date: today,
                    check_in: now,
                    first_check_in: now,
                    total_sessions: 1,
                    current_session_status: 'checked_in',
                    status: 'pending',
                    source: validSource,
                    device_id: deviceId || null,
                    location_id: locationId || null,
                    shift_id: resolvedShiftId,
                    shift_name: effectiveShift.shift?.name || null,
                    duty_hours: String(effectiveShift.dutyHours || 8.0),
                    is_extra_shift: effectiveShift.isExtraShift || false,
                    selfie_url: selfieUrl || null,
                    is_extra_day: isExtraDay || autoExtraDay,
                    remarks: remarks || null,
                    checkin_latitude: latitude ? String(latitude) : null,
                    checkin_longitude: longitude ? String(longitude) : null,
                    checkin_location_name: locationName
                }).returning()
                record = newParent
            } else {
                const [updatedParent] = await tx.update(attendance).set({
                    total_sessions: currentTotalSessions,
                    current_session_status: 'checked_in',
                    first_check_in: record.first_check_in || record.check_in || now,
                    shift_id: record.shift_id || resolvedShiftId,
                    shift_name: record.shift_name || effectiveShift.shift?.name || null,
                    duty_hours: record.duty_hours || String(effectiveShift.dutyHours || 8.0),
                    remarks: remarks || record.remarks || null,
                    updated_at: now
                }).where(eq(attendance.id, record.id)).returning()
                record = updatedParent
            }

            await tx.insert(attendanceSessions).values({
                attendance_id: record.id,
                profile_id: profileId,
                date: today,
                session_number: currentTotalSessions,
                check_in: now,
                status: 'active',
                source: validSource,
                device_id: deviceId || null,
                location_id: locationId || null,
                shift_id: resolvedShiftId,
                is_extra_shift: effectiveShift.isExtraShift || false,
                selfie_url: selfieUrl || null,
                remarks: remarks || null,
                checkin_latitude: latitude ? String(latitude) : null,
                checkin_longitude: longitude ? String(longitude) : null,
                checkin_location_name: locationName
            })

            // NEW-01: Claim biometric proof atomically in database to prevent multi-instance replays
            if (requiresBiometricProof && consumedProof?.jti) {
                try {
                    await tx.insert(biometricConsumedProofs).values({
                        jti: consumedProof.jti,
                        profile_id: profileId,
                        action: 'clock_in',
                        expires_at: new Date(Date.now() + 2 * 60 * 1000),
                    })
                } catch (err: any) {
                    if (err?.code === '23505' || err?.cause?.code === '23505') {
                        throwAppError('FORBIDDEN', 'This biometric attendance proof has already been used.')
                    }
                    throw err
                }
            }

            await tx.insert(activities).values({
                user_id: profileId,
                activity_type: 'data_create',
                module: 'attendance',
                description: `Clocked in (Session #${currentTotalSessions}) at ${getLocalTimeIST12Hour()}${isExtraDay ? ' (Extra Work)' : ''}${locationName ? ` from ${locationName}` : ''}`,
                metadata: {
                    attendance_id: record.id,
                    session_number: currentTotalSessions,
                    location_name: locationName,
                    latitude: latitude ? String(latitude) : null,
                    longitude: longitude ? String(longitude) : null,
                    is_extra_day: isExtraDay,
                    timestamp: now.toISOString(),
                }
            })
            return record
        })

        return parentRecord
    }

    /**
     * Clock out a user
     */
    static async clockOut({
        profileId,
        fullName,
        email,
        localDate,
        punchTime,
        trustedHardwareSync,
        remarks,
        latitude,
        longitude,
        source = 'mobile',
        verificationProof
    }: {
        profileId: string
        fullName?: string
        email: string
        localDate?: string
        punchTime?: Date
        trustedHardwareSync?: boolean
        remarks?: string
        latitude?: number
        longitude?: number
        source?: string
        verificationProof?: string
    }) {
        await AttendanceService.assertActiveSubscription()
        await AttendanceService.ensureAttendanceSchema()
        const today = localDate || getLocalDateIST()

        const isTrustedHardware = (trustedHardwareSync === true && source === 'biometric') || source === 'kiosk'
        const requiresBiometricProof = !isTrustedHardware

        let consumedProof: ReturnType<typeof consumeAttendanceProof> = null
        if (requiresBiometricProof) {
            const tenantId = tenantStorage.getStore()?.tenantId
            consumedProof = consumeAttendanceProof(verificationProof, {
                subject: profileId,
                tenantId: tenantId || '',
                action: 'clock_out',
                localDate: today,
            })
            if (!consumedProof) throwAppError('FORBIDDEN', 'A fresh biometric verification is required before clocking out.')
        }

        // Resolve location name & Validate Geofence for clock-out
        let locationName: string | null = null
        const activeLocations = await SmartCache.getOfficeLocationsCached()

        if (source === 'mobile') {
            // Strict Geofencing: If no office location is setup, employee cannot mark attendance
            if (activeLocations.length === 0) {
                throwAppError('FORBIDDEN', 'No office locations configured. Office check-out is not allowed until an office location is set up by your administrator.')
            }

            // Strict Geofencing: Location access is mandatory for mobile punches
            if (latitude === undefined || latitude === null || longitude === undefined || longitude === null) {
                throwAppError('FORBIDDEN', 'Location access is required to clock out.')
            }

            const { getDistanceFromLatLonInMeters } = await import('@/lib/utils/geo-utils')
            for (const office of activeLocations) {
                const dist = getDistanceFromLatLonInMeters(
                    latitude,
                    longitude,
                    Number(office.latitude),
                    Number(office.longitude)
                )
                if (dist <= (office.radius_meters || 200)) {
                    locationName = office.name
                    break
                }
            }

            if (!locationName) {
                throwAppError('FORBIDDEN', 'You are outside the allowed office location range.')
            }
        } else if (latitude && longitude) {
            try {
                const { getDistanceFromLatLonInMeters } = await import('@/lib/utils/geo-utils')
                for (const office of activeLocations) {
                    const dist = getDistanceFromLatLonInMeters(
                        latitude,
                        longitude,
                        Number(office.latitude),
                        Number(office.longitude)
                    )
                    if (dist <= (office.radius_meters || 200)) {
                        locationName = office.name
                        break
                    }
                }
            } catch (err: any) {
                if (err?.code === 'FORBIDDEN') throw err
                console.error('[ATTENDANCE] Error calculating distance to office locations for clock-out:', err)
            }
        }

        const now = punchTime ?? new Date()

        return await db.transaction(async (tx) => {
            // Find active session without restricting to today, handling cross-midnight/overnight shifts
            const activeSession = await tx.query.attendanceSessions.findFirst({
                where: and(
                    eq(attendanceSessions.profile_id, profileId),
                    eq(attendanceSessions.status, 'active')
                ),
                orderBy: [desc(attendanceSessions.created_at)]
            })

            let record: any = null
            if (activeSession?.attendance_id) {
                record = await tx.query.attendance.findFirst({
                    where: eq(attendance.id, activeSession.attendance_id)
                })
            }
            if (!record) {
                record = await tx.query.attendance.findFirst({
                    where: and(eq(attendance.profile_id, profileId), eq(attendance.date, today))
                })
            }

            if (!record && !activeSession) {
                throwAppError('NO_CLOCK_IN_FOUND', 'No clock-in record found to clock out.')
            }

            // Idempotent return: If there is no active session and the user is already checked out,
            // return the existing attendance record without re-clocking out or altering checkout timestamps.
            if (!activeSession && record && (record.current_session_status === 'checked_out' || (record.check_out && !record.current_session_status))) {
                return record
            }

            // NEW-01: Claim biometric proof atomically in database to prevent multi-instance replays
            if (requiresBiometricProof && consumedProof?.jti) {
                try {
                    await tx.insert(biometricConsumedProofs).values({
                        jti: consumedProof.jti,
                        profile_id: profileId,
                        action: 'clock_out',
                        expires_at: new Date(Date.now() + 2 * 60 * 1000),
                    })
                } catch (err: any) {
                    if (err?.code === '23505' || err?.cause?.code === '23505') {
                        throwAppError('FORBIDDEN', 'This biometric attendance proof has already been used.')
                    }
                    throw err
                }
            }

            const attendanceId = activeSession?.attendance_id || record?.id
            if (!attendanceId) throwAppError('DATABASE_ERROR', 'Attendance session is missing its parent record.')

            let updatedSession = null
            if (activeSession) {
                const diffMins = Math.max(0, differenceInMinutes(now, new Date(activeSession.check_in)))
                const [sessionResult] = await tx.update(attendanceSessions).set({
                    check_out: now,
                    working_hours: (diffMins / 60).toFixed(2),
                    checkout_latitude: latitude ? String(latitude) : null,
                    checkout_longitude: longitude ? String(longitude) : null,
                    checkout_location_name: locationName,
                    remarks: remarks || activeSession.remarks || null,
                    status: 'completed',
                    updated_at: now
                }).where(and(
                    eq(attendanceSessions.id, activeSession.id),
                    eq(attendanceSessions.status, 'active')
                )).returning()
                updatedSession = sessionResult
            }

            // If an active session was found initially but could not be transitioned to completed
            // (e.g. concurrent clock-out already finished it), return the updated record idempotently.
            if (activeSession && !updatedSession) {
                const refreshedRecord = await tx.query.attendance.findFirst({
                    where: and(eq(attendance.profile_id, profileId), eq(attendance.date, today))
                })
                if (refreshedRecord) return refreshedRecord
            }

            const completedSessions = await tx.query.attendanceSessions.findMany({
                where: and(
                    eq(attendanceSessions.attendance_id, attendanceId),
                    eq(attendanceSessions.status, 'completed')
                )
            })
            const totalMins = completedSessions.reduce((acc, session) =>
                acc + (session.working_hours ? Math.round(Number(session.working_hours) * 60) : 0), 0)
            const totalWorkHours = totalMins / 60
            const dutyHours = Number(record?.duty_hours) || 8.0

            let shiftInfo: any = null
            try {
                if (record?.shift_id) {
                    shiftInfo = await tx.query.officeShifts.findFirst({
                        where: eq(officeShifts.id, record.shift_id)
                    })
                } else if (record?.location_id) {
                    const loc = await tx.query.officeLocations.findFirst({
                        where: eq(officeLocations.id, record.location_id)
                    })
                    if (loc) {
                        shiftInfo = {
                            start_time: loc.check_in_time,
                            end_time: loc.check_out_time,
                            buffer_minutes: loc.buffer_minutes,
                            is_overnight: loc.check_out_time < loc.check_in_time,
                        }
                    }
                }
            } catch {
                // Ignore shift lookup failure
            }

            const { calculateShiftAttendanceMetrics } = await import('@/lib/services/shifts.service')
            const metrics = calculateShiftAttendanceMetrics({
                checkIn: record?.first_check_in || record?.check_in,
                checkOut: now,
                totalWorkHours,
                dutyHours,
                shift: shiftInfo
            })

            let isHalfDay = record?.is_half_day || metrics.isHalfDay
            let finalRemarks = remarks || record?.remarks || null
            if (metrics.remarksNote && (!finalRemarks || !finalRemarks.includes('Half Day'))) {
                finalRemarks = finalRemarks ? `${finalRemarks} • ${metrics.remarksNote}` : metrics.remarksNote
            }
            const extraHours = metrics.extraHours

            const [data] = await tx.update(attendance).set({
                check_out: now,
                last_check_out: now,
                working_hours: totalWorkHours.toFixed(2),
                extra_hours: String(extraHours),
                is_half_day: isHalfDay,
                remarks: finalRemarks,
                current_session_status: 'checked_out',
                updated_at: now
            }).where(eq(attendance.id, attendanceId)).returning()
            if (!data) throwAppError('DATABASE_ERROR', 'Failed to update clock-out record')

            await tx.insert(activities).values({
                user_id: profileId,
                activity_type: 'data_edit',
                module: 'attendance',
                description: `Clocked out at ${getLocalTimeIST12Hour()}${locationName ? ` from ${locationName}` : ''}`,
                metadata: {
                    attendance_id: attendanceId,
                    working_hours: (totalMins / 60).toFixed(2),
                    location_name: locationName,
                    latitude: latitude ? String(latitude) : null,
                    longitude: longitude ? String(longitude) : null,
                    timestamp: now.toISOString(),
                }
            })
            return data
        })
    }


    /**
     * Verify attendance record
     */
    static async verifyAttendance({
        id,
        status,
        remarks,
        isHalfDay,
        isExtraDay,
        isExtraShift,
        extraShiftType,
        verifiedBy,
        verifierName
    }: {
        id: string
        status: 'verified' | 'rejected'
        remarks?: string
        isHalfDay?: boolean
        isExtraDay?: boolean
        isExtraShift?: boolean
        extraShiftType?: 'full' | 'half' | null
        verifiedBy: string
        verifierName: string
    }) {
        let recordId = id
        if (id.startsWith('virtual_')) {
            const parts = id.split('_')
            const profileId = parts[1]
            const recordDate = parts[2]

            const existing = await db.query.attendance.findFirst({
                where: and(
                    eq(attendance.profile_id, profileId),
                    eq(attendance.date, recordDate)
                )
            })

            if (existing) {
                recordId = existing.id
            } else {
                const schedCtx = await this.resolveEmployeeDayScheduleContext(profileId, recordDate)
                const resolvedVirtualExtraDay = isExtraDay ?? schedCtx.isExtraDay

                const [inserted] = await db.insert(attendance).values({
                    profile_id: profileId,
                    date: recordDate,
                    location_id: schedCtx.empLocation?.id || null,
                    check_in: null,
                    check_out: null,
                    status: 'pending',
                    remarks: remarks || 'System generated from virtual log verification',
                    source: 'bulk',
                    is_extra_day: resolvedVirtualExtraDay,
                    is_half_day: isHalfDay ?? false,
                    updated_at: new Date()
                }).returning()
                recordId = inserted.id
            }
        }

        const updatePayload: any = {
            status,
            remarks,
            is_half_day: isHalfDay ?? false,
            verified_by: verifiedBy,
            updated_at: new Date()
        }

        if (isExtraDay !== undefined) {
            updatePayload.is_extra_day = isExtraDay
        } else if (status === 'verified') {
            const currentRow = await db.query.attendance.findFirst({
                where: eq(attendance.id, recordId),
                columns: { profile_id: true, date: true, location_id: true, is_extra_day: true },
            })
            if (currentRow && !currentRow.is_extra_day) {
                const schedCtx = await this.resolveEmployeeDayScheduleContext(
                    currentRow.profile_id,
                    currentRow.date,
                    currentRow.location_id ?? null
                )
                if (schedCtx.isExtraDay) {
                    updatePayload.is_extra_day = true
                }
            }
        }

        if (isExtraShift !== undefined) {
            updatePayload.is_extra_shift = isExtraShift
            updatePayload.extra_shift_type = extraShiftType || (isExtraShift ? 'full' : null)
        } else if (extraShiftType !== undefined) {
            updatePayload.extra_shift_type = extraShiftType
            updatePayload.is_extra_shift = Boolean(extraShiftType)
        }

        const [data] = await db.update(attendance).set(updatePayload).where(eq(attendance.id, recordId)).returning()

        if (!data) throwAppError('DATABASE_ERROR', 'Failed to verify attendance')

        // Synchronize sessions:
        // When approving/verifying attendance, mark all non-rejected sessions as verified.
        // Rejected sessions remain rejected and are strictly excluded from total working hours.
        if (status === 'verified') {
            await db.update(attendanceSessions).set({
                status: 'verified',
                updated_at: new Date()
            }).where(and(
                eq(attendanceSessions.attendance_id, recordId),
                sql`${attendanceSessions.status} != 'rejected'`
            ))

            // Recalculate working_hours from non-rejected sessions
            const validSessions = await db.query.attendanceSessions.findMany({
                where: and(
                    eq(attendanceSessions.attendance_id, recordId),
                    sql`${attendanceSessions.status} != 'rejected'`
                )
            })

            if (validSessions.length > 0) {
                const totalMinutes = validSessions.reduce((acc, sess) => {
                    return acc + (sess.working_hours ? Math.round(Number(sess.working_hours) * 60) : 0)
                }, 0)
                const recalculatedHours = (totalMinutes / 60).toFixed(2)
                await db.update(attendance).set({
                    working_hours: recalculatedHours,
                    updated_at: new Date()
                }).where(eq(attendance.id, recordId))
                data.working_hours = recalculatedHours as any
            }
        } else if (status === 'rejected') {
            await db.update(attendanceSessions).set({
                status: 'rejected',
                updated_at: new Date()
            }).where(eq(attendanceSessions.attendance_id, recordId))

            await db.update(attendance).set({
                working_hours: '0.00',
                updated_at: new Date()
            }).where(eq(attendance.id, recordId))
            data.working_hours = '0.00' as any
        }

        // Sync leaf records status in leaves table
        const matchingLeaves = await db.query.leaves.findMany({
            where: and(
                eq(leaves.profile_id, data.profile_id),
                lte(leaves.start_date, data.date),
                gte(leaves.end_date, data.date)
            )
        })
        for (const l of matchingLeaves) {
            const hasPunches = Boolean(data.check_in || data.check_out)
            const isAbsent = data.status === 'absent' || (data.remarks && data.remarks.toLowerCase().includes('absent'))

            let newLeaveStatus: 'approved' | 'rejected' = 'rejected'
            let systemRemark = remarks || ''

            if (status === 'verified') {
                if (hasPunches) {
                    newLeaveStatus = 'rejected'
                    systemRemark = `Rejected automatically: Employee present at work on leave day (Attendance verified by ${verifierName})`
                } else if (isAbsent) {
                    newLeaveStatus = 'rejected'
                    systemRemark = `Rejected automatically: Attendance on ${data.date} marked as Absent (Attendance verified by ${verifierName})`
                } else {
                    newLeaveStatus = 'approved'
                    systemRemark = remarks || `Leave approved via attendance verification by ${verifierName}`
                }
            } else {
                newLeaveStatus = 'rejected'
                systemRemark = remarks || `Leave status updated to rejected via attendance verification by ${verifierName}`
            }

            await db.update(leaves).set({
                status: newLeaveStatus,
                remarks: systemRemark,
                approved_by: verifiedBy,
                updated_at: new Date()
            }).where(eq(leaves.id, l.id))
        }

        await db.insert(activities).values({
            user_id: data.profile_id,
            activity_type: 'data_edit',
            module: 'attendance',
            description: `Attendance record for ${data.date} was ${status} by ${verifierName}`,
        })

        return data
    }

    /**
     * Bulk verify attendance records
     */
    /**
     * Verify or reject an individual attendance session
     */
    static async verifyAttendanceSession({
        sessionId,
        attendanceId,
        status,
        remarks,
        verifiedBy,
        verifierName
    }: {
        sessionId: string
        attendanceId: string
        status: 'verified' | 'rejected'
        remarks?: string
        verifiedBy: string
        verifierName: string
    }) {
        const now = new Date()

        // 1. Update session status & remarks
        const [session] = await db.update(attendanceSessions).set({
            status,
            remarks: remarks || null,
            updated_at: now
        }).where(eq(attendanceSessions.id, sessionId)).returning()

        if (!session) throwAppError('NOT_FOUND', 'Attendance session not found')

        const effectiveAttendanceId = attendanceId || session.attendance_id
        if (!effectiveAttendanceId) throwAppError('NOT_FOUND', 'Parent attendance ID is missing')

        // 2. Fetch all sessions for this attendance record to recalculate total working hours
        const allSessions = await db.query.attendanceSessions.findMany({
            where: eq(attendanceSessions.attendance_id, effectiveAttendanceId),
            orderBy: [attendanceSessions.session_number]
        })

        // EXCLUDE rejected sessions from working_hours!
        const validSessions = allSessions.filter(s => s.status !== 'rejected')
        const totalMinutes = validSessions.reduce((acc, sess) => {
            return acc + (sess.working_hours ? Math.round(Number(sess.working_hours) * 60) : 0)
        }, 0)
        const recalculatedHours = (totalMinutes / 60).toFixed(2)

        // Resolve first_check_in and last_check_out from non-rejected sessions
        let firstCheckIn = null
        let lastCheckOut = null
        if (validSessions.length > 0) {
            const sortedByIn = [...validSessions].sort((a, b) => new Date(a.check_in).getTime() - new Date(b.check_in).getTime())
            firstCheckIn = sortedByIn[0].check_in

            const withOut = validSessions.filter(s => s.check_out)
            if (withOut.length > 0) {
                const sortedByOut = [...withOut].sort((a, b) => new Date(b.check_out!).getTime() - new Date(a.check_out!).getTime())
                lastCheckOut = sortedByOut[0].check_out
            }
        }

        const [updatedAttendance] = await db.update(attendance).set({
            working_hours: recalculatedHours,
            first_check_in: firstCheckIn || undefined,
            last_check_out: lastCheckOut || undefined,
            updated_at: now
        }).where(eq(attendance.id, effectiveAttendanceId)).returning()

        await db.insert(activities).values({
            user_id: session.profile_id,
            activity_type: 'data_edit',
            module: 'attendance',
            description: `Session #${session.session_number} was ${status} by ${verifierName}${remarks ? ` (${remarks})` : ''}`,
            metadata: {
                session_id: sessionId,
                attendance_id: effectiveAttendanceId,
                status,
                recalculated_hours: recalculatedHours
            }
        })

        return {
            session,
            attendance: updatedAttendance
        }
    }

    /**
     * Edit/update an individual attendance session (check-in, check-out, remarks, status)
     */
    static async updateAttendanceSession({
        sessionId,
        attendanceId,
        checkIn,
        checkOut,
        status,
        remarks,
        updatedBy,
        updaterName
    }: {
        sessionId: string
        attendanceId: string
        checkIn: string
        checkOut?: string | null
        status?: 'active' | 'completed' | 'verified' | 'rejected'
        remarks?: string
        updatedBy: string
        updaterName: string
    }) {
        const now = new Date()
        const checkInDate = new Date(checkIn)
        const checkOutDate = checkOut ? new Date(checkOut) : null

        let workingHours: string | null = null
        if (checkOutDate && checkInDate) {
            const diffMins = Math.max(0, differenceInMinutes(checkOutDate, checkInDate))
            workingHours = (diffMins / 60).toFixed(2)
        }

        const resolvedStatus = status || (checkOutDate ? 'completed' : 'active')

        const [session] = await db.update(attendanceSessions).set({
            check_in: checkInDate,
            check_out: checkOutDate,
            working_hours: workingHours,
            status: resolvedStatus,
            remarks: remarks || null,
            updated_at: now
        }).where(eq(attendanceSessions.id, sessionId)).returning()

        if (!session) throwAppError('NOT_FOUND', 'Attendance session not found')

        const effectiveAttendanceId = attendanceId || session.attendance_id
        if (!effectiveAttendanceId) throwAppError('NOT_FOUND', 'Parent attendance ID is missing')

        // Recalculate parent attendance record excluding rejected sessions
        const allSessions = await db.query.attendanceSessions.findMany({
            where: eq(attendanceSessions.attendance_id, effectiveAttendanceId),
            orderBy: [attendanceSessions.session_number]
        })

        const validSessions = allSessions.filter(s => s.status !== 'rejected')
        const totalMinutes = validSessions.reduce((acc, sess) => {
            return acc + (sess.working_hours ? Math.round(Number(sess.working_hours) * 60) : 0)
        }, 0)
        const recalculatedHours = (totalMinutes / 60).toFixed(2)

        let firstCheckIn = null
        let lastCheckOut = null
        if (validSessions.length > 0) {
            const sortedByIn = [...validSessions].sort((a, b) => new Date(a.check_in).getTime() - new Date(b.check_in).getTime())
            firstCheckIn = sortedByIn[0].check_in

            const withOut = validSessions.filter(s => s.check_out)
            if (withOut.length > 0) {
                const sortedByOut = [...withOut].sort((a, b) => new Date(b.check_out!).getTime() - new Date(a.check_out!).getTime())
                lastCheckOut = sortedByOut[0].check_out
            }
        }

        const [updatedAttendance] = await db.update(attendance).set({
            working_hours: recalculatedHours,
            first_check_in: firstCheckIn || undefined,
            last_check_out: lastCheckOut || undefined,
            updated_at: now
        }).where(eq(attendance.id, effectiveAttendanceId)).returning()

        await db.insert(activities).values({
            user_id: session.profile_id,
            activity_type: 'data_edit',
            module: 'attendance',
            description: `Session #${session.session_number} was updated by ${updaterName}${remarks ? ` (${remarks})` : ''}`,
            metadata: {
                session_id: sessionId,
                attendance_id: effectiveAttendanceId,
                check_in: checkIn,
                check_out: checkOut,
                working_hours: workingHours,
                recalculated_hours: recalculatedHours
            }
        })

        return {
            session,
            attendance: updatedAttendance
        }
    }

    /**
     * Batch update multiple attendance sessions atomically and recalculate daily working hours
     */
    static async batchUpdateAttendanceSessions({
        attendanceId,
        sessions,
        updatedBy,
        updaterName
    }: {
        attendanceId: string
        sessions: Array<{
            id: string
            check_in?: string
            check_out?: string | null
            status?: 'active' | 'completed' | 'verified' | 'rejected'
            remarks?: string | null
        }>
        updatedBy: string
        updaterName: string
    }) {
        const now = new Date()

        if (!attendanceId) throwAppError('NOT_FOUND', 'Attendance ID is required')

        // 1. Process each session update
        for (const sess of sessions) {
            const updateFields: any = {
                updated_at: now
            }

            if (sess.status) {
                updateFields.status = sess.status
            }
            if (sess.remarks !== undefined) {
                updateFields.remarks = sess.remarks || null
            }
            if (sess.check_in) {
                updateFields.check_in = new Date(sess.check_in)
            }
            if (sess.check_out !== undefined) {
                updateFields.check_out = sess.check_out ? new Date(sess.check_out) : null
            }

            // Recalculate working_hours with exact seconds precision (no truncation)
            if (updateFields.check_in && updateFields.check_out) {
                const diffMs = Math.max(0, updateFields.check_out.getTime() - updateFields.check_in.getTime())
                const diffHours = diffMs / (1000 * 60 * 60)
                updateFields.working_hours = diffHours.toFixed(2)
            } else if (updateFields.check_out === null) {
                updateFields.working_hours = null
            }

            await db.update(attendanceSessions)
                .set(updateFields)
                .where(and(
                    eq(attendanceSessions.id, sess.id),
                    eq(attendanceSessions.attendance_id, attendanceId)
                ))
        }

        // 2. Fetch all sessions for this attendance to recalculate daily aggregate totals
        const allSessions = await db.query.attendanceSessions.findMany({
            where: eq(attendanceSessions.attendance_id, attendanceId),
            orderBy: [attendanceSessions.session_number]
        })

        // Exclude rejected sessions from working_hours with exact seconds precision!
        const validSessions = allSessions.filter(s => s.status !== 'rejected')
        const totalSeconds = validSessions.reduce((acc, sess) => {
            if (sess.check_in && sess.check_out) {
                const diffMs = Math.max(0, new Date(sess.check_out).getTime() - new Date(sess.check_in).getTime())
                return acc + (diffMs / 1000)
            }
            return acc + (sess.working_hours ? Number(sess.working_hours) * 3600 : 0)
        }, 0)
        const recalculatedHours = (totalSeconds / 3600).toFixed(2)

        // Determine first_check_in and last_check_out from non-rejected sessions
        let firstCheckIn = null
        let lastCheckOut = null
        let hasOpenSession = false

        if (validSessions.length > 0) {
            const sortedByIn = [...validSessions].sort((a, b) => new Date(a.check_in).getTime() - new Date(b.check_in).getTime())
            firstCheckIn = sortedByIn[0].check_in

            const withOut = validSessions.filter(s => s.check_out)
            if (withOut.length > 0) {
                const sortedByOut = [...withOut].sort((a, b) => new Date(b.check_out!).getTime() - new Date(a.check_out!).getTime())
                lastCheckOut = sortedByOut[0].check_out
            }

            hasOpenSession = validSessions.some(s => !s.check_out)
        }

        // Determine if all valid sessions are verified
        const allValidVerified = validSessions.length > 0 && validSessions.every(s => s.status === 'verified')
        const allRejected = allSessions.length > 0 && allSessions.every(s => s.status === 'rejected')

        let parentStatus: 'verified' | 'rejected' | 'pending' = 'pending'
        if (allRejected) {
            parentStatus = 'rejected'
        } else if (allValidVerified) {
            parentStatus = 'verified'
        }

        const [updatedAttendance] = await db.update(attendance).set({
            working_hours: recalculatedHours,
            first_check_in: firstCheckIn || undefined,
            last_check_out: lastCheckOut || undefined,
            current_session_status: hasOpenSession ? 'checked_in' : 'checked_out',
            status: parentStatus,
            updated_at: now
        }).where(eq(attendance.id, attendanceId)).returning()

        if (updatedAttendance) {
            await db.insert(activities).values({
                user_id: updatedAttendance.profile_id,
                activity_type: 'data_edit',
                module: 'attendance',
                description: `Batch updated ${sessions.length} session(s) by ${updaterName}`,
                metadata: {
                    attendance_id: attendanceId,
                    sessions_count: sessions.length,
                    recalculated_hours: recalculatedHours,
                    parent_status: parentStatus
                }
            })
        }

        return {
            attendance: updatedAttendance,
            sessions: allSessions
        }
    }

    static async bulkVerifyAttendance({
        ids,
        status,
        remarks,
        verifiedBy,
        verifierName
    }: {
        ids: string[]
        status: 'verified' | 'rejected'
        remarks?: string
        verifiedBy: string
        verifierName: string
    }) {
        const resolvedIds: string[] = []
        const [settings, closures, allLocations] = await Promise.all([
            SmartCache.getOfficeSettingsCached(),
            SmartCache.getOfficeClosuresCached(),
            SmartCache.getOfficeLocationsCached()
        ])

        for (const id of ids) {
            if (id.startsWith('virtual_')) {
                const parts = id.split('_')
                const profileId = parts[1]
                const recordDate = parts[2]

                const existing = await db.query.attendance.findFirst({
                    where: and(
                        eq(attendance.profile_id, profileId),
                        eq(attendance.date, recordDate)
                    )
                })

                if (existing) {
                    resolvedIds.push(existing.id)
                } else {
                    const profileRecentRecord = await db.query.attendance.findFirst({
                        where: and(
                            eq(attendance.profile_id, profileId),
                            isNotNull(attendance.location_id)
                        ),
                        columns: { location_id: true }
                    })
                    const empLocation = profileRecentRecord?.location_id 
                        ? allLocations.find(l => l.id === profileRecentRecord.location_id)
                        : (allLocations.length === 1 ? allLocations[0] : null)

                    const offDays = (empLocation?.off_days && empLocation.off_days.length > 0)
                        ? empLocation.off_days
                        : (settings?.off_days || [0])

                    const dayOfWeek = getWeekdayFromYYYYMMDD(recordDate)
                    const isOffDay = offDays.includes(dayOfWeek)
                    const isHoliday = closures?.some(c => 
                        c.date === recordDate && 
                        (!c.location_id || (empLocation && c.location_id === empLocation.id))
                    )
                    const isExtraDay = (isOffDay || isHoliday) ? true : false

                    const [inserted] = await db.insert(attendance).values({
                        profile_id: profileId,
                        date: recordDate,
                        location_id: empLocation?.id || null,
                        check_in: null,
                        check_out: null,
                        status: 'pending',
                        remarks: remarks || 'System generated from virtual log bulk verification',
                        source: 'bulk',
                        is_extra_day: isExtraDay,
                        updated_at: new Date()
                    }).returning()
                    resolvedIds.push(inserted.id)
                }
            } else {
                resolvedIds.push(id)
            }
        }

        if (resolvedIds.length === 0) return []

        const updatedRecords = await db.update(attendance).set({
            status,
            remarks,
            verified_by: verifiedBy,
            updated_at: new Date()
        }).where(inArray(attendance.id, resolvedIds)).returning()

        if (!updatedRecords.length) throwAppError('NOT_FOUND', 'No records found to update')

        // Sync leaf records status in leaves table
        for (const r of updatedRecords) {
            const matchingLeaves = await db.query.leaves.findMany({
                where: and(
                    eq(leaves.profile_id, r.profile_id),
                    lte(leaves.start_date, r.date),
                    gte(leaves.end_date, r.date)
                )
            })
            for (const l of matchingLeaves) {
                const hasPunches = Boolean(r.check_in || r.check_out)
                const isAbsent = r.status === 'absent' || (r.remarks && r.remarks.toLowerCase().includes('absent'))

                let newLeaveStatus: 'approved' | 'rejected' = 'rejected'
                let systemRemark = remarks || ''

                if (status === 'verified') {
                    if (hasPunches) {
                        newLeaveStatus = 'rejected'
                        systemRemark = `Rejected automatically: Employee present at work on leave day (Attendance verified by ${verifierName})`
                    } else if (isAbsent) {
                        newLeaveStatus = 'rejected'
                        systemRemark = `Rejected automatically: Attendance on ${r.date} marked as Absent (Attendance verified by ${verifierName})`
                    } else {
                        newLeaveStatus = 'approved'
                        systemRemark = remarks || `Leave approved via bulk attendance verification by ${verifierName}`
                    }
                } else {
                    newLeaveStatus = 'rejected'
                    systemRemark = remarks || `Leave status updated to rejected via bulk attendance verification by ${verifierName}`
                }

                await db.update(leaves).set({
                    status: newLeaveStatus,
                    remarks: systemRemark,
                    approved_by: verifiedBy,
                    updated_at: new Date()
                }).where(eq(leaves.id, l.id))
            }
        }

        await db.insert(activities).values({
            user_id: verifiedBy,
            activity_type: 'data_edit',
            module: 'attendance',
            description: `Bulk ${status} ${updatedRecords.length} attendance records by ${verifierName}`,
        })

        return updatedRecords
    }

    /**
     * Manually update an attendance record
     */
    static async manualUpdate({
        id,
        checkIn,
        checkOut,
        status,
        dayType,
        isHalfDay,
        isExtraDay,
        isExtraShift,
        extraShiftType,
        remarks,
        updatedBy,
        updaterName
    }: {
        id: string
        checkIn?: string | null
        checkOut?: string | null
        status?: 'pending' | 'verified' | 'rejected' | 'absent'
        dayType?: string
        isHalfDay?: boolean
        isExtraDay?: boolean
        isExtraShift?: boolean
        extraShiftType?: 'full' | 'half' | null
        remarks?: string
        updatedBy: string
        updaterName: string
    }) {
        let recordId = id
        let recordDate = ''
        let profileId = ''

        if (id.startsWith('virtual_')) {
            const parts = id.split('_')
            profileId = parts[1]
            recordDate = parts[2]

            const dbRecord = await db.query.attendance.findFirst({
                where: and(
                    eq(attendance.profile_id, profileId),
                    eq(attendance.date, recordDate)
                )
            })

            if (dbRecord) {
                recordId = dbRecord.id
                recordDate = dbRecord.date
            }
        } else {
            const dbRecord = await db.query.attendance.findFirst({
                where: eq(attendance.id, id)
            })
            if (!dbRecord) {
                throwAppError('NOT_FOUND', 'Attendance record not found')
            }
            recordId = dbRecord.id
            recordDate = dbRecord.date
            profileId = dbRecord.profile_id
        }

        const updateData: any = {
            updated_at: new Date()
        }

        const isAbsentRequest = dayType === 'Absent' || status === 'absent'

        if (isAbsentRequest) {
            updateData.check_in = null
            updateData.check_out = null
            updateData.first_check_in = null
            updateData.last_check_out = null
            updateData.working_hours = '0.00'
            updateData.extra_hours = '0'
            updateData.total_sessions = 0
            updateData.current_session_status = 'checked_out'
            updateData.status = 'absent'
            updateData.is_half_day = false
            updateData.is_extra_shift = false
            updateData.extra_shift_type = null
            updateData.remarks = remarks || `[System] Marked Absent by ${updaterName} (${getLocalTimeIST12Hour()} IST)`
        } else {
            if (checkIn !== undefined) {
                if (!checkIn) {
                    updateData.check_in = null
                    updateData.first_check_in = null
                } else {
                    const parts = checkIn.split(':')
                    const h = parts[0].padStart(2, '0')
                    const m = (parts[1] || '00').padStart(2, '0')
                    const s = (parts[2] || '00').padStart(2, '0')
                    const inDt = new Date(`${recordDate}T${h}:${m}:${s}+05:30`)
                    updateData.check_in = inDt
                    updateData.first_check_in = inDt
                }
            }

            if (checkOut !== undefined) {
                if (!checkOut) {
                    updateData.check_out = null
                    updateData.last_check_out = null
                } else {
                    const parts = checkOut.split(':')
                    const h = parts[0].padStart(2, '0')
                    const m = (parts[1] || '00').padStart(2, '0')
                    const s = (parts[2] || '00').padStart(2, '0')
                    const outDt = new Date(`${recordDate}T${h}:${m}:${s}+05:30`)
                    updateData.check_out = outDt
                    updateData.last_check_out = outDt
                }
            }

            if (updateData.check_in && updateData.check_out) {
                const diffHours = Math.max(0, (updateData.check_out.getTime() - updateData.check_in.getTime()) / (1000 * 60 * 60))
                updateData.working_hours = diffHours.toFixed(2)
                updateData.current_session_status = 'checked_out'
            } else if (updateData.check_in && !updateData.check_out) {
                updateData.current_session_status = 'checked_in'
            }

            if (status) {
                updateData.status = status
                if (status === 'verified' || status === 'rejected') {
                    updateData.verified_by = updatedBy
                }
            }
            if (isHalfDay !== undefined) updateData.is_half_day = isHalfDay
            if (remarks) updateData.remarks = remarks
        }

        updateData.source = 'manual'
        if (isExtraDay !== undefined) updateData.is_extra_day = isExtraDay

        if (isExtraShift !== undefined) {
            updateData.is_extra_shift = isExtraShift
            updateData.extra_shift_type = extraShiftType || (isExtraShift ? 'full' : null)
        } else if (extraShiftType !== undefined) {
            updateData.extra_shift_type = extraShiftType
            updateData.is_extra_shift = Boolean(extraShiftType)
        }

        if (dayType === 'Extra Shift (Full)') {
            updateData.is_extra_shift = true
            updateData.extra_shift_type = 'full'
        } else if (dayType === 'Extra Shift (Half)') {
            updateData.is_extra_shift = true
            updateData.extra_shift_type = 'half'
        }

        let data: any

        if (id.startsWith('virtual_') && recordId === id) {
            const [settings, closures, allLocations] = await Promise.all([
                SmartCache.getOfficeSettingsCached(),
                SmartCache.getOfficeClosuresCached(),
                SmartCache.getOfficeLocationsCached()
            ])
            const profileRecentRecord = await db.query.attendance.findFirst({
                where: and(
                    eq(attendance.profile_id, profileId),
                    isNotNull(attendance.location_id)
                ),
                columns: { location_id: true }
            })
            const empLocation = profileRecentRecord?.location_id 
                ? allLocations.find(l => l.id === profileRecentRecord.location_id)
                : (allLocations.length === 1 ? allLocations[0] : null)

            const offDays = (empLocation?.off_days && empLocation.off_days.length > 0)
                ? empLocation.off_days
                : (settings?.off_days || [0])

            const dayOfWeek = getWeekdayFromYYYYMMDD(recordDate)
            const isOffDay = offDays.includes(dayOfWeek)
            const isHoliday = closures?.some(c => 
                c.date === recordDate && 
                (!c.location_id || (empLocation && c.location_id === empLocation.id))
            )
            const autoExtraDay = (isOffDay || isHoliday) ? true : false

            const resolvedExtraDay = isExtraDay !== undefined ? isExtraDay : autoExtraDay
            const resolvedStatus = isAbsentRequest ? 'absent' : (status || 'pending')
            const resolvedRemarks = remarks || (isAbsentRequest ? 'Marked as Absent' : `Manually created from virtual log by ${updaterName}`)

            const [inserted] = await db.insert(attendance).values({
                profile_id: profileId,
                date: recordDate,
                location_id: empLocation?.id || null,
                check_in: updateData.check_in || null,
                check_out: updateData.check_out || null,
                status: resolvedStatus,
                is_half_day: isAbsentRequest ? false : (isHalfDay ?? false),
                is_extra_day: resolvedExtraDay,
                is_extra_shift: updateData.is_extra_shift ?? false,
                extra_shift_type: updateData.extra_shift_type ?? null,
                remarks: resolvedRemarks,
                source: 'manual',
                updated_at: new Date()
            }).returning()
            data = inserted
        } else {
            const [updated] = await db.update(attendance)
                .set(updateData)
                .where(eq(attendance.id, recordId))
                .returning()
            data = updated
        }

        if (!data) throwAppError('DATABASE_ERROR', 'Failed to update attendance record')

        // Keep attendance_sessions synchronized so Unified Drawer always reflects manual edits/adds
        if (isAbsentRequest) {
            await db.update(attendanceSessions).set({
                status: 'rejected',
                remarks: `[System] Rejected automatically: Day marked Absent by ${updaterName}`,
                updated_at: new Date(),
            }).where(eq(attendanceSessions.attendance_id, data.id))
        } else if (data.check_in) {
            const existingSessions = await db.query.attendanceSessions.findMany({
                where: eq(attendanceSessions.attendance_id, data.id),
                orderBy: [attendanceSessions.session_number],
            })
            const sessionStatus = data.status === 'verified'
                ? 'verified'
                : data.status === 'rejected'
                    ? 'rejected'
                    : data.check_out ? 'completed' : 'active'

            if (existingSessions.length === 0) {
                await db.insert(attendanceSessions).values({
                    attendance_id: data.id,
                    profile_id: data.profile_id,
                    date: data.date,
                    session_number: 1,
                    check_in: data.check_in,
                    check_out: data.check_out || null,
                    working_hours: data.working_hours ? String(data.working_hours) : null,
                    source: 'manual',
                    status: sessionStatus,
                    checkin_location_name: 'Manual Admin Entry',
                    remarks: data.remarks || `[System] Manual attendance entry added by ${updaterName}`,
                })
                await db.update(attendance).set({ total_sessions: 1 }).where(eq(attendance.id, data.id))
            }
        }

        // Sync leaves table state
        const matchingLeaves = await db.query.leaves.findMany({
            where: and(
                eq(leaves.profile_id, data.profile_id),
                lte(leaves.start_date, data.date),
                gte(leaves.end_date, data.date)
            )
        })
        for (const l of matchingLeaves) {
            const hasPunches = Boolean(data.check_in || data.check_out)
            const isAbsent = data.status === 'absent' || isAbsentRequest || (data.remarks && data.remarks.toLowerCase().includes('absent'))

            let newLeaveStatus: 'approved' | 'rejected' = 'rejected'
            let systemRemark = remarks || ''

            if (isAbsent) {
                newLeaveStatus = 'rejected'
                systemRemark = `Rejected automatically: Attendance on ${recordDate} marked as Absent by ${updaterName}`
            } else if (hasPunches) {
                newLeaveStatus = 'rejected'
                systemRemark = `Rejected automatically: Employee present at work on leave day (Attendance updated by ${updaterName})`
            } else if (data.status === 'verified' || data.status === 'leave') {
                newLeaveStatus = 'approved'
                systemRemark = remarks || `Leave approved via manual attendance update by ${updaterName}`
            } else {
                newLeaveStatus = 'rejected'
                systemRemark = remarks || `Leave status updated to rejected via manual attendance update by ${updaterName}`
            }

            await db.update(leaves).set({
                status: newLeaveStatus,
                remarks: systemRemark,
                approved_by: updatedBy,
                updated_at: new Date()
            }).where(eq(leaves.id, l.id))
        }

        await db.insert(activities).values({
            user_id: data.profile_id,
            activity_type: 'data_edit',
            module: 'attendance',
            description: `Attendance record for ${data.date} was manually updated by ${updaterName}`,
        })

        return data
    }

    /**
     * Resolve or create a concrete attendance row for a real ID or virtual_<profileId>_<date> row.
     */
    private static async resolveOrCreateRecord({
        id,
        profileId,
        date,
        initialStatus = 'pending',
        initialRemarks = 'System generated',
    }: {
        id: string
        profileId?: string
        date?: string
        initialStatus?: string
        initialRemarks?: string
    }) {
        if (id && !id.startsWith('virtual_')) {
            const existing = await db.query.attendance.findFirst({ where: eq(attendance.id, id) })
            if (!existing) throwAppError('NOT_FOUND', 'Attendance record not found')
            return existing
        }

        let targetProfileId = profileId || ''
        let targetDate = date || ''
        if (id?.startsWith('virtual_')) {
            const parts = id.split('_')
            targetProfileId = parts[1] || targetProfileId
            targetDate = parts[2] || targetDate
        }
        if (!targetProfileId || !targetDate) {
            throwAppError('VALIDATION_FAILED', 'Employee profileId and date are required')
        }

        const existing = await db.query.attendance.findFirst({
            where: and(eq(attendance.profile_id, targetProfileId), eq(attendance.date, targetDate)),
        })
        if (existing) return existing

        const schedCtx = await this.resolveEmployeeDayScheduleContext(targetProfileId, targetDate)

        const [inserted] = await db.insert(attendance).values({
            profile_id: targetProfileId,
            date: targetDate,
            location_id: schedCtx.empLocation?.id || null,
            status: initialStatus,
            remarks: initialRemarks,
            source: 'manual',
            is_extra_day: schedCtx.isExtraDay,
            updated_at: new Date(),
        }).returning()
        return inserted
    }

    /**
     * Shared holiday / weekly-off detector for a tenant employee & date.
     */
    private static async resolveEmployeeDayScheduleContext(
        profileId: string,
        date: string,
        knownLocationId?: string | null
    ) {
        const [settings, closures, allLocations] = await Promise.all([
            SmartCache.getOfficeSettingsCached(),
            SmartCache.getOfficeClosuresCached(),
            SmartCache.getOfficeLocationsCached(),
        ])
        let locId = knownLocationId
        if (locId === undefined) {
            const recent = await db.query.attendance.findFirst({
                where: and(eq(attendance.profile_id, profileId), isNotNull(attendance.location_id)),
                columns: { location_id: true },
            })
            locId = recent?.location_id ?? null
        }
        const empLocation = locId
            ? allLocations.find((l: any) => l.id === locId)
            : (allLocations.length === 1 ? allLocations[0] : null)

        const offDays = (empLocation?.off_days && empLocation.off_days.length > 0)
            ? empLocation.off_days
            : (settings?.off_days || [0])
        const dayOfWeek = getWeekdayFromYYYYMMDD(date)
        const isOffDay = offDays.includes(dayOfWeek)
        const isHoliday = Boolean(closures?.some((c: any) =>
            c.date === date && (!c.location_id || (empLocation && c.location_id === empLocation.id))
        ))
        return {
            empLocation,
            isOffDay,
            isHoliday,
            isExtraDay: Boolean(isOffDay || isHoliday),
        }
    }

    /**
     * Recalculate parent attendance working hours & boundaries strictly from non-rejected sessions.
     */
    private static async recalculateParentFromSessions(attendanceId: string) {
        const allSessions = await db.query.attendanceSessions.findMany({
            where: eq(attendanceSessions.attendance_id, attendanceId),
            orderBy: [attendanceSessions.session_number],
        })
        const validSessions = allSessions.filter(s => s.status !== 'rejected')
        const totalMinutes = validSessions.reduce((acc, s) => {
            return acc + (s.working_hours ? Math.round(Number(s.working_hours) * 60) : 0)
        }, 0)

        let firstCheckIn: Date | null = null
        let lastCheckOut: Date | null = null
        let hasActiveOpen = false

        if (validSessions.length > 0) {
            const byIn = [...validSessions].sort((a, b) => new Date(a.check_in).getTime() - new Date(b.check_in).getTime())
            firstCheckIn = byIn[0].check_in
            const withOut = validSessions.filter(s => s.check_out)
            if (withOut.length > 0) {
                const byOut = [...withOut].sort((a, b) => new Date(b.check_out!).getTime() - new Date(a.check_out!).getTime())
                lastCheckOut = byOut[0].check_out
            }
            hasActiveOpen = validSessions.some(s => !s.check_out)
        }

        const [updated] = await db.update(attendance).set({
            working_hours: (totalMinutes / 60).toFixed(2),
            check_in: firstCheckIn,
            check_out: hasActiveOpen ? null : lastCheckOut,
            first_check_in: firstCheckIn,
            last_check_out: lastCheckOut,
            total_sessions: validSessions.length,
            current_session_status: hasActiveOpen ? 'checked_in' : 'checked_out',
            updated_at: new Date(),
        }).where(eq(attendance.id, attendanceId)).returning()

        return { updated, allSessions }
    }

    /**
     * Add a manual attendance session (e.g., Out-of-Area / Field Work) with system-generated audit remarks.
     */
    static async addManualSession({
        id,
        profileId,
        date,
        checkIn,
        checkOut,
        dayType,
        isHalfDay,
        isExtraDay,
        isExtraShift,
        extraShiftType,
        verifyImmediately = true,
        locationLabel,
        remarks,
        actorId,
        actorName,
    }: {
        id: string
        profileId?: string
        date?: string
        checkIn: string
        checkOut?: string | null
        dayType?: string
        isHalfDay?: boolean
        isExtraDay?: boolean
        isExtraShift?: boolean
        extraShiftType?: 'full' | 'half' | null
        verifyImmediately?: boolean
        locationLabel?: string
        remarks?: string
        actorId: string
        actorName: string
    }) {
        const reasonText = remarks?.trim() || locationLabel?.trim() || 'Out-of-Area / Field Work Duty'
        const systemRemark = reasonText.startsWith('[System]')
            ? reasonText
            : `[System] Manual attendance added by ${actorName} (${getLocalTimeIST12Hour()} IST) — ${reasonText}`

        const parent = await this.resolveOrCreateRecord({
            id,
            profileId,
            date,
            initialStatus: verifyImmediately ? 'verified' : 'pending',
            initialRemarks: systemRemark,
        })

        const parseISTTime = (val: string) => {
            if (val.includes('T')) return new Date(val)
            const parts = val.trim().split(':')
            const h = parts[0].padStart(2, '0')
            const m = (parts[1] || '00').padStart(2, '0')
            const s = (parts[2] || '00').padStart(2, '0')
            return new Date(`${parent.date}T${h}:${m}:${s}+05:30`)
        }

        const checkInDate = parseISTTime(checkIn)
        const checkOutDate = checkOut && checkOut.trim() ? parseISTTime(checkOut) : null
        if (Number.isNaN(checkInDate.getTime())) {
            throwAppError('VALIDATION_FAILED', 'Invalid check-in time format')
        }
        if (checkOutDate && (Number.isNaN(checkOutDate.getTime()) || checkOutDate.getTime() < checkInDate.getTime())) {
            throwAppError('VALIDATION_FAILED', 'Check-out time must be after check-in time')
        }

        const workingHoursStr = checkOutDate
            ? (Math.max(0, (checkOutDate.getTime() - checkInDate.getTime()) / (1000 * 60 * 60))).toFixed(2)
            : null

        const existingSessions = await db.query.attendanceSessions.findMany({
            where: eq(attendanceSessions.attendance_id, parent.id),
            columns: { session_number: true },
        })
        const nextSessionNumber = existingSessions.reduce((mx, s) => Math.max(mx, s.session_number || 0), 0) + 1

        const resolvedSessionStatus: 'active' | 'completed' | 'verified' = verifyImmediately
            ? 'verified'
            : (checkOutDate ? 'completed' : 'active')

        const [createdSession] = await db.insert(attendanceSessions).values({
            attendance_id: parent.id,
            profile_id: parent.profile_id,
            date: parent.date,
            session_number: nextSessionNumber,
            check_in: checkInDate,
            check_out: checkOutDate,
            working_hours: workingHoursStr,
            source: 'manual',
            location_id: parent.location_id || null,
            checkin_location_name: locationLabel?.trim() || 'Out-of-Area / Manual Entry',
            checkout_location_name: checkOutDate ? (locationLabel?.trim() || 'Out-of-Area / Manual Entry') : null,
            status: resolvedSessionStatus,
            remarks: systemRemark,
            updated_at: new Date(),
        }).returning()

        const resolvedHalfDay = isHalfDay ?? (dayType === 'Half Day')
        let resolvedExtraDay = isExtraDay ?? (dayType === 'Extra Day' ? true : parent.is_extra_day)
        if (!resolvedExtraDay && isExtraDay === undefined && !resolvedHalfDay) {
            const schedCtx = await this.resolveEmployeeDayScheduleContext(
                parent.profile_id,
                parent.date,
                parent.location_id ?? null
            )
            if (schedCtx.isExtraDay) {
                resolvedExtraDay = true
            }
        }
        const resolvedExtraShift = isExtraShift ?? (dayType === 'Extra Shift (Full)' || dayType === 'Extra Shift (Half)')
        const resolvedExtraShiftType = extraShiftType ?? (
            dayType === 'Extra Shift (Full)' ? 'full' : dayType === 'Extra Shift (Half)' ? 'half' : null
        )

        await db.update(attendance).set({
            status: verifyImmediately ? 'verified' : 'pending',
            verified_by: verifyImmediately ? actorId : null,
            is_half_day: Boolean(resolvedHalfDay),
            is_extra_day: Boolean(resolvedExtraDay),
            is_extra_shift: Boolean(resolvedExtraShift),
            extra_shift_type: resolvedExtraShiftType,
            source: 'manual',
            remarks: systemRemark,
            updated_at: new Date(),
        }).where(eq(attendance.id, parent.id))

        const { updated, allSessions } = await this.recalculateParentFromSessions(parent.id)

        // Reject any conflicting leaves on this date since the employee is marked working
        await db.update(leaves).set({
            status: 'rejected',
            remarks: `[System] Rejected automatically: Manual work session added by ${actorName}`,
            approved_by: actorId,
            updated_at: new Date(),
        }).where(and(
            eq(leaves.profile_id, parent.profile_id),
            lte(leaves.start_date, parent.date),
            gte(leaves.end_date, parent.date)
        ))

        await db.insert(activities).values({
            user_id: parent.profile_id,
            activity_type: 'data_edit',
            module: 'attendance',
            description: `Manual Session #${nextSessionNumber} for ${parent.date} added by ${actorName}`,
            metadata: { attendance_id: parent.id, session_id: createdSession.id, remarks: systemRemark },
        })

        return { attendance: updated, session: createdSession, sessions: allSessions }
    }

    /**
     * Urgent Admin/Moderator leave placement with live leave-balance enforcement + Option A LOP split,
     * OR explicit Mark Absent action.
     * - If mode === 'absent': marks Absent (Without Pay), zeroes hours, rejects sessions & leaves.
     * - If mode === 'leave':
     *   - remaining >= requested -> Paid Leave (auto-approved leave + 'leave' attendance)
     *   - remaining === 0.5 & requested === 1.0 (Option A) -> 0.5 Paid Leave + 0.5 Without Pay (LOP)
     *   - remaining <= 0 -> Absent (Without Pay / LOP)
     */
    static async markLeaveOrAbsent({
        id,
        profileId,
        date,
        mode,
        leaveType = 'Casual',
        isHalfDay = false,
        reason,
        actorId,
        actorName,
    }: {
        id: string
        profileId?: string
        date?: string
        mode: 'leave' | 'absent'
        leaveType?: string
        isHalfDay?: boolean
        reason?: string
        actorId: string
        actorName: string
    }) {
        const targetRecord = await this.resolveOrCreateRecord({
            id,
            profileId,
            date,
            initialStatus: mode === 'absent' ? 'absent' : 'leave',
            initialRemarks: reason || (mode === 'absent' ? `[System] Marked Absent by ${actorName}` : `[System] Leave marked by ${actorName}`),
        })

        const now = new Date()
        const hadPresentPunches = Boolean(
            targetRecord.check_in ||
            targetRecord.first_check_in ||
            Number(targetRecord.working_hours || 0) > 0
        )
        const presentOverrideNote = hadPresentPunches ? ' [Prior present session(s) excluded]' : ''

        // Mark any existing sessions on this date as rejected so 0 working hours are credited
        await db.update(attendanceSessions).set({
            status: 'rejected',
            remarks: `[System] Excluded because day was marked ${mode === 'absent' ? 'Absent' : 'On Leave'} by ${actorName}`,
            updated_at: now,
        }).where(eq(attendanceSessions.attendance_id, targetRecord.id))

        if (mode === 'absent') {
            const cleanReason = reason?.trim()
            const sysRemark = cleanReason?.startsWith('[System]')
                ? cleanReason
                : `[System] Marked Absent (Without Pay) by ${actorName} (${getLocalTimeIST12Hour()} IST)${presentOverrideNote}${cleanReason ? ` — ${cleanReason}` : ''}`

            const [updated] = await db.update(attendance).set({
                check_in: null,
                check_out: null,
                first_check_in: null,
                last_check_out: null,
                working_hours: '0.00',
                extra_hours: '0',
                total_sessions: 0,
                current_session_status: 'checked_out',
                status: 'absent',
                is_half_day: false,
                is_extra_shift: false,
                extra_shift_type: null,
                verified_by: actorId,
                source: 'manual',
                remarks: sysRemark,
                updated_at: now,
            }).where(eq(attendance.id, targetRecord.id)).returning()

            await db.update(leaves).set({
                status: 'rejected',
                remarks: `[System] Rejected automatically: Marked Absent by ${actorName}`,
                approved_by: actorId,
                updated_at: now,
            }).where(and(
                eq(leaves.profile_id, targetRecord.profile_id),
                lte(leaves.start_date, targetRecord.date),
                gte(leaves.end_date, targetRecord.date)
            ))

            await db.insert(activities).values({
                user_id: targetRecord.profile_id,
                activity_type: 'data_edit',
                module: 'attendance',
                description: `${targetRecord.date} marked Absent by ${actorName}`,
            })

            return {
                attendance: updated,
                outcome: 'absent' as const,
                paidUnits: 0,
                lopUnits: 1,
                balanceAfter: null,
            }
        }

        // mode === 'leave': Check employee's remaining paid leave balance BEFORE marking
        const balanceBefore = await LeaveBalanceService.getEmployeeLeaveBalance(targetRecord.profile_id, targetRecord.date)
        const requestedUnits = isHalfDay ? 0.5 : 1.0
        const cleanType = leaveType?.trim() || 'Casual'
        const noteSuffix = reason?.trim() ? ` — ${reason.trim()}` : ''

        // Find any existing leave row covering this single date so we update rather than duplicate
        const existingLeaves = await db.query.leaves.findMany({
            where: and(
                eq(leaves.profile_id, targetRecord.profile_id),
                lte(leaves.start_date, targetRecord.date),
                gte(leaves.end_date, targetRecord.date)
            ),
        })
        const exactDayLeave = existingLeaves.find(l => l.start_date === targetRecord.date && l.end_date === targetRecord.date)

        if (balanceBefore.remainingPaid >= requestedUnits) {
            // Case 1: Sufficient paid leave balance
            const newRemaining = Math.max(0, Number((balanceBefore.remainingPaid - requestedUnits).toFixed(1)))
            const sysRemark = `[System] Urgent Paid Leave: ${cleanType}${isHalfDay ? ' (Half Day)' : ''} marked by ${actorName} (${requestedUnits} used, ${newRemaining}/${balanceBefore.allottedTotal} left)${presentOverrideNote}${noteSuffix}`

            if (exactDayLeave) {
                await db.update(leaves).set({
                    leave_type: cleanType,
                    is_half_day: isHalfDay,
                    status: 'approved',
                    reason: reason?.trim() || exactDayLeave.reason || 'Urgent leave marked by admin/moderator',
                    remarks: sysRemark,
                    approved_by: actorId,
                    updated_at: now,
                }).where(eq(leaves.id, exactDayLeave.id))
            } else if (existingLeaves.length === 0) {
                await db.insert(leaves).values({
                    profile_id: targetRecord.profile_id,
                    leave_type: cleanType,
                    start_date: targetRecord.date,
                    end_date: targetRecord.date,
                    is_half_day: isHalfDay,
                    status: 'approved',
                    reason: reason?.trim() || 'Urgent leave marked by admin/moderator',
                    remarks: sysRemark,
                    approved_by: actorId,
                })
            }

            const [updated] = await db.update(attendance).set({
                check_in: null,
                check_out: null,
                first_check_in: null,
                last_check_out: null,
                working_hours: '0.00',
                extra_hours: '0',
                total_sessions: 0,
                current_session_status: 'checked_out',
                status: 'leave',
                is_half_day: isHalfDay,
                is_extra_shift: false,
                extra_shift_type: null,
                verified_by: actorId,
                source: 'manual',
                remarks: sysRemark,
                updated_at: now,
            }).where(eq(attendance.id, targetRecord.id)).returning()

            const balanceAfter = await LeaveBalanceService.getEmployeeLeaveBalance(targetRecord.profile_id, targetRecord.date)
            await db.insert(activities).values({
                user_id: targetRecord.profile_id,
                activity_type: 'data_edit',
                module: 'attendance',
                description: `Urgent Paid Leave (${cleanType}) marked for ${targetRecord.date} by ${actorName}`,
            })

            return {
                attendance: updated,
                outcome: 'paid_leave' as const,
                paidUnits: requestedUnits,
                lopUnits: 0,
                balanceAfter,
            }
        }

        if (balanceBefore.remainingPaid === 0.5 && requestedUnits === 1.0) {
            // Case 2 (Option A): Consume last 0.5 Paid Half-Day Leave + convert remaining 0.5 to Without Pay (Half-Day LOP)
            const sysRemark = `[System] Urgent Leave: ${cleanType} (0.5 Paid + 0.5 Without Pay / LOP — Last 0.5 paid balance used, balance now 0/${balanceBefore.allottedTotal}) by ${actorName}${presentOverrideNote}${noteSuffix}`

            if (exactDayLeave) {
                await db.update(leaves).set({
                    leave_type: cleanType,
                    is_half_day: true,
                    status: 'approved',
                    reason: reason?.trim() || exactDayLeave.reason || 'Urgent leave (0.5 Paid + 0.5 LOP split)',
                    remarks: sysRemark,
                    approved_by: actorId,
                    updated_at: now,
                }).where(eq(leaves.id, exactDayLeave.id))
            } else if (existingLeaves.length === 0) {
                await db.insert(leaves).values({
                    profile_id: targetRecord.profile_id,
                    leave_type: cleanType,
                    start_date: targetRecord.date,
                    end_date: targetRecord.date,
                    is_half_day: true,
                    status: 'approved',
                    reason: reason?.trim() || 'Urgent leave (0.5 Paid + 0.5 LOP split)',
                    remarks: sysRemark,
                    approved_by: actorId,
                })
            }

            const [updated] = await db.update(attendance).set({
                check_in: null,
                check_out: null,
                first_check_in: null,
                last_check_out: null,
                working_hours: '0.00',
                extra_hours: '0',
                total_sessions: 0,
                current_session_status: 'checked_out',
                status: 'leave',
                is_half_day: true,
                is_extra_shift: false,
                extra_shift_type: null,
                verified_by: actorId,
                source: 'manual',
                remarks: sysRemark,
                updated_at: now,
            }).where(eq(attendance.id, targetRecord.id)).returning()

            const balanceAfter = await LeaveBalanceService.getEmployeeLeaveBalance(targetRecord.profile_id, targetRecord.date)
            await db.insert(activities).values({
                user_id: targetRecord.profile_id,
                activity_type: 'data_edit',
                module: 'attendance',
                description: `Urgent Leave split (0.5 Paid + 0.5 Without Pay/LOP) marked for ${targetRecord.date} by ${actorName}`,
            })

            return {
                attendance: updated,
                outcome: 'split_half_paid_half_lop' as const,
                paidUnits: 0.5,
                lopUnits: 0.5,
                balanceAfter,
            }
        }

        // Case 3: Paid leave balance exhausted (0 remaining) -> Auto-convert to Absent (Without Pay / LOP)
        const sysRemark = `[System] Absent (Without Pay / LOP — Paid leave balance 0/${balanceBefore.allottedTotal} exhausted; urgent ${cleanType} leave logged by ${actorName})${noteSuffix}`

        if (existingLeaves.length > 0) {
            await db.update(leaves).set({
                status: 'rejected',
                remarks: sysRemark,
                approved_by: actorId,
                updated_at: now,
            }).where(and(
                eq(leaves.profile_id, targetRecord.profile_id),
                lte(leaves.start_date, targetRecord.date),
                gte(leaves.end_date, targetRecord.date)
            ))
        }

        const [updated] = await db.update(attendance).set({
            check_in: null,
            check_out: null,
            first_check_in: null,
            last_check_out: null,
            working_hours: '0.00',
            extra_hours: '0',
            total_sessions: 0,
            current_session_status: 'checked_out',
            status: 'absent',
            is_half_day: false,
            is_extra_shift: false,
            extra_shift_type: null,
            verified_by: actorId,
            source: 'manual',
            remarks: sysRemark,
            updated_at: now,
        }).where(eq(attendance.id, targetRecord.id)).returning()

        const balanceAfter = await LeaveBalanceService.getEmployeeLeaveBalance(targetRecord.profile_id, targetRecord.date)
        await db.insert(activities).values({
            user_id: targetRecord.profile_id,
            activity_type: 'data_edit',
            module: 'attendance',
            description: `Leave balance exhausted on ${targetRecord.date}; auto-marked Absent (Without Pay / LOP) by ${actorName}`,
        })

        return {
            attendance: updated,
            outcome: 'absent_lop' as const,
            paidUnits: 0,
            lopUnits: requestedUnits,
            balanceAfter,
        }
    }

    /**
     * Bulk upload daily attendance records from Excel
     * Skips existing records for same employee+date
     */
    static async bulkUploadDailyAttendance({
        records,
        uploadedBy,
        uploaderName,
        preview = false
    }: {
        records: Array<{
            profileId: string
            date: string
            checkIn: string       // "HH:MM"
            checkOut: string      // "HH:MM" or empty
            isHalfDay: boolean
            status?: string       // "absent", "leave", etc.
            remarks?: string
        }>
        uploadedBy: string
        uploaderName: string
        preview?: boolean
    }): Promise<{
        inserted: number
        skipped: number
        errors: string[]
        toInsert?: number
        toUpdate?: number
        toDelete?: number
        previewDetails?: Array<{
            profileId: string
            date: string
            action: 'Insert' | 'Update' | 'Clear' | 'Skip'
            details: string
            reason?: string
        }>
    }> {
        let inserted = 0
        let skipped = 0
        const errors: string[] = []
        const previewDetails: Array<{
            profileId: string
            date: string
            action: 'Insert' | 'Update' | 'Clear' | 'Skip'
            details: string
            reason?: string
        }> = []

        try {
            // Pre-fetch office settings and closures for holiday & weekly-off detection
            const [settings, closures, allLocations] = await Promise.all([
                SmartCache.getOfficeSettingsCached(),
                SmartCache.getOfficeClosuresCached(),
                SmartCache.getOfficeLocationsCached(),
            ])
            const defaultOffDays = settings?.off_days || [0]
            const locationsMap = new Map<string, any>(allLocations.map((l: any) => [l.id, l]))
            const holidaysSet = new Set(closures?.map(c => c.date) || [])

            const profileIds = [...new Set(records.map(r => r.profileId))]
            const dates = [...new Set(records.map(r => r.date))]

            // Fetch all existing leave records for the profile IDs and dates in a single query with strict column projection
            const existingLeaves: any[] = []
            if (profileIds.length > 0 && dates.length > 0) {
                const minDate = dates.reduce((a, b) => a < b ? a : b)
                const maxDate = dates.reduce((a, b) => a > b ? a : b)
                const fetchedLeaves = await db.select({
                    id: leaves.id,
                    profile_id: leaves.profile_id,
                    start_date: leaves.start_date,
                    end_date: leaves.end_date,
                    status: leaves.status
                })
                .from(leaves)
                .where(and(
                    inArray(leaves.profile_id, profileIds),
                    gte(leaves.end_date, minDate),
                    lte(leaves.start_date, maxDate)
                ))
                existingLeaves.push(...fetchedLeaves)
            }

            // Fetch all existing attendance records for the profile IDs and dates in a single query with strict column projection
            const existingMap = new Map<string, any>()
            if (profileIds.length > 0 && dates.length > 0) {
                const existingRecords = await db.select({
                    id: attendance.id,
                    profile_id: attendance.profile_id,
                    date: attendance.date
                })
                .from(attendance)
                .where(and(
                    inArray(attendance.profile_id, profileIds),
                    inArray(attendance.date, dates)
                ))
                for (const r of existingRecords) {
                    existingMap.set(`${r.profile_id}_${r.date}`, r)
                }
            }

            const recordsToUpsert: any[] = []
            const idsToDelete: string[] = []
            const notificationsToInsert: any[] = []
            const leavesToInsert: any[] = []
            const leaveIdsToDelete: string[] = []
            const leavesToUpdate: Array<{ id: string; values: any }> = []
            const broadcastTasks: Array<{
                employeeId: string
                message: string
                title: string
                type: string
                action: string
            }> = []

            // Track changes by employee to send exactly 1 consolidated notification and event per employee
            const employeeStats = new Map<string, {
                insertedCount: number
                updatedCount: number
                clearedCount: number
            }>()

            for (const record of records) {
                try {
                    // Check if date is Sunday (off day) or Holiday
                    const dayOfWeek = getWeekdayFromYYYYMMDD(record.date)
                    const isOffDay = defaultOffDays.includes(dayOfWeek)
                    const isHoliday = holidaysSet.has(record.date)
                    const isExtraDay = (isOffDay || isHoliday) ? true : false

                    // Build check_in and check_out timestamps
                    let checkInDate: Date | null = null
                    let checkOutDate: Date | null = null

                    if (record.checkIn) {
                        const parts = record.checkIn.split(':')
                        const h = parts[0].padStart(2, '0')
                        const m = (parts[1] || '00').padStart(2, '0')
                        checkInDate = new Date(`${record.date}T${h}:${m}:00+05:30`)
                    }

                    if (record.checkOut) {
                        const parts = record.checkOut.split(':')
                        const h = parts[0].padStart(2, '0')
                        const m = (parts[1] || '00').padStart(2, '0')
                        checkOutDate = new Date(`${record.date}T${h}:${m}:00+05:30`)
                    }

                    const existing = existingMap.get(`${record.profileId}_${record.date}`)

                    // --- Leaves Sync Logic ---
                    const matchedLeave = existingLeaves.find(l => 
                        l.profile_id === record.profileId && 
                        record.date >= l.start_date && 
                        record.date <= l.end_date
                    )

                    if (record.status === 'leave') {
                        if (matchedLeave) {
                            if (matchedLeave.start_date === record.date && matchedLeave.end_date === record.date) {
                                leavesToUpdate.push({
                                    id: matchedLeave.id,
                                    values: {
                                        status: 'approved',
                                        is_half_day: record.isHalfDay,
                                        remarks: record.remarks || `Daily attendance leave override updated by Excel upload`,
                                        approved_by: uploadedBy,
                                        updated_at: new Date()
                                    }
                                })
                            }
                        } else {
                            leavesToInsert.push({
                                profile_id: record.profileId,
                                leave_type: record.isHalfDay ? 'Half Day Leave' : 'Casual Leave',
                                start_date: record.date,
                                end_date: record.date,
                                is_half_day: record.isHalfDay,
                                reason: record.remarks || `Daily attendance leave override via Excel upload`,
                                status: 'approved',
                                remarks: record.remarks || `Daily attendance leave override via Excel upload by ${uploaderName}`,
                                approved_by: uploadedBy,
                                created_at: new Date(),
                                updated_at: new Date()
                            })
                        }
                    } else {
                        // If daily status is not leave, check if there's a single-day leave on this exact date to remove
                        if (matchedLeave && matchedLeave.start_date === record.date && matchedLeave.end_date === record.date) {
                            leaveIdsToDelete.push(matchedLeave.id)
                        }
                    }

                    // Handle blank row check-in/out times (Absent/Holiday/Leave/Weekly Off/Holiday fallback)
                    if (!checkInDate && !checkOutDate && record.status !== 'absent' && record.status !== 'leave' && record.status !== 'weekly_off' && record.status !== 'holiday') {
                        if (existing) {
                            idsToDelete.push(existing.id)

                            const stats = employeeStats.get(record.profileId) || { insertedCount: 0, updatedCount: 0, clearedCount: 0 }
                            stats.clearedCount++
                            employeeStats.set(record.profileId, stats)

                            inserted++
                            if (preview) {
                                previewDetails.push({
                                    profileId: record.profileId,
                                    date: record.date,
                                    action: 'Clear',
                                    details: 'Check-in and Check-out blank, existing log will be deleted'
                                })
                            }
                        } else {
                            skipped++
                            if (preview) {
                                previewDetails.push({
                                    profileId: record.profileId,
                                    date: record.date,
                                    action: 'Skip',
                                    details: '',
                                    reason: 'Blank check-in and check-out times'
                                })
                            }
                        }
                        continue
                    }

                    // For high speed, we collect everything into a single bulk upsert list
                    recordsToUpsert.push({
                        profile_id: record.profileId,
                        date: record.date,
                        check_in: checkInDate,
                        check_out: checkOutDate,
                        status: record.status || 'pending', // 'absent', 'leave', or 'pending'
                        source: 'bulk',
                        is_half_day: record.isHalfDay,
                        is_extra_day: isExtraDay, // Sunday/holiday extra working day
                        remarks: record.remarks || `Bulk uploaded by ${uploaderName}`,
                        updated_at: new Date()
                    })

                    const stats = employeeStats.get(record.profileId) || { insertedCount: 0, updatedCount: 0, clearedCount: 0 }
                    if (existing) {
                        stats.updatedCount++
                    } else {
                        stats.insertedCount++
                    }
                    employeeStats.set(record.profileId, stats)

                    inserted++
                    if (preview) {
                        previewDetails.push({
                            profileId: record.profileId,
                            date: record.date,
                            action: existing ? 'Update' : 'Insert',
                            details: record.status === 'absent' || record.status === 'leave' || record.status === 'weekly_off' || record.status === 'holiday'
                                ? `Marked Explicit ${record.status.toUpperCase()}`
                                : `Check-In: ${record.checkIn || 'None'}, Check-Out: ${record.checkOut || 'None'}${record.isHalfDay ? ' (Half Day)' : ''}`
                        })
                    }
                } catch (err: any) {
                    errors.push(`Failed to prepare record for date ${record.date}: ${err.message}`)
                    if (preview) {
                        previewDetails.push({
                            profileId: record.profileId,
                            date: record.date,
                            action: 'Skip',
                            details: '',
                            reason: err.message || 'Validation error'
                        })
                    }
                }
            }

            // If preview mode, return predicted insertion, update, and deletion numbers instantly without writing anything
            if (preview) {
                const toInsertCount = recordsToUpsert.filter(r => !existingMap.has(`${r.profile_id}_${r.date}`)).length
                const toUpdateCount = recordsToUpsert.filter(r => existingMap.has(`${r.profile_id}_${r.date}`)).length
                return {
                    inserted: 0,
                    skipped: skipped,
                    errors,
                    toInsert: toInsertCount,
                    toUpdate: toUpdateCount,
                    toDelete: idsToDelete.length,
                    previewDetails
                }
            }

            // Generate exactly ONE consolidated notification and broadcast task per employee
            for (const [employeeId, stats] of employeeStats.entries()) {
                const totalChanges = stats.insertedCount + stats.updatedCount + stats.clearedCount
                if (totalChanges === 0) continue

                let notifyMessage = ''
                let title = 'Attendance Uploaded'
                let type = 'attendance_update'

                if (stats.clearedCount > 0 && stats.insertedCount === 0 && stats.updatedCount === 0) {
                    notifyMessage = `Your attendance records for ${stats.clearedCount} days have been cleared via bulk upload by ${uploaderName}.`
                    title = 'Attendance Cleared'
                    type = 'attendance_clear'
                } else if (stats.insertedCount > 0 && stats.updatedCount === 0 && stats.clearedCount === 0) {
                    notifyMessage = `New attendance records for ${stats.insertedCount} days have been created via bulk upload by ${uploaderName}.`
                    title = 'Attendance Created'
                    type = 'attendance_create'
                } else {
                    notifyMessage = `Your attendance records have been updated for ${totalChanges} days via bulk upload by ${uploaderName}.`
                }

                notificationsToInsert.push({
                    user_id: employeeId,
                    title,
                    message: notifyMessage,
                    type,
                    link: '/mobile/history'
                })

                broadcastTasks.push({
                    employeeId,
                    message: notifyMessage,
                    title,
                    type,
                    action: 'bulk-update-complete'
                })
            }

            // Run all database operations inside a single database transaction
            if (
                idsToDelete.length > 0 || 
                recordsToUpsert.length > 0 || 
                notificationsToInsert.length > 0 ||
                leavesToInsert.length > 0 ||
                leaveIdsToDelete.length > 0 ||
                leavesToUpdate.length > 0
            ) {
                await db.transaction(async (tx) => {
                    if (idsToDelete.length > 0) {
                        await tx.delete(attendance).where(inArray(attendance.id, idsToDelete))
                    }
                    if (recordsToUpsert.length > 0) {
                        await tx.insert(attendance)
                            .values(recordsToUpsert)
                            .onConflictDoUpdate({
                                target: [attendance.profile_id, attendance.date],
                                set: {
                                    check_in: sql`EXCLUDED.check_in`,
                                    check_out: sql`EXCLUDED.check_out`,
                                    source: sql`EXCLUDED.source`,
                                    status: sql`EXCLUDED.status`,
                                    is_half_day: sql`EXCLUDED.is_half_day`,
                                    is_extra_day: sql`EXCLUDED.is_extra_day`,
                                    remarks: sql`EXCLUDED.remarks`,
                                    updated_at: sql`EXCLUDED.updated_at`
                                }
                            })
                    }
                    if (notificationsToInsert.length > 0) {
                        await tx.insert(notifications).values(notificationsToInsert)
                    }
                    if (leaveIdsToDelete.length > 0) {
                        await tx.delete(leaves).where(inArray(leaves.id, leaveIdsToDelete))
                    }
                    if (leavesToInsert.length > 0) {
                        await tx.insert(leaves).values(leavesToInsert)
                    }
                    for (const item of leavesToUpdate) {
                        await tx.update(leaves).set(item.values).where(eq(leaves.id, item.id))
                    }
                })
            }

            // Trigger background broadcasts asynchronously without blocking the main HTTP execution thread
            if (broadcastTasks.length > 0) {
                setImmediate(() => {
                    (async () => {
                        try {
                            const { broadcastServerEvent } = await import('@/lib/events/server-broadcaster')
                            
                            // If there are many employees affected, broadcast a single dashboard_sync event
                            // instead of hundreds of individual employee events to prevent socket connection exhaustion and rate limits.
                            if (broadcastTasks.length > 5) {
                                console.log(`[SERVER-BROADCAST] Large bulk upload (${broadcastTasks.length} employees). Broadcasting single dashboard_sync event.`)
                                await broadcastServerEvent('dashboard_sync', {
                                    action: 'bulk-upload-complete',
                                    message: `Bulk upload completed for ${broadcastTasks.length} employees.`,
                                    timestamp: new Date().toISOString()
                                })
                            } else {
                                // Run the few broadcasts sequentially in background to avoid concurrent connection spikes
                                for (const task of broadcastTasks) {
                                    try {
                                        await broadcastServerEvent('attendance_update', {
                                            action: 'bulk-update-complete',
                                            employeeId: task.employeeId,
                                            message: task.message
                                        }, task.employeeId)

                                        await broadcastServerEvent('new_notification', {
                                            title: task.title,
                                            message: task.message,
                                            type: task.type,
                                            link: '/mobile/history',
                                            targetUserId: task.employeeId
                                        }, task.employeeId)
                                    } catch (taskErr) {
                                        console.error(`Failed to broadcast for employee ${task.employeeId}:`, taskErr)
                                    }
                                }
                            }
                        } catch (broadcastErr) {
                            console.error('Failed to broadcast in background:', broadcastErr)
                        }
                    })()
                })
            }

        } catch (setupErr: any) {
            errors.push(`General setup error in daily bulk upload: ${setupErr.message}`)
        }

        // Log activity
        if (inserted > 0) {
            await db.insert(activities).values({
                user_id: uploadedBy,
                activity_type: 'data_create',
                module: 'attendance',
                description: `Bulk uploaded ${inserted} daily attendance records (${skipped} skipped) by ${uploaderName}`,
            })
        }

        return { inserted, skipped, errors }
    }
}

