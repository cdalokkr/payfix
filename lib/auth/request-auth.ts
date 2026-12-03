import { cache } from 'react'
import { eq } from 'drizzle-orm'
import { createServerSupabaseClient } from '@/lib/supabase/server'
import { db } from '@/lib/db'
import { profiles } from '@/lib/db/schema'
import { runWithRequestHeaders } from '@/lib/tenant/with-context'

/**
 * Request-scoped deduplicated auth + tenant profile loader.
 *
 * React `cache()` ensures Layout and Page components within the same RSC
 * render pass share a single `supabase.auth.getUser()` and `profiles` query.
 */
export const getRequestAuthProfile = cache(async () => {
  const supabase = await createServerSupabaseClient()
  const { data } = await supabase.auth.getUser()
  const user = data?.user ?? null

  if (!user) {
    return { user: null, profile: null }
  }

  const profile = await runWithRequestHeaders(async () => {
    return db.query.profiles.findFirst({
      where: eq(profiles.id, user.id),
    })
  })

  return {
    user,
    profile: (profile ?? null) as any,
  }
})
