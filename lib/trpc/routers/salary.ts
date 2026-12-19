// ============================================
// lib/trpc/routers/salary.ts
// ============================================
import { z } from 'zod'
import { TRPCError } from '@trpc/server'
import { router, adminProcedure, moderatorProcedure, protectedProcedure } from '../server'
import { SalaryService } from '@/lib/services/salary.service'
import { db } from '@/lib/db'
import { profiles } from '@/lib/db/schema'
import { eq, and, or, inArray } from 'drizzle-orm'
import { invalidateDashboardCache } from './admin-dashboard-optimized'
import { broadcastServerEvent } from '@/lib/events/server-broadcaster'
import { requireTenantId } from '@/lib/tenant/guards'

export const salaryRouter = router({

    // ==========================================
    // EMPLOYEE LIST BY ROLE (for dropdowns)
    // ==========================================

    getEmployeesByRole: moderatorProcedure
        .input(z.object({
            roleGroup: z.enum(['staff', 'employee']),
        }))
        .query(async ({ ctx, input }) => {
            const tenantId = requireTenantId(ctx)
            const roleFilter = input.roleGroup === 'staff'
                ? or(eq(profiles.role, 'admin'), eq(profiles.role, 'moderator'))
                : eq(profiles.role, 'employee')

            const employees = await db.query.profiles.findMany({
                where: and(
                    eq(profiles.tenant_id, tenantId),
                    eq(profiles.status, 'active'),
                    roleFilter
                ),
                columns: {
                    id: true,
                    full_name: true,
                    email: true,
                    mobile_no: true,
                    role: true,
                    avatar_url: true,
                },
                with: {
                    designation: {
                        columns: { name: true }
                    }
                },
                orderBy: [profiles.full_name],
            })

            return employees.map(e => ({
                id: e.id,
                full_name: e.full_name,
                email: e.email,
                mobile_no: e.mobile_no,
                role: e.role,
                avatar_url: e.avatar_url,
                designation_name: e.designation?.name || null,
            }))
        }),

    // ==========================================
    // SALARY SETUP (admin-only for creating/updating)
    // ==========================================

    upsertSalarySetup: adminProcedure
        .input(z.object({
            profileId: z.string().uuid(),
            basicSalary: z.string(),
            hra: z.string(),
            da: z.string(),
            ta: z.string(),
            specialAllowance: z.string(),
            incentive: z.string(),
            otherDeductions: z.string(),
            deductionRemark: z.string().optional(),
            pfEnabled: z.boolean().optional().default(false),
            pfUan: z.string().optional(),
            pfMode: z.enum(['statutory', 'percentage', 'fixed']).optional().default('statutory'),
            pfEmployeeRate: z.union([z.string(), z.number()]).optional(),
            pfEmployerRate: z.union([z.string(), z.number()]).optional(),
            pfCeilingEnabled: z.boolean().optional().default(true),
            pfFixedAmount: z.union([z.string(), z.number()]).optional(),
            esiEnabled: z.boolean().optional().default(false),
            esiNumber: z.string().optional(),
            esiMode: z.enum(['statutory', 'percentage', 'fixed']).optional().default('statutory'),
            esiEmployeeRate: z.union([z.string(), z.number()]).optional(),
            esiEmployerRate: z.union([z.string(), z.number()]).optional(),
            esiLimitEnabled: z.boolean().optional().default(true),
            esiFixedAmount: z.union([z.string(), z.number()]).optional(),
            effectiveFromMonth: z.number().min(1).max(12),
            effectiveFromYear: z.number().min(2020).max(2100),
            joiningDate: z
                .string()
                .refine((val) => !val || /^\d{4}-\d{2}-\d{2}$/.test(val), {
                    message: 'Joining date must be in YYYY-MM-DD format',
                })
                .optional()
                .nullable()
                .or(z.literal('')),
            changeReason: z.string().optional(),
        }))
        .mutation(async ({ ctx, input }) => {
            const tenantId = requireTenantId(ctx)
            return await SalaryService.upsertSalarySetup({
                ...input,
                tenantId,
                createdBy: ctx.profile.id,
            })
        }),

    getSalarySetups: moderatorProcedure
        .query(async ({ ctx }) => {
            const tenantId = requireTenantId(ctx)
            return await SalaryService.getSalarySetups(tenantId)
        }),

    getSalaryHistory: moderatorProcedure
        .input(z.object({
            profileId: z.string().uuid(),
        }))
        .query(async ({ input }) => {
            return await SalaryService.getSalaryHistory(input.profileId)
        }),

    // ==========================================
    // ADVANCES / LOANS
    // ==========================================

    addAdvance: moderatorProcedure
        .input(z.object({
            profileId: z.string().uuid(),
            date: z.string(),
            amount: z.string(),
            particulars: z.string(),
        }))
        .mutation(async ({ ctx, input }) => {
            return await SalaryService.addAdvance({
                ...input,
                createdBy: ctx.profile.id,
            })
        }),

    updateAdvance: moderatorProcedure
        .input(z.object({
            id: z.string().uuid(),
            date: z.string().optional(),
            amount: z.string().optional(),
            particulars: z.string().optional(),
        }))
        .mutation(async ({ input }) => {
            return await SalaryService.updateAdvance(input)
        }),

    getAdvances: moderatorProcedure
        .input(z.object({
            profileId: z.string().uuid().optional(),
            month: z.number().min(1).max(12).optional(),
            year: z.number().optional(),
            status: z.enum(['pending', 'adjusted']).optional(),
            page: z.number().optional(),
            limit: z.number().optional(),
            sortBy: z.enum(['date', 'employee']).optional(),
            sortOrder: z.enum(['asc', 'desc']).optional(),
        }).optional())
        .query(async ({ input }) => {
            return await SalaryService.getAdvances(input || undefined)
        }),

    getMyAdvances: protectedProcedure
        .input(z.object({
            month: z.number().min(1).max(12).optional(),
            year: z.number().optional(),
        }).optional())
        .query(async ({ ctx, input }) => {
            return await SalaryService.getAdvances({
                profileId: ctx.profile.id,
                month: input?.month,
                year: input?.year,
                sortBy: 'date',
                sortOrder: 'desc',
            })
        }),

    deleteAdvance: moderatorProcedure
        .input(z.object({
            id: z.string().uuid(),
        }))
        .mutation(async ({ input }) => {
            return await SalaryService.deleteAdvance(input.id)
        }),

    // ==========================================
    // MONTHLY ATTENDANCE COMPILATION
    // ==========================================

    compileMonthlyAttendance: moderatorProcedure
        .input(z.object({
            month: z.number().min(1).max(12),
            year: z.number().min(2020).max(2100),
            profileId: z.string().uuid().optional(),
            force: z.boolean().optional().default(false),
        }))
        .mutation(async ({ ctx, input }) => {
            const tenantId = requireTenantId(ctx)
            if (input.force && !input.profileId) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Forced recalculation on finalized payslips requires a specific profileId.',
                })
            }
            const results = await SalaryService.compileMonthlyAttendance(
                input.month,
                input.year,
                input.profileId,
                input.force,
                tenantId
            )
            try {
                invalidateDashboardCache()
                await broadcastServerEvent('dashboard_sync', {
                    action: 'compilation_update',
                    month: input.month,
                    year: input.year,
                    profileId: input.profileId,
                })
                await broadcastServerEvent('attendance_update', {
                    action: 'manual-update',
                    employeeId: input.profileId || 'all',
                    date: `${input.year}-${String(input.month).padStart(2, '0')}-01`,
                    remarks: 'Monthly attendance compiled/recalculated'
                })
            } catch (broadcastErr) {
                console.warn('[compileMonthlyAttendance] Broadcast error:', broadcastErr)
            }
            return results
        }),

    getActiveEmployeesForCompilation: moderatorProcedure
        .query(async ({ ctx }) => {
            const tenantId = requireTenantId(ctx)
            return await db.query.profiles.findMany({
                where: and(
                    eq(profiles.tenant_id, tenantId),
                    eq(profiles.status, 'active')
                ),
                columns: { id: true, full_name: true, email: true, joining_date: true },
                orderBy: [profiles.full_name]
            })
        }),

    getMonthlySummaries: moderatorProcedure
        .input(z.object({
            month: z.number().min(1).max(12),
            year: z.number().min(2020).max(2100),
        }))
        .query(async ({ ctx, input }) => {
            const tenantId = requireTenantId(ctx)
            return await SalaryService.getMonthlySummaries(input.month, input.year, tenantId)
        }),

    getEmployeePassbookLedger: moderatorProcedure
        .input(z.object({
            profileId: z.string().uuid(),
            fromMonth: z.number().min(1).max(12).optional(),
            fromYear: z.number().min(2020).max(2100).optional(),
            toMonth: z.number().min(1).max(12).optional(),
            toYear: z.number().min(2020).max(2100).optional(),
        }))
        .query(async ({ ctx, input }) => {
            const tenantId = requireTenantId(ctx)
            return await SalaryService.getEmployeePassbookLedger({
                tenantId,
                profileId: input.profileId,
                fromMonth: input.fromMonth,
                fromYear: input.fromYear,
                toMonth: input.toMonth,
                toYear: input.toYear,
            })
        }),

    getSalaryBook: moderatorProcedure
        .input(z.object({
            profileId: z.string().uuid().optional().nullable(),
            year: z.number().optional().nullable(),
            departmentId: z.string().uuid().optional().nullable(),
            status: z.string().optional().nullable(),
        }).optional())
        .query(async ({ input }) => {
            return await SalaryService.getSalaryBook(input || {})
        }),

    getPfEsiReport: moderatorProcedure
        .input(z.object({
            month: z.number().min(1).max(12),
            year: z.number().min(2020).max(2100),
            type: z.enum(['pf', 'esi', 'combined']).optional().default('combined'),
            profileId: z.string().uuid().optional().nullable(),
        }))
        .query(async ({ input }) => {
            return await SalaryService.getPfEsiReport({
                month: input.month,
                year: input.year,
                type: input.type,
                profileId: input.profileId,
            })
        }),

    // ==========================================
    // MONTHLY BONUSES & INCENTIVES
    // ==========================================

    getMonthlyBonuses: moderatorProcedure
        .input(z.object({
            month: z.number().min(1).max(12),
            year: z.number().min(2020).max(2100),
        }))
        .query(async ({ input }) => {
            return await SalaryService.getMonthlyBonuses(input.month, input.year)
        }),

    setBulkMonthlyBonus: moderatorProcedure
        .input(z.object({
            month: z.number().min(1).max(12),
            year: z.number().min(2020).max(2100),
            amount: z.union([z.string(), z.number()]),
            title: z.string().min(1),
            bonusType: z.string().optional(),
            remarks: z.string().optional(),
        }))
        .mutation(async ({ ctx, input }) => {
            return await SalaryService.setBulkMonthlyBonus({
                month: input.month,
                year: input.year,
                amount: input.amount,
                title: input.title,
                bonusType: input.bonusType,
                remarks: input.remarks,
                createdBy: ctx.profile.id,
            })
        }),

    upsertIndividualBonus: moderatorProcedure
        .input(z.object({
            profileId: z.string().uuid(),
            month: z.number().min(1).max(12),
            year: z.number().min(2020).max(2100),
            amount: z.union([z.string(), z.number()]),
            title: z.string().min(1),
            bonusType: z.string().optional(),
            remarks: z.string().optional(),
        }))
        .mutation(async ({ ctx, input }) => {
            return await SalaryService.upsertIndividualBonus({
                profileId: input.profileId,
                month: input.month,
                year: input.year,
                amount: input.amount,
                title: input.title,
                bonusType: input.bonusType,
                remarks: input.remarks,
                createdBy: ctx.profile.id,
            })
        }),

    deleteMonthlyBonus: moderatorProcedure
        .input(z.object({
            id: z.string().uuid(),
        }))
        .mutation(async ({ input }) => {
            return await SalaryService.deleteMonthlyBonus(input.id)
        }),

    // ==========================================
    // SET FOR SALARY
    // ==========================================

    setForSalary: moderatorProcedure
        .input(z.object({
            ids: z.array(z.string().uuid()),
        }))
        .mutation(async ({ ctx, input }) => {
            return await SalaryService.setForSalary(input.ids, ctx.profile.id)
        }),

    // ==========================================
    // PAYSLIP GENERATION
    // ==========================================

    generatePayslips: moderatorProcedure
        .input(z.object({
            ids: z.array(z.string().uuid()),
        }))
        .mutation(async ({ input }) => {
            return await SalaryService.generatePayslips(input.ids)
        }),

    getPayslipDetail: moderatorProcedure
        .input(z.object({
            summaryId: z.string().uuid(),
        }))
        .query(async ({ input }) => {
            return await SalaryService.getPayslipDetail(input.summaryId)
        }),

    // ==========================================
    // EMPLOYEE SELF-SERVICE PAYSLIP
    // ==========================================

    getMyPayslips: protectedProcedure
        .input(z.object({
            month: z.number().min(1).max(12),
            year: z.number().min(2020).max(2100),
        }))
        .query(async ({ ctx, input }) => {
            return await SalaryService.getMyPayslips(ctx.profile.id, input.month, input.year)
        }),

    getMyPayslipDetail: protectedProcedure
        .input(z.object({
            summaryId: z.string().uuid(),
        }))
        .query(async ({ ctx, input }) => {
            return await SalaryService.getMyPayslipDetail(input.summaryId, ctx.profile.id)
        }),

    getMyPaybook: protectedProcedure
        .input(z.object({
            fromMonth: z.number().min(1).max(12).optional(),
            fromYear: z.number().min(2020).max(2100).optional(),
            toMonth: z.number().min(1).max(12).optional(),
            toYear: z.number().min(2020).max(2100).optional(),
        }).optional())
        .query(async ({ ctx, input }) => {
            const tenantId = requireTenantId(ctx)
            return await SalaryService.getMyPaybook(ctx.profile.id, {
                tenantId,
                fromMonth: input?.fromMonth,
                fromYear: input?.fromYear,
                toMonth: input?.toMonth,
                toYear: input?.toYear,
            })
        }),

    markSalaryPaid: moderatorProcedure
        .input(z.object({
            summaryId: z.string().uuid(),
            paidAmount: z.number().positive(),
            paidMode: z.string(),
            payDate: z.string(),
            payReferenceNo: z.string().optional(),
            paymentRemarks: z.string().optional(),
            idempotencyKey: z.string().optional(),
        }))
        .mutation(async ({ ctx, input }) => {
            return await SalaryService.markSalaryPaid({
                ...input,
                paidBy: ctx.profile.id,
            })
        }),

    // ==========================================
    // STATUTORY COMPLIANCE SETTINGS (Company-Level Optional PF & ESI)
    // ==========================================

    getStatutorySettings: moderatorProcedure
        .query(async () => {
            return await SalaryService.getStatutorySettings()
        }),

    updateStatutorySettings: moderatorProcedure
        .input(z.object({
            pfEnabled: z.boolean().optional(),
            esiEnabled: z.boolean().optional(),
        }))
        .mutation(async ({ input }) => {
            return await SalaryService.updateStatutorySettings(input)
        }),

    // ==========================================
    // PAYSLIP ACCESS CONTROL (Global & Per-Employee)
    // ==========================================

    getPayslipAccessSettings: protectedProcedure
        .input(z.object({
            profileId: z.string().uuid().optional(),
        }).optional())
        .query(async ({ ctx, input }) => {
            const targetProfileId = input?.profileId || ctx.profile?.id
            return await SalaryService.getPayslipAccessSettings(targetProfileId)
        }),

    toggleGlobalPayslipAccess: moderatorProcedure
        .input(z.object({
            enabled: z.boolean(),
        }))
        .mutation(async ({ input }) => {
            return await SalaryService.toggleGlobalPayslipAccess(input.enabled)
        }),

    toggleEmployeePayslipAccess: moderatorProcedure
        .input(z.object({
            profileId: z.string().uuid(),
            enabled: z.boolean(),
        }))
        .mutation(async ({ input }) => {
            return await SalaryService.toggleEmployeePayslipAccess(input.profileId, input.enabled)
        }),

    bulkToggleEmployeePayslipAccess: moderatorProcedure
        .input(z.object({
            profileIds: z.array(z.string().uuid()),
            enabled: z.boolean(),
        }))
        .mutation(async ({ input }) => {
            return await SalaryService.bulkToggleEmployeePayslipAccess(input.profileIds, input.enabled)
        }),
})
