import type postgres from 'postgres';

/**
 * Shared postgres.js pool options for serverless / Supavisor compatibility.
 *
 * - `prepare: false` and `max_pipeline: 1` prevent Supavisor transaction-mode
 *   deadlocks caused by postgres@4.2.0 wire pipelining (`max_pipeline` defaults to 100).
 * - `query_timeout: 20` ensures stalled network/pooler sockets reject cleanly
 *   well before Vercel's 60s function limit.
 */
export function buildPostgresPoolOptions(
    overrides: postgres.Options<Record<string, postgres.PostgresType>> = {},
): postgres.Options<Record<string, postgres.PostgresType>> {
    return {
        prepare: false,
        max_pipeline: 1,
        idle_timeout: process.env.VERCEL ? 5 : 20,
        connect_timeout: 10,
        query_timeout: 20,
        backoff: (attempt) => Math.min(attempt * 0.25, 2),
        max_lifetime: 60 * 30,
        onnotice: (notice) => {
            // Ignore routine "already exists, skipping" notices from DDL checks
            if (notice.code === '42P07' || notice.code === '42701') return;
            console.info(`[DB Notice] ${notice.message}`);
        },
        ...overrides,
    };
}
