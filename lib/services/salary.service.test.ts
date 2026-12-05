/**
 * @jest-environment node
 */

import { SalaryService } from './salary.service'

jest.mock('@/lib/db', () => ({
    db: {},
}))

jest.mock('@/lib/cache/smart-cache', () => ({
    SmartCache: {
        getOfficeSettingsCached: jest.fn().mockResolvedValue({
            absent_deduction_multiplier: 1,
        }),
    },
}))

describe('SalaryService.calculatePayslipAmounts', () => {
    const baseSetup = (basic: number) => ({
        basic_salary: basic,
        hra: 0,
        da: 0,
        ta: 0,
        special_allowance: 0,
        incentive: 0,
        other_deductions: 0,
    })

    it('computes carry-forward when September advance exceeds net salary (Md Asif Sep 2026)', () => {
        const result = SalaryService.calculatePayslipAmounts({
            salarySetup: baseSetup(16000),
            totalWorkingDays: 30,
            absentDays: 0,
            halfDays: 0,
            extraDays: 2,
            multiplier: 1,
            advances: [
                { amount: '30000.00', particulars: 'NEFT DR-MOHD ASIF' },
            ],
        })

        expect(result.salaryBreakdownBase.net_salary).toBe(17066.67)
        expect(result.salaryBreakdownBase.advance_recovery).toBe(30000)
        expect(result.salaryBreakdownBase.carry_forward_recovery).toBe(0)
        expect(result.salaryBreakdownBase.take_home).toBe(0)
        expect(result.salaryBreakdownBase.carry_forward).toBe(12933.33)
        expect(result.isNegative).toBe(true)
    })

    it('deducts carry-forward recovery in October payslip (Md Asif Oct 2026)', () => {
        const result = SalaryService.calculatePayslipAmounts({
            salarySetup: baseSetup(16000),
            totalWorkingDays: 31,
            absentDays: 1,
            halfDays: 0,
            extraDays: 5,
            multiplier: 1,
            advances: [
                {
                    amount: '12933.33',
                    particulars: 'Salary deficit carry-forward from September 2026 payslip',
                },
            ],
        })

        expect(result.salaryBreakdownBase.net_salary).toBe(18064.52)
        expect(result.salaryBreakdownBase.carry_forward_recovery).toBe(12933.33)
        expect(result.salaryBreakdownBase.advance_recovery).toBe(0)
        expect(result.salaryBreakdownBase.total_advance_recovery).toBe(12933.33)
        expect(result.salaryBreakdownBase.take_home).toBe(5131.19)
        expect(result.salaryBreakdownBase.carry_forward).toBe(0)
        expect(result.isNegative).toBe(false)
    })
})

describe('SalaryService.applyPayslipCalculation out-of-order & cascade behavior', () => {
    it('reclaims Oct advances from unpaid Nov payslip, preserves Nov-dated adjusted advances, and cascades to Nov', async () => {
        const calls: string[] = []
        const novSummary = {
            id: 'sum-nov',
            profile_id: 'emp-1',
            month: 11,
            year: 2026,
            status: 'payslip_generated',
            total_working_days: 30,
            total_absent_days: 8,
            total_half_days: 0,
            paid_amount: null,
            payments: [],
            salary_breakdown: { extra_days: 0 },
        }
        const octSummary = {
            id: 'sum-oct',
            profile_id: 'emp-1',
            month: 10,
            year: 2026,
            status: 'set_for_salary',
            total_working_days: 31,
            total_absent_days: 3,
            total_half_days: 0,
            paid_amount: null,
            payments: [],
            salary_breakdown: { extra_days: 5, source: 'compiled' },
        }

        const salarySetup = {
            id: 'setup-1',
            profile_id: 'emp-1',
            basic_salary: '10000.00',
            hra: '0',
            da: '0',
            ta: '0',
            special_allowance: '0',
            incentive: '0',
            other_deductions: '0',
            effective_from_month: 7,
            effective_from_year: 2026,
            effective_to_month: null,
            effective_to_year: null,
        }

        // Mutable in-memory advances state simulating DB rows
        let advancesStore = [
            {
                id: 'adv-oct-1',
                profile_id: 'emp-1',
                date: '2026-10-05',
                amount: '5500.00',
                particulars: 'Oct Advance 1',
                status: 'adjusted',
                adjusted_in_month: 11,
                adjusted_in_year: 2026,
            },
            {
                id: 'adv-oct-2',
                profile_id: 'emp-1',
                date: '2026-10-15',
                amount: '8000.00',
                particulars: 'Oct Advance 2',
                status: 'adjusted',
                adjusted_in_month: 11,
                adjusted_in_year: 2026,
            },
            {
                id: 'adv-nov-1',
                profile_id: 'emp-1',
                date: '2026-11-05',
                amount: '11000.00',
                particulars: 'Nov Advance',
                status: 'adjusted',
                adjusted_in_month: 11,
                adjusted_in_year: 2026,
            },
        ]

        const updatedSummaries: Record<string, any> = {}

        // Inspect call sequence via mocked client
        let selectPhase = 0
        let updatePhase = 0
        const mockClient: any = {
            query: {
                monthlyAttendanceSummary: {
                    findMany: jest.fn().mockImplementation(async () => {
                        calls.push('findFutureSummaries')
                        // When Oct runs (call 1), Nov is a future summary; when Nov runs in cascade (call 2), none after Nov
                        return calls.filter(c => c === 'findFutureSummaries').length === 1 ? [novSummary] : []
                    }),
                },
                employeeSalarySetup: {
                    findMany: jest.fn().mockResolvedValue([salarySetup]),
                },
            },
            update: jest.fn().mockImplementation((table: any) => ({
                set: jest.fn().mockImplementation((vals: any) => ({
                    where: jest.fn().mockImplementation(() => {
                        // Distinguish employeeAdvances updates vs monthlyAttendanceSummary updates
                        if ('status' in vals && vals.status === 'payslip_generated') {
                            return {
                                returning: jest.fn().mockImplementation(async () => {
                                    const id = Object.keys(updatedSummaries).length === 0 ? 'sum-oct' : 'sum-nov'
                                    updatedSummaries[id] = vals
                                    return [{ id, ...vals }]
                                }),
                            }
                        }
                        updatePhase++
                        calls.push(`advUpdate:${updatePhase}:${vals.status}:${vals.adjusted_in_month ?? 'null'}`)
                        // Simulate Step B reclaim & Step F adjust in our in-memory store
                        if (vals.status === 'pending' && updatePhase === 2) {
                            // Reclaim Oct advances from Nov
                            advancesStore = advancesStore.map(a =>
                                a.date <= '2026-10-31' && a.adjusted_in_month === 11
                                    ? { ...a, status: 'pending', adjusted_in_month: null as any, adjusted_in_year: null as any }
                                    : a
                            )
                        }
                        if (vals.status === 'adjusted' && vals.adjusted_in_month === 10) {
                            advancesStore = advancesStore.map(a =>
                                a.date <= '2026-10-31' && a.status === 'pending'
                                    ? { ...a, status: 'adjusted', adjusted_in_month: 10, adjusted_in_year: 2026 }
                                    : a
                            )
                        }
                        if (vals.status === 'adjusted' && vals.adjusted_in_month === 11) {
                            advancesStore = advancesStore.map(a =>
                                a.date <= '2026-11-30' && a.status === 'pending'
                                    ? { ...a, status: 'adjusted', adjusted_in_month: 11, adjusted_in_year: 2026 }
                                    : a
                            )
                        }
                        return Promise.resolve([])
                    }),
                })),
            })),
            select: jest.fn().mockImplementation(() => ({
                from: jest.fn().mockImplementation(() => ({
                    where: jest.fn().mockImplementation(async () => {
                        selectPhase++
                        // Select 1 (Oct reclaim check): prematurely adjusted advances <= 2026-10-31 in month > Oct
                        if (selectPhase === 1) {
                            return advancesStore.filter(a => a.status === 'adjusted' && a.date <= '2026-10-31' && a.adjusted_in_month === 11)
                        }
                        // Select 2 (Oct eligible advances)
                        if (selectPhase === 2) {
                            return advancesStore.filter(a => a.date <= '2026-10-31' && (a.status === 'pending' || a.adjusted_in_month === 10))
                        }
                        // Select 3 (Oct existing CF check)
                        if (selectPhase === 3) {
                            return []
                        }
                        // Select 4 (Nov reclaim check)
                        if (selectPhase === 4) {
                            return []
                        }
                        // Select 5 (Nov eligible advances: 2026-11-01 CF + 2026-11-05 Nov advance)
                        if (selectPhase === 5) {
                            return advancesStore.filter(a => a.date <= '2026-11-30' && (a.status === 'pending' || a.adjusted_in_month === 11))
                        }
                        // Select 6 (Nov existing CF check)
                        return []
                    }),
                })),
            })),
            delete: jest.fn().mockImplementation(() => ({
                where: jest.fn().mockResolvedValue([]),
            })),
            insert: jest.fn().mockImplementation(() => ({
                values: jest.fn().mockImplementation(async (val: any) => {
                    advancesStore.push({ id: `cf-${advancesStore.length}`, ...val, adjusted_in_month: null, adjusted_in_year: null })
                    return []
                }),
            })),
        }

        await SalaryService.applyPayslipCalculation({
            summary: octSummary,
            salarySetup,
            resetPaymentFields: false,
            cascade: true,
            client: mockClient,
        })

        // Oct should deduct 5500 + 8000 = 13500 against net 10645.16 => carry_forward 2854.84
        expect(updatedSummaries['sum-oct'].advance_recovery).toBe('13500.00')
        expect(updatedSummaries['sum-oct'].take_home).toBe('0.00')
        expect(updatedSummaries['sum-oct'].salary_breakdown.carry_forward).toBe(2854.84)

        // Nov should cascade: deduct 2854.84 (Oct CF) + 11000 (Nov adv) = 13854.84 against net 7333.33 => CF 6521.51
        expect(updatedSummaries['sum-nov'].advance_recovery).toBe('13854.84')
        expect(updatedSummaries['sum-nov'].take_home).toBe('0.00')
        expect(updatedSummaries['sum-nov'].salary_breakdown.carry_forward_recovery).toBe(2854.84)
        expect(updatedSummaries['sum-nov'].salary_breakdown.advance_recovery).toBe(11000)
        expect(updatedSummaries['sum-nov'].salary_breakdown.carry_forward).toBe(6521.51)

        // Nov advance must remain adjusted in Nov (not wiped to pending!)
        const novAdv = advancesStore.find(a => a.id === 'adv-nov-1')
        expect(novAdv?.status).toBe('adjusted')
        expect(novAdv?.adjusted_in_month).toBe(11)
    })
})
