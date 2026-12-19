// ============================================
// Shared in-memory proxy profile cache
// Uses globalThis so proxy.ts and API/tRPC route handlers
// share the same cache map within a Node.js process.
// ============================================

export interface CachedProxyProfile<TProfile = any, TTenant = any> {
  profile: TProfile
  tenant: TTenant | null
  expiresAt: number
}

const GLOBAL_CACHE_KEY = '__payfixProxyProfileCache'

type GlobalWithProxyCache = typeof globalThis & {
  [GLOBAL_CACHE_KEY]?: Map<string, CachedProxyProfile>
}

function getCacheMap(): Map<string, CachedProxyProfile> {
  const g = globalThis as GlobalWithProxyCache
  if (!g[GLOBAL_CACHE_KEY]) {
    g[GLOBAL_CACHE_KEY] = new Map<string, CachedProxyProfile>()
  }
  return g[GLOBAL_CACHE_KEY]!
}

export function getCachedProxyProfile(userId: string): CachedProxyProfile | undefined {
  const cache = getCacheMap()
  const entry = cache.get(userId)
  if (!entry) return undefined
  if (Date.now() >= entry.expiresAt) {
    cache.delete(userId)
    return undefined
  }
  return entry
}

export function setCachedProxyProfile(
  userId: string,
  entry: Omit<CachedProxyProfile, 'expiresAt'>,
  ttlMs: number,
): void {
  const cache = getCacheMap()
  cache.set(userId, {
    ...entry,
    expiresAt: Date.now() + ttlMs,
  })
}

export function invalidateProxyProfileCache(userId?: string): void {
  if (!userId) return
  getCacheMap().delete(userId)
}
