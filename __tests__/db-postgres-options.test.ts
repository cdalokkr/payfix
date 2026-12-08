import { buildPostgresPoolOptions } from '@/lib/db/postgres-options'

describe('buildPostgresPoolOptions', () => {
    const originalVercel = process.env.VERCEL

    afterEach(() => {
        if (originalVercel === undefined) {
            delete process.env.VERCEL
        } else {
            process.env.VERCEL = originalVercel
        }
    })

    it('disables wire pipelining and bounds query execution for Supavisor compatibility', () => {
        delete process.env.VERCEL
        const options = buildPostgresPoolOptions({ max: 4 })

        expect(options.prepare).toBe(false)
        expect(options.max_pipeline).toBe(1)
        expect(options.query_timeout).toBe(20)
        expect(options.connect_timeout).toBe(10)
        expect(options.idle_timeout).toBe(20)
        expect(options.max).toBe(4)
    })

    it('uses aggressive idle timeout when running on Vercel', () => {
        process.env.VERCEL = '1'
        const options = buildPostgresPoolOptions({
            max: 5,
            connection: { search_path: 'tenant_primary' },
        })

        expect(options.idle_timeout).toBe(5)
        expect(options.max_pipeline).toBe(1)
        expect(options.connection).toEqual({ search_path: 'tenant_primary' })
    })
})
