// ============================================
// lib/trpc/routers/auth.ts
// Enhanced Login Validation with Specific Error Types
// ============================================

import { router, publicProcedure, protectedProcedure, authenticatedProcedure } from '../server'
import { loginSchema, changePasswordSchema } from '@/lib/validations/auth'
import { TRPCError } from '@trpc/server'
import { z } from 'zod'
import { profiles, activities, designations, attendance } from '@/lib/db/schema'
import { eq, and, desc, count } from 'drizzle-orm'
import { performLogout, preSeedSessionCache, invalidateUserSession } from '@/lib/auth/optimized-context'
import { invalidateProxyProfileCache } from '@/lib/auth/proxy-cache'
import { DEFAULT_USER_PASSWORD } from '@/lib/auth/constants'
import { formatActivityDescription } from '@/lib/utils/activity-logger'
import { queryManager } from '@/lib/db/optimized-query-manager'
import { createClient } from '@supabase/supabase-js'

// Custom error types for specific validation scenarios
const AuthErrorTypes = {
  EMAIL_NOT_FOUND: 'EMAIL_NOT_FOUND',
  INCORRECT_PASSWORD: 'INCORRECT_PASSWORD',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  NETWORK_ERROR: 'NETWORK_ERROR',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
} as const

export const authRouter = router({

  // Helper: walk the full error cause chain and collect all messages into one string
  // This handles cases like Drizzle wrapping Postgres errors in nested .cause properties
  login: publicProcedure
    .input(loginSchema)
    .mutation(async ({ input, ctx }) => {
      if (!ctx.supabase) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Authentication service unavailable',
        })
      }

      const { centralDb: loginCentralDb } = await import('@/lib/db');
      const rawIdentifier = (input.identifier || input.email || '').trim();
      const isPhone = /^\d{10}$/.test(rawIdentifier) || (!rawIdentifier.includes('@') && /^\d+$/.test(rawIdentifier));

      let effectiveEmail = rawIdentifier;
      let profileByPhone: any = null;

      if (isPhone) {
        profileByPhone = await loginCentralDb.query.profiles.findFirst({
          where: eq(profiles.mobile_no, rawIdentifier),
        });

        if (!profileByPhone) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'No account registered with this mobile number.',
            cause: { type: AuthErrorTypes.EMAIL_NOT_FOUND, field: 'identifier' }
          });
        }

        effectiveEmail = profileByPhone.email || `mobile_${rawIdentifier}@${profileByPhone.tenant_id || 'payfix'}.internal`;
      }

      try {
        // 0. PRE-AUTH OPTIMIZATION: Check if user is deactivated before expensive auth call
        // Query centralDb (public.profiles) so we don't trigger tenant_primary pool warmup.
        const preCheck = profileByPhone || await loginCentralDb.query.profiles.findFirst({
          where: eq(profiles.email, effectiveEmail),
          columns: { status: true, id: true }
        })

        if (preCheck?.status === 'deactive' || preCheck?.status === 'deleted') {
          const isDeleted = preCheck?.status === 'deleted'
          console.warn(`[Auth] Fast-rejected login attempt for ${preCheck?.status} account:`, rawIdentifier)

          // Clear any residual session cache for this user if we found their ID
          if (preCheck.id) {
            await performLogout(preCheck.id)
          }

          throw new TRPCError({
            code: 'FORBIDDEN',
            message: isDeleted
              ? 'Your account is deleted. Please contact administrator.'
              : 'Your account has been deactivated. Please contact administrator.',
          })
        }
      } catch (err) {
        if (err instanceof TRPCError) throw err
        // Walk full error cause chain to find database-specific messages
        const fullChain = (() => {
          const msgs: string[] = []
          let current: any = err
          while (current) {
            if (current.message) msgs.push(current.message.toLowerCase())
            current = current.cause
          }
          return msgs.join(' | ')
        })()
        // Detect database-level failures that indicate the project is paused or unavailable
        if (
          fullChain.includes('tenant or user not found') ||
          fullChain.includes('project is paused') ||
          fullChain.includes('connection terminated') ||
          fullChain.includes('too many connections') ||
          fullChain.includes('xx000')
        ) {
          console.error('[Auth] Database unavailable (project likely paused):', fullChain)
          throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Database service is currently unavailable. The Supabase project might be paused or disconnected. Please check the Supabase dashboard.',
            cause: { type: AuthErrorTypes.SERVICE_UNAVAILABLE, field: 'none' }
          })
        }
        console.error('[Auth] Pre-check failed, falling back to standard auth:', err)
      }

      try {
        const { data, error } = await ctx.supabase.auth.signInWithPassword({
          email: effectiveEmail,
          password: input.password,
        })

        console.log('[Auth] Login attempt:', {
          identifier: rawIdentifier,
          success: !error && !!data.user,
          userId: data.user?.id,
          error: error?.message
        })

        // Warmup will be triggered for the correct resolved tenant pool later in Step 4.

        if (error) {
          // Parse Supabase error to provide specific error types
          const errorMessage = error.message?.toLowerCase() || ''
          const status = (error as any).status

          // Check for network/fetch failures — but inspect cause to distinguish
          // project-paused (supabase DNS gone) vs user's actual network being down
          if (
            errorMessage.includes('fetch failed') ||
            errorMessage.includes('failed to fetch') ||
            errorMessage.includes('network request failed') ||
            errorMessage.includes('enotfound') ||
            errorMessage.includes('econnrefused')
          ) {
            // Inspect the cause chain for supabase-specific hostnames
            const causeMsg = (error as any)?.cause?.message?.toLowerCase() || ''
            const isSupabaseHost = causeMsg.includes('supabase.co') || causeMsg.includes('supabase.in')

            if (isSupabaseHost) {
              throw new TRPCError({
                code: 'INTERNAL_SERVER_ERROR',
                message: 'Database service is currently unavailable. The Supabase project might be paused or disconnected. Please check the Supabase dashboard.',
                cause: { type: AuthErrorTypes.SERVICE_UNAVAILABLE, field: 'none' }
              })
            }

            throw new TRPCError({
              code: 'INTERNAL_SERVER_ERROR',
              message: 'Unable to connect to the server. Please check your internet connection.',
              cause: { type: AuthErrorTypes.NETWORK_ERROR, field: 'none' }
            })
          }

          // Check for service unavailability (5xx errors or database-specific messages)
          if (
            status >= 500 ||
            errorMessage.includes('service unavailable') ||
            errorMessage.includes('database') ||
            errorMessage.includes('timeout') ||
            errorMessage.includes('project is paused') ||
            errorMessage.includes('connection terminated') ||
            errorMessage.includes('too many connections')
          ) {
            throw new TRPCError({
              code: 'INTERNAL_SERVER_ERROR',
              message: 'Database service is currently unavailable. The project might be paused or disconnected.',
              cause: { type: AuthErrorTypes.SERVICE_UNAVAILABLE, field: 'none' }
            })
          }

          if (errorMessage.includes('invalid login credentials') ||
            errorMessage.includes('invalid credentials') ||
            errorMessage.includes('email not confirmed')) {
            throw new TRPCError({
              code: 'UNAUTHORIZED',
              message: 'Invalid email or password',
              cause: { type: AuthErrorTypes.INVALID_CREDENTIALS, field: 'both' }
            })
          }

          if (errorMessage.includes('email not found') ||
            errorMessage.includes('user not found') ||
            errorMessage.includes('signup_disabled')) {
            throw new TRPCError({
              code: 'NOT_FOUND',
              message: 'Invalid email or password',  // Same message for all auth failures
              cause: { type: AuthErrorTypes.EMAIL_NOT_FOUND, field: 'email' }
            })
          }

          if (errorMessage.includes('invalid password') ||
            errorMessage.includes('wrong password') ||
            errorMessage.includes('password is incorrect')) {
            throw new TRPCError({
              code: 'UNAUTHORIZED',
              message: 'Invalid email or password',  // Same message for all auth failures
              cause: { type: AuthErrorTypes.INCORRECT_PASSWORD, field: 'password' }
            })
          }

          // Generic unauthorized error
          throw new TRPCError({
            code: 'UNAUTHORIZED',
            message: 'Invalid email or password',  // Same message for all auth failures
            cause: { type: AuthErrorTypes.INVALID_CREDENTIALS, field: 'both' }
          })
        }

        // 1. FAST CHECK: Check user status from metadata first (Optimization)
        // This allows for "near-instant" rejection of deactivated users without high database load
        const metadataStatus = (data.user?.user_metadata as any)?.status
        if (metadataStatus === 'deactive' || metadataStatus === 'deleted') {
          const isDeleted = metadataStatus === 'deleted'
          console.warn(`[Auth] Blocked login via metadata for ${metadataStatus} user:`, data.user.id)

          // CRITICAL: Sign out and clear session even though Supabase auth succeeded
          await ctx.supabase.auth.signOut()
          await performLogout(data.user.id)

          throw new TRPCError({
            code: 'FORBIDDEN',
            message: isDeleted
              ? 'Your account is deleted. Please contact administrator.'
              : 'Your account has been deactivated. Please contact administrator.',
          })
        }

        // ============================================================
        // PROFILE RESOLUTION — Sequential with Super Admin Fast-Path
        // ============================================================
        // Profile is ALWAYS fetched from centralDb (public schema) first.
        // Super-admin users only exist in public.profiles.
        // For standard users, we then resolve tenant context and fetch lastLogout
        // from the CORRECT tenant schema (not the default ctx.db which routes to primary).
        const { centralDb: loginCentralDb } = await import('@/lib/db');
        const { sql: sqlTag } = await import('drizzle-orm');

        let profileData: any = null;
        let lastLogout: Date | string | null = null;

        // Step 1: Check tenant schema FIRST if tenant context exists
        if (ctx.tenant?.tenantSchema) {
          try {
            const schemaName = ctx.tenant.tenantSchema;
            const fallbackResult = await loginCentralDb.execute(sqlTag`
              SELECT p.*, row_to_json(d.*) as designation
              FROM ${sqlTag.raw(schemaName)}.profiles p
              LEFT JOIN ${sqlTag.raw(schemaName)}.designations d ON d.id = p.designation_id
              WHERE p.id = ${data.user.id}
              LIMIT 1;
            `);

            if (fallbackResult[0]) {
              console.log('[Auth] Profile found in tenant schema:', ctx.tenant.tenantSchema);
              const fbProfile = fallbackResult[0] as any;
              if (typeof fbProfile.designation === 'string') {
                try { fbProfile.designation = JSON.parse(fbProfile.designation); } catch {}
              }
              profileData = fbProfile;
            }
          } catch (fallbackErr) {
            console.error('[Auth] Tenant-schema query failed:', fallbackErr);
          }
        }

        // Step 2: Cross-schema scan fallback
        if (!profileData) {
          try {
            const scanResult = await loginCentralDb.execute(sqlTag`
              SELECT public.find_profile_across_schemas(${data.user.id}::uuid) as profile;
            `);

            const profileJson = scanResult[0]?.profile;
            if (profileJson) {
              console.log(`[Auth] Profile discovered across schemas via DB function: ${profileJson.tenant_schema}`);
              const fbProfile = profileJson as any;
              if (typeof fbProfile.designation === 'string') {
                try { fbProfile.designation = JSON.parse(fbProfile.designation); } catch {}
              }
              profileData = fbProfile;
              (data as any).discoveredTenantSlug = fbProfile.tenant_slug;
            }
          } catch (scanErr) {
            console.error('[Auth] Fast schema scan failed:', scanErr);
          }
        }

        // Step 3: Check public.profiles LAST (for platform-wide super_admin who has no tenant profile)
        if (!profileData) {
          profileData = await loginCentralDb.query.profiles.findFirst({
            where: eq(profiles.id, data.user.id),
            with: { designation: true }
          });

          if (profileData && profileData.role === 'super_admin') {
            console.log(`[Auth] ⚡ Super Admin resolved via public.profiles: ${data.user.id}`);
          }
        }

        // If still no profile after all fallbacks, check for pending_setup tenant
        if (!profileData) {
          console.warn('[Auth] Profile definitively not found for user:', data.user.id)

          // Check if this user has a pending_setup tenant (new signup, first login)
          try {
            const { masterDb: mDb } = await import('@/lib/db/master-connection');
            const { tenants: tenantsTable } = await import('@/lib/db/master-schema');

            const userTenant = await mDb.query.tenants.findFirst({
              where: eq(tenantsTable.admin_email, data.user.email!),
            });

            if (userTenant) {
              // If already provisioned (trial/active), fetch profile from tenant schema
              if (userTenant.status !== 'pending_setup') {
                try {
                  const schemaName = userTenant.tenant_schema;
                  const profileRows = await loginCentralDb.execute(sqlTag`
                    SELECT p.*, row_to_json(d.*) as designation
                    FROM ${sqlTag.raw(schemaName)}.profiles p
                    LEFT JOIN ${sqlTag.raw(schemaName)}.designations d ON d.id = p.designation_id
                    WHERE p.id = ${data.user.id} LIMIT 1;
                  `);
                  if (profileRows[0]) {
                    const bgProfile = profileRows[0] as any;
                    if (typeof bgProfile.designation === 'string') {
                      try { bgProfile.designation = JSON.parse(bgProfile.designation); } catch {}
                    }
                    console.log(`[Auth] Profile found in already-provisioned tenant: ${userTenant.slug}`);
                    profileData = bgProfile;
                    (data as any).discoveredTenantSlug = userTenant.slug;
                  }
                } catch (fetchErr) {
                  console.error('[Auth] Error fetching profile from provisioned tenant:', fetchErr);
                }
              }

              // If still pending_setup, wait briefly for background provisioning to finish
              if (!profileData && userTenant.status === 'pending_setup') {
                console.log(`[Auth] Tenant ${userTenant.slug} is pending_setup — waiting for background provisioning...`);
                for (let attempt = 0; attempt < 3; attempt++) {
                  await new Promise(resolve => setTimeout(resolve, 1000));
                  const refreshed = await mDb.query.tenants.findFirst({
                    where: eq(tenantsTable.id, userTenant.id),
                  });
                  if (refreshed && refreshed.status !== 'pending_setup') {
                    try {
                      const schemaName = refreshed.tenant_schema;
                      const profileRows = await loginCentralDb.execute(sqlTag`
                        SELECT p.*, row_to_json(d.*) as designation
                        FROM ${sqlTag.raw(schemaName)}.profiles p
                        LEFT JOIN ${sqlTag.raw(schemaName)}.designations d ON d.id = p.designation_id
                        WHERE p.id = ${data.user.id} LIMIT 1;
                      `);
                      if (profileRows[0]) {
                        const bgProfile = profileRows[0] as any;
                        if (typeof bgProfile.designation === 'string') {
                          try { bgProfile.designation = JSON.parse(bgProfile.designation); } catch {}
                        }
                        console.log(`[Auth] Background provisioning completed for ${userTenant.slug}. Profile found after ${attempt + 1}s wait.`);
                        profileData = bgProfile;
                        (data as any).discoveredTenantSlug = userTenant.slug;
                      }
                    } catch (fetchErr) {
                      console.error('[Auth] Error fetching profile after background provisioning:', fetchErr);
                    }
                    break;
                  }
                }
              }

              // If STILL no profile after polling, fall back to /setup
              if (!profileData) {
                console.log(`[Auth] User ${data.user.id} has pending_setup tenant: ${userTenant.slug} — falling back to /setup`);
                return {
                  success: true,
                  profile: null as any,
                  user: {
                    id: data.user.id,
                    email: data.user.email
                  },
                  redirectTo: '/setup',
                  tenantSlug: userTenant.slug,
                }
              }
            }
          } catch (lookupErr) {
            console.error('[Auth] Error checking pending_setup tenant:', lookupErr);
          }

          // Only return 'not found' if profileData wasn't discovered during polling above
          if (!profileData) {
            return {
              success: true,
              profile: null as any,
              user: {
                id: data.user.id,
                email: data.user.email
              },
              warning: 'Profile not found. Please contact administrator.'
            }
          }
        }

        // Step 4: Fetch lastLogout from the CORRECT tenant schema (not default ctx.db)
        if (profileData) {
          const userTenantSlug = (data as any).discoveredTenantSlug || ctx.tenant?.slug;
          if (userTenantSlug && userTenantSlug !== 'primary') {
            try {
              const tenantSchema = ctx.tenant?.tenantSchema || `tenant_${userTenantSlug}`;
              const logoutRows = await loginCentralDb.execute(sqlTag`
                SELECT created_at FROM ${sqlTag.raw(tenantSchema)}.activities
                WHERE user_id = ${data.user.id} AND activity_type = 'logout'
                ORDER BY created_at DESC LIMIT 1;
              `);
              lastLogout = logoutRows[0]?.created_at || null;
            } catch {
              // lastLogout is non-critical, ignore errors
            }
          }
        }

        // Check user status
        if (profileData.status === 'deactive' || profileData.status === 'deleted') {
          const isDeleted = profileData.status === 'deleted'
          console.warn(`[Auth] Blocked login and clearing session for ${profileData.status} user:`, data.user.id)

          // CRITICAL: Sign out and clear session even though Supabase auth succeeded
          await ctx.supabase.auth.signOut()
          await performLogout(data.user.id)

          throw new TRPCError({
            code: 'FORBIDDEN',
            message: isDeleted
              ? 'Your account is deleted. Please contact administrator.'
              : 'Your account has been deactivated. Please contact administrator.',
          })
        }

        // Check tenant workspace status and license expiry (super_admin platform owners are exempt)
        if (profileData.role !== 'super_admin') {
          try {
            const { masterDb: mDb } = await import('@/lib/db/master-connection');
            const { tenants: tenantsTable } = await import('@/lib/db/master-schema');

            const userTenantSlug = (data as any).discoveredTenantSlug || ctx.tenant?.slug;
            let tenantRecord: any = null;

            if (profileData.tenant_id) {
              tenantRecord = await mDb.query.tenants.findFirst({
                where: eq(tenantsTable.id, profileData.tenant_id),
              });
            } else if (userTenantSlug && userTenantSlug !== 'primary') {
              tenantRecord = await mDb.query.tenants.findFirst({
                where: eq(tenantsTable.slug, userTenantSlug),
              });
            }

            if (tenantRecord) {
              const now = new Date();
              const isSuspended = tenantRecord.status === 'suspended' || tenantRecord.status === 'cancelled';
              const isExpired = tenantRecord.license_expires_at
                ? now.getTime() > new Date(tenantRecord.license_expires_at).getTime()
                : false;

              if (isSuspended || isExpired) {
                console.warn(`[Auth] Blocked login for tenant ${tenantRecord.slug} (status: ${tenantRecord.status}, expired: ${isExpired})`);
                await ctx.supabase.auth.signOut();
                await performLogout(data.user.id);

                if (isSuspended) {
                  throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'Your workspace account has been suspended. Please contact your administrator or support to reactivate your access.',
                  });
                }

                const expDateStr = tenantRecord.license_expires_at
                  ? new Date(tenantRecord.license_expires_at).toLocaleDateString('en-GB', {
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                    })
                  : 'recently';

                throw new TRPCError({
                  code: 'FORBIDDEN',
                  message: `Your workspace subscription expired on ${expDateStr}. Please contact your administrator to renew your plan.`,
                });
              }
            }
          } catch (tenantCheckErr: any) {
            if (tenantCheckErr instanceof TRPCError) throw tenantCheckErr;
            console.error('[Auth] Error checking tenant expiry/suspension on login:', tenantCheckErr);
          }
        }

        // WARMUP OPTIMIZATION: Warm up the active tenant connection pool in the background (only for valid active tenants)
        if (profileData) {
          const userTenantSlug = (data as any).discoveredTenantSlug || ctx.tenant?.slug;
          if (userTenantSlug && userTenantSlug !== 'primary') {
            (async () => {
              try {
                const { getTenantDb } = await import('@/lib/db/tenant-connection');
                const { masterDb: mDb } = await import('@/lib/db/master-connection');
                const { tenants: tenantsTable } = await import('@/lib/db/master-schema');
                
                const tenantRecord = await mDb.query.tenants.findFirst({
                  where: eq(tenantsTable.slug, userTenantSlug)
                });

                if (tenantRecord) {
                  const tenantDbInstance = getTenantDb(
                    tenantRecord.id,
                    tenantRecord.database_url,
                    tenantRecord.tenant_schema,
                    true,
                  );
                  const tStart = performance.now();
                  await tenantDbInstance.execute(sqlTag`SELECT 1`);
                  if (process.env.NODE_ENV === 'development') {
                    console.log(`[DB-PERF] Connection pool warmed up for tenant ${userTenantSlug}: ${(performance.now() - tStart).toFixed(2)}ms`);
                  }
                }
              } catch (warmupErr) {
                console.warn(`[DB-PERF] Connection warmup failed for tenant ${userTenantSlug} (non-critical):`, warmupErr);
              }
            })();
          }
        }

        // Log successful login activity — FIRE AND FORGET
        // Route to the CORRECT tenant schema instead of default ctx.db
        const logActivity = async () => {
          try {
            const userTenantSlug = (data as any).discoveredTenantSlug || ctx.tenant?.slug;
            let activitySchema = 'public';
            if (userTenantSlug && userTenantSlug !== 'primary') {
              const tenantRows = await loginCentralDb.execute(sqlTag`
                SELECT tenant_schema
                FROM public.tenants
                WHERE slug = ${userTenantSlug}
                LIMIT 1;
              `);
              const tenantSchema = (tenantRows[0] as any)?.tenant_schema;
              if (tenantSchema) activitySchema = tenantSchema;
            }
            const description = formatActivityDescription({
              action: 'login',
              actorRole: profileData?.role || 'employee',
              actorEmail: data.user.email || '',
              module: 'auth'
            });
            await loginCentralDb.execute(sqlTag`
              INSERT INTO ${sqlTag.raw(activitySchema)}.activities (user_id, activity_type, module, description)
              VALUES (${profileData.id}, 'login', 'auth', ${description});
            `);
          } catch (err) {
            console.error('[AUTH-LOGIN] Background activity logging failed:', err)
          }
        }

        // Execute logging for active user in background
        logActivity()

        // Ensure role is present
        if (!profileData.role) {
          console.warn('[Auth] Profile missing role for user:', data.user.id)
          profileData.role = 'employee' // Default to employee role
        }

        // PRE-SEED SESSION CACHE: Pre-populate session cache for instant first dashboard load
        preSeedSessionCache(data.user, profileData as any).catch(err => {
          console.warn('[AUTH-LOGIN] Pre-seed session cache failed (non-critical):', err)
        })

        return {
          success: true,
          profile: profileData,
          mustChangePassword: Boolean(profileData?.must_change_password || (data.user?.user_metadata as any)?.must_change_password),
          lastLogout: lastLogout,
          user: {
            id: data.user.id,
            email: data.user.email
          },
          tenantSlug: (data as any).discoveredTenantSlug || null,
          warning: null as string | null
        }
      } catch (error) {
        // Expected business rejection (account deactivated or expired workspace) - throw directly without error logging
        if (error instanceof TRPCError && (error.code === 'FORBIDDEN' || error.code === 'BAD_REQUEST')) {
          throw error
        }
        console.error('[AUTH ERROR CAUGHT]:', error)
        // Handle network or other errors outside of the signInWithPassword call
        if (error instanceof TRPCError) {
          throw error
        }

        const errorMessage = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase()

        // Walk the full cause chain for deeper inspection
        const fullChain = (() => {
          const msgs: string[] = []
          let current: any = error
          while (current) {
            if (current.message) msgs.push(current.message.toLowerCase())
            current = current.cause
          }
          return msgs.join(' | ')
        })()

        // Check if the cause chain mentions supabase hostnames (project paused/down)
        if (
          fullChain.includes('supabase.co') ||
          fullChain.includes('supabase.in') ||
          fullChain.includes('tenant or user not found') ||
          fullChain.includes('project is paused') ||
          fullChain.includes('connection terminated')
        ) {
          throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Database service is currently unavailable. The Supabase project might be paused or disconnected. Please check the Supabase dashboard.',
            cause: { type: AuthErrorTypes.SERVICE_UNAVAILABLE, field: 'none' }
          })
        }

        // Network connectivity issues (no supabase host in chain = user's own network)
        if (
          errorMessage.includes('fetch failed') ||
          errorMessage.includes('failed to fetch') ||
          errorMessage.includes('network request failed') ||
          errorMessage.includes('enotfound') ||
          errorMessage.includes('econnrefused')
        ) {
          throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Unable to connect to the server. Please check your internet connection.',
            cause: { type: AuthErrorTypes.NETWORK_ERROR, field: 'none' }
          })
        }

        // Database/service unavailability
        if (
          errorMessage.includes('service unavailable') ||
          errorMessage.includes('database') ||
          errorMessage.includes('timeout') ||
          errorMessage.includes('project is paused') ||
          errorMessage.includes('connection terminated') ||
          errorMessage.includes('too many connections')
        ) {
          throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Database service is currently unavailable. The project might be paused or down.',
            cause: { type: AuthErrorTypes.SERVICE_UNAVAILABLE, field: 'none' }
          })
        }

        // Generic Network or other errors
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Network error or service unavailable. Please check your connection and try again.',
          cause: { type: AuthErrorTypes.NETWORK_ERROR, field: 'none' }
        })
      }
    }),

  checkContactAvailability: publicProcedure
    .input(z.object({
      email: z.string().email(),
      phone: z.string().optional(),
    }))
    .mutation(async ({ input }) => {
      try {
        const { masterDb } = await import('@/lib/db/master-connection');
        const { tenants } = await import('@/lib/db/master-schema');
        const { sql } = await import('drizzle-orm');

        const cleanEmail = input.email.toLowerCase().trim();
        const existingTenant = await masterDb.query.tenants.findFirst({
          where: sql`LOWER(${tenants.admin_email}) = ${cleanEmail}`,
        });

        if (existingTenant) {
          return {
            available: false,
            field: 'email' as const,
            message: 'This email is already registered. Please sign in or use a different email address.',
          };
        }

        return { available: true, field: undefined, message: undefined };
      } catch (err) {
        console.error('[checkContactAvailability] error:', err);
        return { available: true, field: undefined, message: undefined };
      }
    }),

  checkWorkspaceAvailability: publicProcedure
    .input(z.object({
      slug: z.string().min(2),
      companyName: z.string().min(2).optional(),
    }))
    .mutation(async ({ input }) => {
      try {
        const { masterDb } = await import('@/lib/db/master-connection');
        const { tenants } = await import('@/lib/db/master-schema');
        const { sql } = await import('drizzle-orm');
        const { resolveTenant } = await import('@/lib/tenant/resolver');

        const cleanSlug = input.slug.toLowerCase().trim().replace(/[^a-z0-9-]/g, '');
        
        // 1. Check slug
        const resolved = await resolveTenant(cleanSlug);
        if (resolved) {
          return {
            available: false,
            field: 'slug' as const,
            message: `Workspace slug "${cleanSlug}" is already taken. Please choose another slug.`,
          };
        }

        // 2. Check company name duplication
        if (input.companyName) {
          const cleanName = input.companyName.toLowerCase().trim();
          const existingCompany = await masterDb.query.tenants.findFirst({
            where: sql`LOWER(TRIM(${tenants.company_name})) = ${cleanName}`,
          });

          if (existingCompany) {
            return {
              available: false,
              field: 'companyName' as const,
              message: `A company named "${input.companyName}" is already registered. Please sign in or use a different name.`,
            };
          }
        }

        return { available: true, field: undefined, message: undefined };
      } catch (err) {
        console.error('[checkWorkspaceAvailability] error:', err);
        return { available: true, field: undefined, message: undefined };
      }
    }),

  registerTenant: publicProcedure
    .input(z.object({
      companyName: z.string().min(2).max(100),
      slug: z.string().min(3).max(30).regex(/^[a-z0-9-]+$/, {
        message: 'Subdomain must contain only lowercase letters, numbers, and hyphens'
      }),
      adminEmail: z.string().email(),
      adminPassword: z.string().min(8),
      firstName: z.string().optional(),
      lastName: z.string().optional(),
      phone: z.string().optional(),
      country: z.string().optional(),
      industry: z.string().optional(),
      teamSize: z.string().optional(),
    }))
    .mutation(async ({ input }) => {
      // 1. Verify if subdomain is already registered
      const { resolveTenant } = await import('@/lib/tenant/resolver');
      const existingTenant = await resolveTenant(input.slug);
      if (existingTenant) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'Subdomain is already taken. Please try another one.',
        });
      }

      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

      if (!supabaseUrl || !supabaseServiceKey) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Authentication and database setup is missing server configuration',
        });
      }

      const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
        auth: { autoRefreshToken: false, persistSession: false }
      });

      // 2. Create the Supabase auth user
      const fullName = input.firstName && input.lastName 
        ? `${input.firstName} ${input.lastName}`.trim() 
        : (input.firstName || input.lastName || `${input.companyName} Admin`);
      const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
        email: input.adminEmail,
        password: input.adminPassword,
        email_confirm: true,
        user_metadata: {
          full_name: fullName,
          status: 'active'
        }
      });

      if (authError) {
        console.error('[Signup] Auth user creation failed:', authError);
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: authError.message || 'Failed to register admin user',
        });
      }

      const adminUserId = authData.user.id;

      try {
        // Provision synchronously through the one canonical tenant path. The
        // auth user is not told that signup succeeded until schema alignment,
        // defaults, admin profile creation, metadata, and contract inspection
        // have all completed.
        const { provisionTenant } = await import('@/lib/tenant/provisioning');
        const provisioned = await provisionTenant(
          input.slug,
          input.companyName,
          input.adminEmail,
          14,
          adminUserId,
          {
            firstName: input.firstName,
            lastName: input.lastName,
            phone: input.phone,
            country: input.country,
            industry: input.industry,
            teamSize: input.teamSize,
          },
        );

        console.log(`[Signup] Tenant ${provisioned.slug} provisioned successfully. Auth user: ${adminUserId}`);

        return {
          success: true,
          tenantId: provisioned.tenantId,
          slug: provisioned.slug,
          message: 'Account created and workspace provisioned. Please login.',
        };
      } catch (error: any) {
        console.error('[Signup] Registration failed, rolling back auth user:', error);
        try {
          await supabaseAdmin.auth.admin.deleteUser(adminUserId);
        } catch (deleteError) {
          console.error('[Signup] Failed to delete rolled-back auth user:', deleteError);
        }
        const errorChain: any[] = [];
        const seenErrors = new Set<any>();
        let currentError = error;
        while (currentError && !seenErrors.has(currentError)) {
          seenErrors.add(currentError);
          errorChain.push(currentError);
          currentError = currentError.cause;
        }
        const errorText = errorChain
          .flatMap((chainError) => [chainError?.constraint, chainError?.detail, chainError?.message])
          .filter(Boolean)
          .join(' ');
        const isUniqueViolation = errorChain.some((chainError) => chainError?.code === '23505');
        if (isUniqueViolation && /tenant_schema|tenants?_slug|slug/i.test(errorText)) {
          throw new TRPCError({
            code: 'CONFLICT',
            message: 'Subdomain is already taken. Please try another one.',
          });
        }
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: error.message || 'Failed to register workspace',
        });
      }
    }),

  // Get tenant info for the /setup page heading
  getSetupInfo: authenticatedProcedure
    .query(async ({ ctx }) => {
      const { masterDb } = await import('@/lib/db/master-connection');
      const { tenants } = await import('@/lib/db/master-schema');

      const tenant = await masterDb.query.tenants.findFirst({
        where: eq(tenants.admin_email, ctx.user.email || ''),
      });

      return {
        companyName: tenant?.company_name || 'Your Workspace',
        adminEmail: ctx.user.email || '',
        adminName: ctx.user.user_metadata?.full_name || '',
        slug: tenant?.slug || '',
        status: tenant?.status || 'unknown',
      };
    }),

  // Provision workspace schema on first login (called from /setup page)
  provisionWorkspace: authenticatedProcedure
    .mutation(async ({ ctx }) => {
      const { masterDb } = await import('@/lib/db/master-connection');
      const { tenants } = await import('@/lib/db/master-schema');

      // Find the tenant for this user
      const tenant = await masterDb.query.tenants.findFirst({
        where: eq(tenants.admin_email, ctx.user.email || ''),
      });

      if (!tenant) {
        throw new TRPCError({
          code: 'NOT_FOUND',
          message: 'No workspace found for your account',
        });
      }

      if (tenant.status !== 'pending_setup') {
        // Already provisioned — just return success
        return { 
          success: true, 
          alreadyProvisioned: true,
          slug: tenant.slug 
        };
      }

      // Lock the tenant row to prevent concurrent provisioning
      const { centralDb } = await import('@/lib/db');
      const { sql } = await import('drizzle-orm');
      const locked = await centralDb.execute(
        sql`SELECT id FROM public.tenants WHERE id = ${tenant.id} AND status = 'pending_setup' FOR UPDATE SKIP LOCKED`
      );

      if (locked.length === 0) {
        // Another request is already provisioning
        return { success: true, alreadyProvisioned: true, slug: tenant.slug };
      }

      try {
        const { provisionTenant } = await import('@/lib/tenant/provisioning');
        
        const safeSlug = tenant.slug;

        // Extract firstName/lastName from Supabase user metadata (stored during signup)
        const userMeta = ctx.user.user_metadata || {};
        const fullName = userMeta.full_name || '';
        const nameParts = fullName.split(' ');
        const firstName = nameParts[0] || '';
        const lastName = nameParts.slice(1).join(' ') || '';

        // Provision schema and tables (skipRegistration=true since tenant record already exists)
        await provisionTenant(
          safeSlug,
          tenant.company_name,
          tenant.admin_email!,
          tenant.trial_duration_days || 14,
          ctx.user.id,
          { firstName, lastName },
          undefined, // onProgress
          true, // skipRegistration — tenant record already created during signup
        );

        // Update tenant status from pending_setup → trial
        await masterDb.update(tenants)
          .set({ status: 'trial', updated_at: new Date() })
          .where(eq(tenants.id, tenant.id));

        // Clear resolver cache so new status is picked up immediately
        try {
          const { clearResolverCache } = await import('@/lib/tenant/resolver');
          clearResolverCache();
        } catch {}

        console.log(`[Provision] Workspace ${safeSlug} provisioned successfully for user ${ctx.user.id}`);

        return {
          success: true,
          alreadyProvisioned: false,
          slug: safeSlug,
        };
      } catch (error: any) {
        console.error(`[Provision] Failed to provision workspace:`, error);
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Failed to set up workspace. Please try again.',
        });
      }
    }),

  logout: publicProcedure.mutation(async ({ ctx }) => {
    if (!ctx.supabase) {
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Authentication service unavailable',
      })
    }

    console.log('[AUTH-LOGOUT] Logout procedure executed for user:', ctx.user?.id)

    try {
      // Log the logout activity & sign out from Supabase concurrently
      const activityPromise = ctx.user
        ? (async () => {
            try {
              const { sql: sqlTag } = await import('drizzle-orm');
              const { centralDb } = await import('@/lib/db');
              const userRole = ctx.profile?.role || 'employee';

              const targetUserId = ctx.profile?.id || ctx.user?.id;
              if (!targetUserId) return;

              // If super_admin, log in public schema.
              // Otherwise, scan and find the correct tenant schema to avoid FK violations.
              let activitySchema = 'public';
              if (userRole !== 'super_admin') {
                try {
                  const scanResult = await centralDb.execute(sqlTag`
                    SELECT public.find_profile_across_schemas(${targetUserId}::uuid) as profile;
                  `);
                  const profileJson = scanResult[0]?.profile as any;
                  if (profileJson && profileJson.tenant_schema) {
                    activitySchema = profileJson.tenant_schema;
                  }
                } catch (scanErr) {
                  console.error('[AUTH-LOGOUT] Failed to scan schema for logout activity:', scanErr);
                }
              }

              const description = formatActivityDescription({
                action: 'logout',
                actorRole: userRole,
                actorEmail: ctx.user?.email || '',
                module: 'auth'
              });

              await centralDb.execute(sqlTag`
                INSERT INTO ${sqlTag.raw(activitySchema)}.activities (user_id, activity_type, module, description)
                VALUES (${targetUserId}, 'logout', 'auth', ${description});
              `);
            } catch (err) {
              console.error('[AUTH-LOGOUT] Background activity logging failed:', err);
            }
          })()
        : Promise.resolve();

      const [signOutResult] = await Promise.all([
        ctx.supabase.auth.signOut(),
        activityPromise
      ])

      const { error: signOutError } = signOutResult
      if (signOutError) {
        console.error('[AUTH-LOGOUT] Error signing out from Supabase:', signOutError)
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Failed to sign out from authentication service',
        })
      }

      // Clear session cache and perform comprehensive logout cleanup for this specific user
      const logoutResult = await performLogout(ctx.user?.id)
      if (!logoutResult.success) {
        console.warn('[AUTH-LOGOUT] Session cache cleanup had issues:', logoutResult.error)
        // Don't fail the logout if cache cleanup has issues
      }

      console.log('[AUTH-LOGOUT] Successfully completed logout for user:', ctx.user?.id)
      return { success: true, message: 'Successfully logged out' }

    } catch (error) {
      console.error('[AUTH-LOGOUT] Logout procedure failed:', error)

      // Even if there's an error, try to clear the session cache for this specific user
      await performLogout(ctx.user?.id)

      if (error instanceof TRPCError) {
        throw error
      }

      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Logout failed. Please try again.',
      })
    }
  }),

  logActivity: protectedProcedure
    .input(z.object({ type: z.string() }))
    .mutation(async ({ input, ctx }) => {
      if (!ctx.supabase) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Database service unavailable',
        })
      }

      await ctx.db.insert(activities).values({
        user_id: ctx.profile?.id || ctx.user.id,
        activity_type: input.type as any,
        module: 'auth',
        description: `User ${input.type}`,
      })

      return { success: true }
    }),

  changePassword: protectedProcedure
    .input(changePasswordSchema)
    .mutation(async ({ input, ctx }) => {
      if (!ctx.supabase || !ctx.user) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Authentication service unavailable',
        })
      }

      const email = ctx.user.email
      if (!email) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'User email not available',
        })
      }

      // Verify current password
      const { error: verifyError } = await ctx.supabase.auth.signInWithPassword({
        email,
        password: input.currentPassword,
      })

      if (verifyError) {
        throw new TRPCError({
          code: 'UNAUTHORIZED',
          message: 'Current password is incorrect',
        })
      }

      // Update to new password
      const { data: updateData, error: updateError } = await ctx.supabase.auth.updateUser({
        password: input.newPassword,
      })

      if (updateError) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: updateError.message || 'Failed to update password',
        })
      }

      // Log activity - fire and forget to prevent password change flow from failing if logging fails
      const logPasswordChangeActivity = async () => {
        try {
          await ctx.db.insert(activities).values({
            user_id: ctx.profile?.id || ctx.user.id,
            activity_type: 'profile_update',
            module: 'auth',
            description: formatActivityDescription({
              action: 'update',
              actorRole: ctx.profile?.role || 'employee',
              actorEmail: email,
              module: 'auth'
            }),
          })
        } catch (err) {
          console.error('[AUTH-PASSWORD-CHANGE] Background activity logging failed:', err)
        }
      }
      logPasswordChangeActivity()

      return { success: true, userId: ctx.user.id }
    }),

  setupInitialPassword: protectedProcedure
    .input(z.object({
      newPassword: z.string().min(8, 'Password must be at least 8 characters'),
      confirmPassword: z.string(),
    }))
    .mutation(async ({ input, ctx }) => {
      if (!ctx.supabase || !ctx.user) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Authentication service unavailable',
        })
      }

      if (input.newPassword !== input.confirmPassword) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'New password and confirm password do not match',
        })
      }

      if (input.newPassword === DEFAULT_USER_PASSWORD) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: 'You cannot reuse the default temporary password. Please choose a new password.',
        })
      }

      // Update Supabase auth password and clear must_change_password in user metadata
      const { error: updateError } = await ctx.supabase.auth.updateUser({
        password: input.newPassword,
        data: { must_change_password: false }
      })

      if (updateError) {
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: updateError.message || 'Failed to set up new password',
        })
      }

      // Update must_change_password = false in profiles table.
      // Fail loudly so auth user_metadata and profiles never silently diverge.
      const whereClause = ctx.tenant?.trusted && ctx.tenant.tenantId
        ? and(eq(profiles.id, ctx.user.id), eq(profiles.tenant_id, ctx.tenant.tenantId))
        : eq(profiles.id, ctx.user.id)

      try {
        await ctx.db
          .update(profiles)
          .set({
            must_change_password: false,
            updated_at: new Date()
          })
          .where(whereClause)
      } catch (dbErr) {
        console.error('[SetupInitialPassword] Failed to update profile flag:', dbErr)
        // Best-effort revert metadata flag so state stays consistent for retry
        try {
          await ctx.supabase.auth.updateUser({
            data: { must_change_password: true }
          })
        } catch (revertErr) {
          console.error('[SetupInitialPassword] Failed to revert metadata flag:', revertErr)
        }
        throw new TRPCError({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Failed to finalize password setup. Please try again.',
        })
      }

      // Invalidate both session and proxy profile caches immediately
      invalidateUserSession(ctx.user.id)
      invalidateProxyProfileCache(ctx.user.id)

      // Log activity
      const logActivity = async () => {
        try {
          await ctx.db.insert(activities).values({
            user_id: ctx.profile?.id || ctx.user.id,
            activity_type: 'profile_update',
            module: 'auth',
            description: formatActivityDescription({
              action: 'update',
              actorRole: ctx.profile?.role || 'employee',
              actorEmail: ctx.user.email || '',
              module: 'auth',
              changedFields: [{ name: 'Password', value: 'Initial password setup completed' }]
            }),
          })
        } catch (err) {
          console.error('[SetupInitialPassword] Logging error:', err)
        }
      }
      logActivity()

      return { success: true, message: 'Password setup completed successfully' }
    }),
})
