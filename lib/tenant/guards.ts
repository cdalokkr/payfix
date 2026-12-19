import { TRPCError } from '@trpc/server'

export function requireTenantId(ctx: {
    tenant?: { trusted?: boolean; tenantId?: string } | null
}): string {
    if (!ctx.tenant?.trusted || !ctx.tenant.tenantId) {
        throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'A valid workspace context is required.',
        })
    }

    return ctx.tenant.tenantId
}
