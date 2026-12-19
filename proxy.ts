// ============================================
// proxy.ts (Root level) - Next.js 16 Proxy
// Enhanced with security features for Phase 7
// ============================================
import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { resolveTenant, type TenantMetadata } from '@/lib/tenant/resolver'

import { validateRequest, addSecurityHeaders } from '@/lib/proxy/security'
import {
    TENANT_HEALTH_PROBE_TOKEN_HEADER,
    hasValidTenantHealthProbeToken,
    isTenantHealthDiagnosticPath,
    isTenantHealthOperator,
} from '@/lib/auth/tenant-health-policy'
import {
    getCachedProxyProfile,
    setCachedProxyProfile,
    invalidateProxyProfileCache,
} from '@/lib/auth/proxy-cache'

// ============================================
// Role to Dashboard Path Mapping
// Maps DB role values to their correct URL paths.
// NOTE: 'super_admin' maps to /superadmin (no underscore in URL).
// ============================================
function roleToDashboardPath(role: string): string {
    switch (role) {
        case 'super_admin': return '/superadmin'
        case 'admin':       return '/admin'
        case 'moderator':   return '/moderator'
        case 'employee':    return '/employee'
        default:            return '/admin'
    }
}

const PROXY_PROFILE_CACHE_TTL = 5 * 60 * 1000; // 5 minutes cache to eliminate 1.5s cross-schema RPC re-query during navigation

// ============================================
// Main Proxy Function
// ============================================
export async function proxy(request: NextRequest) {
    const pathname = request.nextUrl.pathname
    const isTenantHealthDiagnostic = isTenantHealthDiagnosticPath(pathname)
    const isTrustedTenantHealthProbe =
        isTenantHealthDiagnostic && hasValidTenantHealthProbeToken(request)
    const hostname = request.headers.get('host') || ''
    const url = request.nextUrl.clone()

    // 1. Resolve Tenant from Hostname or Fallbacks (Query Param / Cookie) for testing environments
    const queryTenant = request.nextUrl.searchParams.get('tenant');
    const cookieTenant = request.cookies.get('tenant_fallback')?.value;

    // Handle explicit tenant clearing
    if (queryTenant === 'none') {
        const cleanUrl = new URL(request.url);
        cleanUrl.searchParams.delete('tenant');
        const response = NextResponse.redirect(cleanUrl);
        response.cookies.delete('tenant_fallback');
        return response;
    }

    let tenant: TenantMetadata | null = null;
    let resolvedViaFallback = false;

    // OPTIMIZATION: Check tenant_fallback cookie FIRST before hostname resolution.
    // This avoids resolving "primary" just to immediately override it.
    // The cookie is set when a user's profile is discovered in their actual tenant.
    const preferredSlug = queryTenant || cookieTenant;
    if (preferredSlug && preferredSlug !== 'primary') {
        tenant = await resolveTenant(preferredSlug);
        if (tenant) {
            resolvedViaFallback = true;
            if (process.env.NODE_ENV === 'development') {
                console.log(`[PROXY-TENANT] Resolved tenant via preferred fallback (${queryTenant ? 'query param' : 'cookie'}): ${preferredSlug} → ${tenant.tenant_schema}`);
            }
        }
    }

    // Only resolve from hostname if no preferred fallback slug was resolved
    if (!tenant) {
        tenant = await resolveTenant(hostname);
    }

    // Redirect to clean URL if tenant was passed via query parameter to prevent URL cluttering
    // and persist the tenant choice in a cookie for subsequent requests
    if (queryTenant && tenant && tenant.slug === queryTenant) {
        const cleanUrl = new URL(request.url);
        cleanUrl.searchParams.delete('tenant');
        const response = NextResponse.redirect(cleanUrl);
        response.cookies.set('tenant_fallback', tenant.slug, {
            path: '/',
            maxAge: 60 * 60 * 24 * 7, // 1 week
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
        });
        return response;
    }

    
    // Redirect if tenant not found but trying to access subdomains
    const mainDomain = (process.env.NEXT_PUBLIC_MAIN_DOMAIN || 'niyamo.auravics.com').toLowerCase();
    const hostWithoutPort = hostname.split(':')[0].toLowerCase();
    const isMainDomain = 
        hostWithoutPort === mainDomain || 
        hostWithoutPort === `www.${mainDomain}` || 
        hostWithoutPort.endsWith('.vercel.app') ||
        hostWithoutPort === 'localhost' ||
        hostWithoutPort === '127.0.0.1';
    
    if (!tenant && !isMainDomain) {
        return new NextResponse('Workspace Not Found', { status: 404 });
    }

    // 2. Gatekeeper: Expiry and Suspension Check
    if (tenant) {
        const isExpiredPage = pathname === '/license-expired';
        
        const isSuspended = tenant.status === 'suspended' || tenant.status === 'cancelled';
        let isLicenseExpired = false;
        
        if (tenant.license_expires_at) {
            const expiryTime = new Date(tenant.license_expires_at).getTime();
            if (Date.now() > expiryTime) {
                isLicenseExpired = true;
            }
        } else if (tenant.status === 'trial') {
            const trialExpiry = new Date(tenant.trial_start);
            trialExpiry.setDate(trialExpiry.getDate() + tenant.trial_duration_days);
            if (Date.now() > trialExpiry.getTime()) {
                isLicenseExpired = true;
            }
        }

        if (isSuspended || isLicenseExpired) {
            if (!isExpiredPage && !pathname.startsWith('/api/')) {
                const expiredUrl = new URL('/license-expired', request.url);
                return NextResponse.redirect(expiredUrl);
            }
        } else {
            // Redirect away from /license-expired if active
            if (isExpiredPage) {
                const homeUrl = new URL('/', request.url);
                return NextResponse.redirect(homeUrl);
            }
        }
    }

    // 3. Dynamic Manifest Rewrite
    if (pathname === '/manifest.json' && tenant) {
        url.pathname = '/api/manifest';
        url.searchParams.set('tenant', tenant.slug);
        return NextResponse.rewrite(url);
    }

    // ============================================
    // 1. Request Validation
    // ============================================
    const validation = validateRequest(request)
    if (!validation.valid) {
        console.warn(`[SECURITY] Blocked request: ${validation.reason}`)
        return new NextResponse(
            JSON.stringify({ error: 'Bad Request', message: validation.reason }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
        )
    }

    // ============================================
    // 2. CSRF Protection for mutations
    // ============================================
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
        const origin = request.headers.get('origin')
        const host = request.headers.get('host')

        if (origin && host) {
            try {
                const originHost = new URL(origin).host
                if (originHost !== host && process.env.NODE_ENV === 'production') {
                    console.warn(`[SECURITY] Origin mismatch: ${origin} vs ${host}`)
                    return new NextResponse(
                        JSON.stringify({ error: 'Forbidden', message: 'Invalid origin' }),
                        { status: 403, headers: { 'Content-Type': 'application/json' } }
                    )
                }
            } catch {
                // Invalid origin URL, block in production
                if (process.env.NODE_ENV === 'production') {
                    return new NextResponse(
                        JSON.stringify({ error: 'Forbidden', message: 'Invalid origin' }),
                        { status: 403, headers: { 'Content-Type': 'application/json' } }
                    )
                }
            }
        }
    }

    // ============================================
    // 4. Authentication & Authorization
    // ============================================
    // Anti-spoofing: Strip incoming request headers
    const requestHeaders = new Headers(request.headers)
    requestHeaders.delete('x-user-id')
    requestHeaders.delete('x-user-email')
    requestHeaders.delete('x-user-profile')
    requestHeaders.delete('x-user-metadata')

    // Strip incoming client-side tenant headers to prevent header injection
    requestHeaders.delete('x-tenant-id')
    requestHeaders.delete('x-tenant-slug')
    requestHeaders.delete('x-tenant-db-url')
    requestHeaders.delete('x-tenant-schema')
    requestHeaders.delete('x-tenant-brand')
    requestHeaders.delete('x-tenant-logo')
    requestHeaders.delete('x-tenant-theme')
    requestHeaders.delete('x-tenant-license-expires-at')
    requestHeaders.delete(TENANT_HEALTH_PROBE_TOKEN_HEADER)

    // Only forward a probe token after this proxy has validated it. This
    // keeps the handler's defense-in-depth check effective without exposing
    // the token in the response or trusting a caller-controlled marker.
    if (isTrustedTenantHealthProbe) {
        requestHeaders.set(
            TENANT_HEALTH_PROBE_TOKEN_HEADER,
            request.headers.get(TENANT_HEALTH_PROBE_TOKEN_HEADER) || '',
        )
    }

    if (tenant) {
        requestHeaders.set('x-tenant-id', tenant.id);
        requestHeaders.set('x-tenant-slug', tenant.slug);
        requestHeaders.set('x-tenant-db-url', tenant.database_url || '');
        requestHeaders.set('x-tenant-schema', tenant.tenant_schema || '');
        requestHeaders.set('x-tenant-brand', tenant.branding?.app_name || tenant.company_name);
        requestHeaders.set('x-tenant-logo', tenant.branding?.logo_url || '');
        requestHeaders.set('x-tenant-license-expires-at', tenant.license_expires_at ? new Date(tenant.license_expires_at).toISOString() : '');
        requestHeaders.set('x-tenant-theme', JSON.stringify({
            primary: tenant.branding?.primary_color || '#4f46e5',
            secondary: tenant.branding?.secondary_color || '#0f172a',
            logo: tenant.branding?.logo_url || '/logo.png'
        }));
    }

    let response = NextResponse.next({
        request: { headers: requestHeaders },
    })

    const supabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
            auth: {
                autoRefreshToken: true,
                persistSession: false,
                detectSessionInUrl: false,
            },
            cookies: {
                getAll() {
                    return request.cookies.getAll()
                },
                setAll(cookiesToSet) {
                    cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
                    response = NextResponse.next({
                        request: { headers: requestHeaders },
                    })
                    cookiesToSet.forEach(({ name, value, options }) =>
                        response.cookies.set(name, value, {
                            ...options,
                            // Enhanced cookie security
                            secure: process.env.NODE_ENV === 'production',
                            httpOnly: true,
                            sameSite: 'lax',
                        })
                    )
                },
            },
        }
    )

    // Helper to perform redirects while preserving session cookies
    const redirectWithCookies = (url: string | URL) => {
        const redirectResponse = NextResponse.redirect(new URL(url, request.url))
        response.cookies.getAll().forEach(cookie => {
            redirectResponse.cookies.set(cookie.name, cookie.value, {
                path: cookie.path,
                domain: cookie.domain,
                maxAge: cookie.maxAge,
                expires: cookie.expires,
                secure: cookie.secure,
                httpOnly: cookie.httpOnly,
                sameSite: cookie.sameSite,
            })
        })
        return redirectResponse
    }

    // Protected routes based on role prefixes
    const isSuperAdminRoute = pathname.startsWith('/superadmin')
    const isAdminRoute = pathname.startsWith('/admin')
    const isModeratorRoute = pathname.startsWith('/moderator')
    const isEmployeeRoute = pathname.startsWith('/employee')
    const isSetupRoute = pathname === '/setup'
    const isSetupPasswordRoute = pathname === '/setup-password'
    const isProtectedRoute = isSuperAdminRoute || isAdminRoute || isModeratorRoute || isEmployeeRoute || isSetupRoute
    const isMobileRoute = pathname.startsWith('/mobile')

    const isLoginRoute = pathname === '/login'
    const isDeactiveAccountRoute = pathname === '/deactive-account'

    // After workspace provisioning, /admin?setup_done=1 signals the proxy to:
    // 1. Force-refresh tenant from DB (which now has status: trial)
    // 2. Redirect to clean /admin URL
    const setupDone = request.nextUrl.searchParams.get('setup_done');
    if (setupDone === '1') {
        console.log('[PROXY-SETUP] Post-provisioning redirect detected — refreshing tenant');
        // Force re-resolve tenant from DB (bypass any stale cache)
        if (tenant) {
            const freshTenant = await resolveTenant(tenant.slug, true);
            if (freshTenant) {
                tenant = freshTenant;
            }
        }
        const cleanUrl = new URL(request.url);
        cleanUrl.searchParams.delete('setup_done');
        return NextResponse.redirect(cleanUrl);
    }

    let user: any = null
    let profile: any = null

    // Skip auth resolution for unauthenticated requests, public auth POST endpoints, or manifest/static assets.
    const hasAuthCookies = request.cookies.getAll().some(cookie => cookie.name.includes('-auth-token'))
    const isLoginOrSignupPost = (pathname.includes('auth.login') || pathname.includes('auth.registerTenant')) && request.method === 'POST';
    const isPublicStaticOrManifest = pathname === '/api/manifest' || pathname === '/manifest.json' || pathname === '/api/attendance/prewarm' || pathname.startsWith('/icons/') || pathname.startsWith('/_next/');

    if (!hasAuthCookies || isLoginOrSignupPost || isPublicStaticOrManifest) {
        user = null
        profile = null
    } else {
        const tStart = performance.now()
        let authData: { user: any } | null = null
        try {
            const { data, error: authError } = await supabase.auth.getUser()
            if (authError) {
                // If refresh token is missing or rotated, clear stale session gracefully without noisy stack trace
                if (authError.message?.includes('Refresh Token') || (authError as any).code === 'refresh_token_not_found') {
                    authData = null
                }
            } else {
                authData = data
            }
        } catch (err) {
            console.error('[PROXY-AUTH] Error fetching user session:', err)
        }
        user = authData?.user || null

        if (user) {
            // Check in-memory cache first to avoid 1.5-2s repeated cross-schema queries.
            // If user_metadata explicitly cleared must_change_password while cached profile
            // still has it true, bypass cache so we re-read the updated DB row immediately.
            const cached = getCachedProxyProfile(user.id);
            const staleMustChangeFlag = Boolean(
                cached?.profile?.must_change_password &&
                user.user_metadata?.must_change_password === false
            );
            if (cached && !staleMustChangeFlag) {
                profile = cached.profile;
                if (cached.tenant) {
                    tenant = cached.tenant;
                    requestHeaders.set('x-tenant-id', cached.tenant.id);
                    requestHeaders.set('x-tenant-slug', cached.tenant.slug);
                    requestHeaders.set('x-tenant-db-url', cached.tenant.database_url || '');
                    requestHeaders.set('x-tenant-schema', cached.tenant.tenant_schema || '');
                    requestHeaders.set('x-tenant-brand', cached.tenant.branding?.app_name || cached.tenant.company_name);
                    requestHeaders.set('x-tenant-logo', cached.tenant.branding?.logo_url || '');
                    requestHeaders.set('x-tenant-license-expires-at', cached.tenant.license_expires_at ? new Date(cached.tenant.license_expires_at).toISOString() : '');
                    requestHeaders.set('x-tenant-theme', JSON.stringify({
                        primary: cached.tenant.branding?.primary_color || '#4f46e5',
                        secondary: cached.tenant.branding?.secondary_color || '#0f172a',
                        logo: cached.tenant.branding?.logo_url || '/logo.png'
                    }));
                }
                if (process.env.NODE_ENV === 'development') {
                    console.log(`[PROXY-AUTH] ⚡ Profile cache hit for user ${user.id} in ${(performance.now() - tStart).toFixed(2)}ms`);
                }
            } else {
                // Fetch full profile (including designation) dynamically from tenant schema or public fallback
                let dbProfile: any = null;

                // 1. FAST-PATH: If navigating to a superadmin route, check public.profiles FIRST
                if (isSuperAdminRoute) {
                    const { data: publicProfile } = await supabase
                        .from('profiles')
                        .select('*, designation:designations(*)')
                        .eq('id', user.id)
                        .maybeSingle();

                    if (publicProfile?.role === 'super_admin') {
                        dbProfile = publicProfile;
                        if (process.env.NODE_ENV === 'development') {
                            console.log(`[PROXY-AUTH] ⚡ Super Admin fast-path resolved via public.profiles for user: ${user.id}`);
                        }
                    }
                }

                // 2. Check tenant-specific schema FIRST if tenant context exists
                if (!dbProfile && tenant && tenant.tenant_schema) {
                    const { data: rpcData, error: rpcError } = await supabase.rpc('get_profile_from_schema', {
                        schema_name: tenant.tenant_schema,
                        user_id: user.id
                    });
                    if (!rpcError && rpcData) {
                        dbProfile = rpcData;
                        if (process.env.NODE_ENV === 'development') {
                            console.log(`[PROXY-AUTH] Profile resolved via tenant schema (${tenant.tenant_schema}) for user: ${user.id}`);
                        }
                    } else if (rpcError) {
                        console.error('[PROXY-RPC] Error calling get_profile_from_schema:', rpcError);
                    }
                }

                // 3. Cross-schema scan fallback: If profile not found in current tenant schema,
                // scan ALL active tenant schemas in a single DB round-trip via RPC.
                if (!dbProfile) {
                    const { data: scanResult, error: scanError } = await supabase.rpc('find_profile_across_schemas', {
                        target_user_id: user.id
                    });

                    if (!scanError && scanResult) {
                        dbProfile = scanResult;
                        if (process.env.NODE_ENV === 'development') {
                            console.log(`[PROXY-AUTH] Cross-schema scan found profile in: ${scanResult.tenant_schema} (slug: ${scanResult.tenant_slug})`);
                        }

                        // CRITICAL: Override tenant context to the user's actual workspace.
                        if (scanResult.tenant_slug && scanResult.tenant_slug !== tenant?.slug) {
                            const discoveredTenant = await resolveTenant(scanResult.tenant_slug);
                            if (discoveredTenant) {
                                tenant = discoveredTenant;
                                // Update request headers so downstream tRPC handlers use correct tenant
                                requestHeaders.set('x-tenant-id', discoveredTenant.id);
                                requestHeaders.set('x-tenant-slug', discoveredTenant.slug);
                                requestHeaders.set('x-tenant-db-url', discoveredTenant.database_url || '');
                                requestHeaders.set('x-tenant-schema', discoveredTenant.tenant_schema || '');
                                requestHeaders.set('x-tenant-brand', discoveredTenant.branding?.app_name || discoveredTenant.company_name);
                                requestHeaders.set('x-tenant-logo', discoveredTenant.branding?.logo_url || '');
                                requestHeaders.set('x-tenant-license-expires-at', discoveredTenant.license_expires_at ? new Date(discoveredTenant.license_expires_at).toISOString() : '');
                                requestHeaders.set('x-tenant-theme', JSON.stringify({
                                    primary: discoveredTenant.branding?.primary_color || '#4f46e5',
                                    secondary: discoveredTenant.branding?.secondary_color || '#0f172a',
                                    logo: discoveredTenant.branding?.logo_url || '/logo.png'
                                }));
                                if (process.env.NODE_ENV === 'development') {
                                    console.log(`[PROXY-TENANT] Switched tenant context: primary → ${discoveredTenant.slug} (${discoveredTenant.tenant_schema}) for user ${user.id}`);
                                }
                            }
                        }
                    } else if (scanError) {
                        console.error('[PROXY-AUTH] Cross-schema scan RPC error:', scanError);
                    }
                }

                // 4. Check public.profiles fallback (for platform-wide super_admin who has no tenant profile)
                if (!dbProfile && !isSuperAdminRoute) {
                    const { data: publicProfile } = await supabase
                        .from('profiles')
                        .select('*, designation:designations(*)')
                        .eq('id', user.id)
                        .maybeSingle();

                    if (publicProfile?.role === 'super_admin') {
                        dbProfile = publicProfile;
                        if (process.env.NODE_ENV === 'development') {
                            console.log(`[PROXY-AUTH] Super Admin resolved via public.profiles for user: ${user.id}`);
                        }
                    }
                }

                profile = profile || (dbProfile ? {
                    ...dbProfile,
                    designation: Array.isArray(dbProfile.designation)
                        ? dbProfile.designation[0] || null
                        : dbProfile.designation
                } : null)

                if (profile) {
                    setCachedProxyProfile(user.id, {
                        profile,
                        tenant,
                    }, PROXY_PROFILE_CACHE_TTL);
                }

                if (process.env.NODE_ENV === 'development') {
                    console.log(`[PROXY-AUTH] Fresh profile resolution for user ${user.id} took ${(performance.now() - tStart).toFixed(2)}ms`)
                }
            }
        }
    }

    if (user) {
        requestHeaders.set('x-user-id', user.id)
        requestHeaders.set('x-user-email', user.email || '')
        if (user.user_metadata) {
            requestHeaders.set('x-user-metadata', JSON.stringify(user.user_metadata))
        }
        if (profile) {
            requestHeaders.set('x-user-profile', JSON.stringify(profile))
        }

        const oldResponse = response
        response = NextResponse.next({
            request: { headers: requestHeaders },
        })
        oldResponse.cookies.getAll().forEach(cookie => {
            response.cookies.set(cookie.name, cookie.value, {
                path: cookie.path,
                domain: cookie.domain,
                maxAge: cookie.maxAge,
                expires: cookie.expires,
                secure: cookie.secure,
                httpOnly: cookie.httpOnly,
                sameSite: cookie.sameSite,
            })
        })

        // Manage tenant_fallback cookie based on user's actual workspace:
        // - On logout: delete it for clean re-login
        // - On cross-schema discovered profile: set cookie to the discovered tenant
        // - On stale cookie (user's profile is NOT in the tenant the cookie points to): delete it
        //   Stale detection: if cookie says 'testname' but tenant resolved to something else
        //   (tenant.slug !== cookieTenant), the profile was found elsewhere via cross-schema scan
        if (pathname.includes('auth.logout')) {
            if (user?.id) {
                invalidateProxyProfileCache(user.id);
            }
            response.cookies.delete('tenant_fallback');
        } else if (profile?.tenant_slug && profile.tenant_slug !== 'primary') {
            response.cookies.set('tenant_fallback', profile.tenant_slug, {
                path: '/',
                maxAge: 60 * 60 * 24 * 7, // 1 week
                secure: process.env.NODE_ENV === 'production',
                sameSite: 'lax',
            });
        } else if (cookieTenant && cookieTenant !== 'primary' && tenant?.slug !== cookieTenant) {
            // User belongs to primary but stale tenant_fallback exists from a different session.
            // tenant.slug !== cookieTenant proves the cookie override didn't match the user's actual workspace.
            // Clear it so future requests don't override to the wrong tenant.
            response.cookies.delete('tenant_fallback');
        }
    }

    // Tenant diagnostics are not public health checks. Return an API response
    // rather than redirecting a browser request to the login page.
    if (
        isTenantHealthDiagnostic &&
        !isTrustedTenantHealthProbe &&
        !isTenantHealthOperator(profile)
    ) {
        return new NextResponse(
            JSON.stringify({ error: user ? 'Forbidden' : 'Unauthorized' }),
            {
                status: user ? 403 : 401,
                headers: {
                    'Content-Type': 'application/json',
                    'Cache-Control': 'no-store',
                },
            },
        )
    }

    // Redirect to login if not authenticated on a protected or setup-password route
    if (!user && (isProtectedRoute || isSetupPasswordRoute)) {
        return redirectWithCookies('/login')
    }

    // Strict first-login password setup gate:
    // Until must_change_password is cleared in BOTH auth user_metadata and profile,
    // users cannot access any dashboard (/admin, /moderator, /employee, /superadmin, /mobile, /setup).
    const mustChangePassword = Boolean(
        user?.user_metadata?.must_change_password || profile?.must_change_password
    )

    if (user && mustChangePassword) {
        if (profile?.status === 'deactive') {
            if (!isDeactiveAccountRoute) {
                return redirectWithCookies('/deactive-account')
            }
            return addSecurityHeaders(response, request)
        }
        if (isLoginRoute || isProtectedRoute || isMobileRoute) {
            return redirectWithCookies('/setup-password')
        }
        if (isSetupPasswordRoute) {
            return addSecurityHeaders(response, request)
        }
    }

    if (user && !mustChangePassword && isSetupPasswordRoute) {
        if (!profile) {
            return redirectWithCookies('/login')
        }
        if (profile.role === 'employee') {
            const userAgent = request.headers.get('user-agent') || ''
            const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|mobile/i.test(userAgent)
            const isStandalonePwa = request.cookies.get('pwa_standalone')?.value === 'true'
            const paramDesktop = request.nextUrl.searchParams.get('desktop')
            const cookieDesktop = request.cookies.get('desktop_mode')?.value
            const wantsDesktop = !isStandalonePwa && (paramDesktop === 'true' || (paramDesktop !== 'false' && cookieDesktop === 'true'))
            if (isMobile && !wantsDesktop) {
                return redirectWithCookies('/mobile')
            }
            return redirectWithCookies('/employee')
        }
        if (profile.role === 'moderator' && request.cookies.get('pwa_standalone')?.value === 'true') {
            return redirectWithCookies('/mobile')
        }
        return redirectWithCookies(roleToDashboardPath(profile.role))
    }

    // Redirect authenticated users from login page to their dashboard
    if (user && isLoginRoute) {
        // Guard: If user has no profile, check if they have a pending_setup tenant
        if (!profile) {
            // Check if this user has a pending_setup tenant to redirect to /setup
            if (tenant && tenant.status === 'pending_setup') {
                console.log(`[PROXY-AUTH] User ${user.id} has pending_setup tenant ${tenant.slug} — redirecting to /setup`)
                return redirectWithCookies('/setup')
            }
            console.warn(`[PROXY-AUTH] Authenticated user ${user.id} has no profile — staying on login page to prevent redirect loop`)
            return addSecurityHeaders(response, request)
        }

        if (profile?.role === 'super_admin') {
            return redirectWithCookies('/superadmin')
        } else if (profile?.role === 'admin') {
            return redirectWithCookies('/admin')
        } else if (profile?.role === 'moderator') {
            const isStandalonePwa = request.cookies.get('pwa_standalone')?.value === 'true'
            if (isStandalonePwa) {
                return redirectWithCookies('/mobile')
            }
            return redirectWithCookies('/moderator')
        } else if (profile?.role === 'employee') {
            const userAgent = request.headers.get('user-agent') || ''
            const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|mobile/i.test(userAgent)
            const isStandalonePwa = request.cookies.get('pwa_standalone')?.value === 'true'
            const paramDesktop = request.nextUrl.searchParams.get('desktop')
            const cookieDesktop = request.cookies.get('desktop_mode')?.value
            const wantsDesktop = !isStandalonePwa && (paramDesktop === 'true' || (paramDesktop !== 'false' && cookieDesktop === 'true'))

            if (isMobile && !wantsDesktop) {
                return redirectWithCookies('/mobile')
            }
            return redirectWithCookies('/employee')
        } else {
            // Fallback to admin dashboard for unknown roles
            return redirectWithCookies('/admin')
        }
    }

    // ============================================
    // Mobile Device Detection for Employee & Moderator Routes
    // ============================================
    if (user && (isEmployeeRoute || isModeratorRoute)) {
        const paramDesktop = request.nextUrl.searchParams.get('desktop')
        const cookieDesktop = request.cookies.get('desktop_mode')?.value
        const isStandalonePwa = request.cookies.get('pwa_standalone')?.value === 'true'

        // Wants desktop if param is explicitly 'true' or (param is not 'false' and cookie is 'true'), BUT only if NOT in PWA standalone mode
        const wantsDesktop = !isStandalonePwa && (paramDesktop === 'true' || (paramDesktop !== 'false' && cookieDesktop === 'true'))

        if (!wantsDesktop) {
            // Detect mobile devices via User-Agent
            const userAgent = request.headers.get('user-agent') || ''
            const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|mobile/i.test(userAgent)

            // Redirect mobile users to /mobile, preserving search parameters
            if (isMobile && !pathname.startsWith('/mobile')) {
                // Employee is always redirected to mobile layout on mobile screens
                // Moderator is ONLY redirected to mobile layout if launching the standalone PWA
                const shouldRedirect = isEmployeeRoute || (isModeratorRoute && isStandalonePwa)

                if (shouldRedirect) {
                    const searchParams = request.nextUrl.search ? request.nextUrl.search : ''
                    const mobileUrl = new URL('/mobile' + searchParams, request.url)
                    console.log(`[PROXY-MOBILE] Redirecting mobile user (${user.id}) from ${pathname} to ${mobileUrl.pathname}${searchParams} (PWA standalone: ${isStandalonePwa})`)
                    return redirectWithCookies(mobileUrl)
                } else if (isModeratorRoute) {
                    console.log(`[PROXY-MOBILE] Moderator (${user.id}) on mobile browser, allowing full desktop backoffice access at ${pathname} (wantsDesktop: ${wantsDesktop})`)
                }
            }
        }
    }

    // Also handle /mobile route auth and role-based redirects
    if (!user && isMobileRoute) {
        console.warn(`[PROXY-AUTH] Redirecting unauthenticated request on mobile route ${pathname} to /login`)
        return redirectWithCookies('/login')
    }

    if (user && isMobileRoute) {
        if (!profile) {
            console.warn(`[PROXY-AUTH] Redirecting to /login because no profile was found for authenticated user: ${user.id}`)
            return redirectWithCookies('/login')
        }

        // Moderator is redirected to /moderator if they are accessing /mobile from a browser (not standalone PWA)
        if (profile.role === 'moderator') {
            const isStandalonePwa = request.cookies.get('pwa_standalone')?.value === 'true'
            if (!isStandalonePwa) {
                console.log(`[PROXY-MOBILE] Moderator (${user.id}) on mobile browser accessing mobile route ${pathname}, redirecting to /moderator for backoffice access`)
                return redirectWithCookies('/moderator')
            }
        } else if (profile.role !== 'employee') {
            // Other roles (like admin/super_admin) are not allowed on /mobile, redirect to their home
            console.log(`[PROXY-MOBILE] Non-mobile role ${profile.role} accessing mobile route ${pathname}, redirecting to ${roleToDashboardPath(profile.role)}`)
            return redirectWithCookies(roleToDashboardPath(profile.role))
        }
    }

    // Status and Role-based access control for authenticated users
    if (user && (isProtectedRoute || isDeactiveAccountRoute)) {
        // /setup route is special — allowed for authenticated users with pending_setup tenant, even without a profile
        if (isSetupRoute) {
            if (tenant && tenant.status === 'pending_setup') {
                if (profile?.role === 'super_admin') {
                    return redirectWithCookies('/superadmin')
                }
                // User is on /setup with a pending_setup tenant — allow access
                return addSecurityHeaders(response, request)
            } else {
                // Tenant already provisioned — redirect to dashboard
                const dashPath = profile ? roleToDashboardPath(profile.role) : '/login'
                return redirectWithCookies(dashPath)
            }
        }

        // For dashboard routes: if tenant is pending_setup, redirect to /setup (unless user is super_admin)
        if (tenant && tenant.status === 'pending_setup' && !isSetupRoute && profile?.role !== 'super_admin') {
            console.log(`[PROXY-AUTH] Tenant ${tenant.slug} is pending_setup — redirecting to /setup`)
            return redirectWithCookies('/setup')
        }

        if (!profile) {
            console.warn(`[PROXY-AUTH] Redirecting to /login because no profile was found for authenticated user: ${user.id}`)
            return redirectWithCookies('/login')
        }

        // Redirect deactive users to /deactive-account
        if (profile.status === 'deactive' && !isDeactiveAccountRoute) {
            console.warn(`[PROXY-AUTH] Redirecting deactive user (${user.id}) to /deactive-account`)
            return redirectWithCookies('/deactive-account')
        }

        // Redirect active users away from /deactive-account
        if (profile.status === 'active' && isDeactiveAccountRoute) {
            console.log(`[PROXY-AUTH] Redirecting active user (${user.id}) away from /deactive-account`)
            return redirectWithCookies('/')
        }

        if (isSuperAdminRoute && profile.role !== 'super_admin') {
            console.warn(`[PROXY-AUTH] Super Admin route access denied for role ${profile.role}. Redirecting to ${roleToDashboardPath(profile.role)}`)
            return redirectWithCookies(roleToDashboardPath(profile.role))
        }

        if (isAdminRoute && profile.role !== 'admin' && profile.role !== 'super_admin') {
            console.warn(`[PROXY-AUTH] Admin route access denied for role ${profile.role}. Redirecting to ${roleToDashboardPath(profile.role)}`)
            return redirectWithCookies(roleToDashboardPath(profile.role))
        }

        if (isModeratorRoute && profile.role !== 'moderator' && profile.role !== 'admin' && profile.role !== 'super_admin') {
            console.warn(`[PROXY-AUTH] Moderator route access denied for role ${profile.role}. Redirecting to ${roleToDashboardPath(profile.role)}`)
            return redirectWithCookies(roleToDashboardPath(profile.role))
        }

        if (isEmployeeRoute && profile.role !== 'employee' && profile.role !== 'moderator' && profile.role !== 'admin' && profile.role !== 'super_admin') {
            console.warn(`[PROXY-AUTH] Employee route access denied for role ${profile.role}. Redirecting to ${roleToDashboardPath(profile.role)}`)
            return redirectWithCookies(roleToDashboardPath(profile.role))
        }
    }

    if (tenant && response) {
        response.headers.set('x-tenant-id', tenant.id);
        response.headers.set('x-tenant-slug', tenant.slug);
        response.headers.set('x-tenant-brand', tenant.branding?.app_name || tenant.company_name);
        response.headers.set('x-tenant-logo', tenant.branding?.logo_url || '');
    }

    // ============================================
    // 5. Add Security Headers
    // ============================================
    return addSecurityHeaders(response, request)
}

export const config = {
    matcher: [
        '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
    ],
}
