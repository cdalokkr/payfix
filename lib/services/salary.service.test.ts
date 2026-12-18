/**
 * @jest-environment node
 */

import { SalaryService } from './salary.service'
import { db } from '@/lib/db'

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

    it('prorates earnings for eligible working days without adding pre-joining deduction (Ragini Nov 2026)', () => {
        const result = SalaryService.calculatePayslipAmounts({
            salarySetup: baseSetup(8000),
            totalWorkingDays: 30,
            absentDays: 0,
            halfDays: 0,
            extraDays: 0,
            preJoiningDays: 9,
            multiplier: 2, // Pre-joining exclusion never triggers absence penalty
            advances: [],
        })

        expect(result.salaryBreakdownBase.monthly_basic_salary).toBe(8000)
        expect(result.salaryBreakdownBase.monthly_gross_salary).toBe(8000)
        expect(result.salaryBreakdownBase.total_working_days).toBe(30)
        expect(result.salaryBreakdownBase.eligible_working_days).toBe(21)
        expect(result.salaryBreakdownBase.pre_joining_days).toBe(9)
        expect(result.salaryBreakdownBase.basic_salary).toBe(5600)
        expect(result.salaryBreakdownBase.gross_salary).toBe(5600)
        expect(result.salaryBreakdownBase.pre_joining_deduction).toBe(0)
        expect(result.salaryBreakdownBase.absence_deduction).toBe(0)
        expect(result.salaryBreakdownBase.net_salary).toBe(5600)
        expect(result.salaryBreakdownBase.take_home).toBe(5600)
    })

    it('applies attendance deductions and extra day payments on top of prorated working days', () => {
        const result = SalaryService.calculatePayslipAmounts({
            salarySetup: baseSetup(8000),
            totalWorkingDays: 30,
            absentDays: 1,
            halfDays: 0,
            extraDays: 1,
            preJoiningDays: 9,
            multiplier: 1,
            advances: [],
        })

        expect(result.salaryBreakdownBase.eligible_working_days).toBe(21)
        expect(result.salaryBreakdownBase.gross_salary).toBe(5600)
        expect(result.salaryBreakdownBase.extra_day_payment).toBe(266.67)
        expect(result.salaryBreakdownBase.absent_deduction).toBe(266.67)
        expect(result.salaryBreakdownBase.absence_deduction).toBe(266.67)
        expect(result.salaryBreakdownBase.net_salary).toBe(5600)
        expect(result.salaryBreakdownBase.take_home).toBe(5600)
    })

    it('returns zero net salary and waives fixed deductions when entire month is pre-joining', () => {
        const result = SalaryService.calculatePayslipAmounts({
            salarySetup: { ...baseSetup(8000), other_deductions: 500 },
            totalWorkingDays: 31,
            absentDays: 0,
            halfDays: 0,
            extraDays: 0,
            preJoiningDays: 31,
            multiplier: 1,
            advances: [],
        })

        expect(result.salaryBreakdownBase.pre_joining_days).toBe(31)
        expect(result.salaryBreakdownBase.other_deductions).toBe(0)
        expect(result.salaryBreakdownBase.net_salary).toBe(0)
        expect(result.salaryBreakdownBase.take_home).toBe(0)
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

describe('SalaryService.buildSalaryBookLedger', () => {
    const sampleSummaries = [
        {
            id: 's-aug',
            month: 8,
            year: 2026,
            total_present_days: 22,
            total_absent_days: 2,
            total_half_days: 0,
            total_leaves: 1,
            gross_salary: '16000.00',
            absence_deduction: '1032.26',
            net_salary: '15483.87',
            advance_recovery: '14000.00',
            take_home: '1483.87',
            salary_breakdown: {
                gross_salary: 16000,
                extra_day_payment: 516.13,
                extra_days: 1,
                absence_deduction: 1032.26,
                other_deductions: 0,
                advance_recovery: 14000,
                carry_forward_recovery: 0,
                total_advance_recovery: 14000,
                carry_forward: 0,
            },
            payments: [
                {
                    id: 'p-aug',
                    amount: '1483.87',
                    paid_mode: 'bank_transfer',
                    pay_date: '2026-09-02',
                    pay_reference_no: 'UTR123',
                },
            ],
        },
        {
            id: 's-sep',
            month: 9,
            year: 2026,
            total_present_days: 26,
            total_absent_days: 0,
            total_half_days: 0,
            total_leaves: 0,
            gross_salary: '16000.00',
            absence_deduction: '0.00',
            net_salary: '17066.67',
            advance_recovery: '30000.00',
            take_home: '0.00',
            salary_breakdown: {
                gross_salary: 16000,
                extra_day_payment: 1066.67,
                extra_days: 2,
                absence_deduction: 0,
                other_deductions: 0,
                advance_recovery: 30000,
                carry_forward_recovery: 0,
                total_advance_recovery: 30000,
                carry_forward: 12933.33,
            },
            payments: [],
        },
        {
            id: 's-oct',
            month: 10,
            year: 2026,
            total_present_days: 24,
            total_absent_days: 1,
            total_half_days: 0,
            total_leaves: 1,
            gross_salary: '16000.00',
            absence_deduction: '516.13',
            net_salary: '18064.52',
            advance_recovery: '12933.33',
            take_home: '5131.19',
            salary_breakdown: {
                gross_salary: 16000,
                extra_day_payment: 2580.65,
                extra_days: 5,
                absence_deduction: 516.13,
                other_deductions: 0,
                advance_recovery: 0,
                carry_forward_recovery: 12933.33,
                total_advance_recovery: 12933.33,
                carry_forward: 0,
            },
            payments: [],
        },
    ]

    const sampleAdvances = [
        {
            id: 'a-aug',
            date: '2026-08-03',
            amount: '14000.00',
            particulars: 'Advance Cash In Hand',
            status: 'adjusted',
            adjusted_in_month: 8,
            adjusted_in_year: 2026,
        },
        {
            id: 'a-sep',
            date: '2026-09-18',
            amount: '30000.00',
            particulars: 'NEFT Advance',
            status: 'adjusted',
            adjusted_in_month: 9,
            adjusted_in_year: 2026,
        },
        {
            id: 'a-cf-sep',
            date: '2026-10-01',
            amount: '12933.33',
            particulars: 'Salary deficit carry-forward from September 2026 payslip',
            status: 'adjusted',
            adjusted_in_month: 10,
            adjusted_in_year: 2026,
        },
    ]

    it('builds chronological bank-passbook ledger without double-counting carry-forward rows', () => {
        const book = SalaryService.buildSalaryBookLedger({
            summaries: sampleSummaries,
            advances: sampleAdvances,
        })

        // 2 advances + 3 salaries + 1 payment = 6 entries (carry-forward row excluded from double-debit)
        expect(book.entries).toHaveLength(6)
        expect(book.openingBalance).toBe(0)
        expect(book.entries.map(e => `${e.date}:${e.type}:${e.runningBalance}`)).toEqual([
            '2026-08-03:advance:-14000',
            '2026-08-31:salary:1483.87',
            '2026-09-02:payment:0',
            '2026-09-18:advance:-30000',
            '2026-09-30:salary:-12933.33',
            '2026-10-31:salary:5131.19',
        ])

        expect(book.summary.totalNetEarning).toBe(50615.06)
        expect(book.summary.totalAdvancesTaken).toBe(44000)
        expect(book.summary.totalPaid).toBe(1483.87)
        expect(book.summary.closingBalance).toBe(5131.19)
        expect(book.summary.overallAmountDue).toBe(5131.19)
    })

    it('calculates opening balance and period totals accurately when filtered by month/year range', () => {
        const book = SalaryService.buildSalaryBookLedger({
            summaries: sampleSummaries,
            advances: sampleAdvances,
            fromMonth: 9,
            fromYear: 2026,
            toMonth: 10,
            toYear: 2026,
        })

        // Aug ended at +1483.87 before Sep 1
        expect(book.openingBalance).toBe(1483.87)
        // Sep-Oct includes 2026-09-02 payment, 2026-09-18 advance, 2026-09-30 salary, 2026-10-31 salary
        expect(book.entries).toHaveLength(4)
        expect(book.summary.totalNetEarning).toBe(35131.19)
        expect(book.summary.totalAdvancesTaken).toBe(30000)
        expect(book.summary.totalPaid).toBe(1483.87)
        // 1483.87 + 35131.19 - 30000 - 1483.87 = 5131.19
        expect(book.summary.closingBalance).toBe(5131.19)
    })

    it('reconciles unpaid prior months with a later deficit carry-forward without inflating payable due', () => {
        const summariesWithCarryForward = [
            {
                id: 'm-apr',
                month: 4,
                year: 2026,
                gross_salary: '18000.00',
                absence_deduction: '17280.00',
                net_salary: '720.00',
                advance_recovery: '0.00',
                take_home: '720.00',
                salary_breakdown: { gross_salary: 18000, absence_deduction: 17280, other_deductions: 0, advance_recovery: 0, carry_forward: 0 },
                payments: [],
            },
            {
                id: 'm-oct',
                month: 10,
                year: 2026,
                gross_salary: '103444.45',
                absence_deduction: '0.00',
                net_salary: '103444.45',
                advance_recovery: '0.00',
                take_home: '103444.45',
                salary_breakdown: { gross_salary: 103444.45, absence_deduction: 0, other_deductions: 0, advance_recovery: 0, carry_forward: 0 },
                payments: [],
            },
            {
                id: 'm-nov',
                month: 11,
                year: 2026,
                gross_salary: '18000.00',
                absence_deduction: '1800.00',
                net_salary: '16200.00',
                advance_recovery: '95000.00',
                take_home: '0.00',
                salary_breakdown: { gross_salary: 18000, absence_deduction: 1800, other_deductions: 0, advance_recovery: 95000, carry_forward: 78800 },
                payments: [],
            },
        ]

        const advances = [
            {
                id: 'adv-nov-1',
                date: '2026-11-05',
                amount: '50000.00',
                particulars: 'NEFT Advance payment',
                status: 'adjusted',
                adjusted_in_month: 11,
                adjusted_in_year: 2026,
            },
            {
                id: 'adv-nov-2',
                date: '2026-11-30',
                amount: '45000.00',
                particulars: 'advance gpay',
                status: 'adjusted',
                adjusted_in_month: 11,
                adjusted_in_year: 2026,
            },
            {
                id: 'adv-nov-cf',
                date: '2026-12-01',
                amount: '78800.00',
                particulars: 'Salary deficit carry-forward from November 2026 payslip',
                status: 'pending',
                adjusted_in_month: null,
                adjusted_in_year: null,
            },
        ]

        const book = SalaryService.buildSalaryBookLedger({
            summaries: summariesWithCarryForward,
            advances,
        })

        expect(book.summary.totalNetEarning).toBe(120364.45)
        expect(book.summary.totalTakeHome).toBe(104164.45)
        expect(book.summary.totalCarryForwardGenerated).toBe(78800)
        expect(book.summary.totalAdvancesTaken).toBe(95000)
        expect(book.summary.totalPaid).toBe(0)
        expect(book.summary.pendingAdvanceBalance).toBe(78800)
        // Must be 25364.45 (120364.45 - 95000), NOT 104164.45 (sum of clamped take_home)
        expect(book.summary.closingBalance).toBe(25364.45)
        expect(book.summary.overallAmountDue).toBe(25364.45)
    })
})

describe('SalaryService.getMyPaybook', () => {
    it('delegates to SalaryService.getSalaryBook so PWA paybook matches web Salary Book', async () => {
        const mockLedgerResponse = {
            employee: {
                id: 'emp-1',
                full_name: 'Mazharul Islam',
                email: 'mazhar@example.com',
                mobile_no: null,
                role: 'employee',
                status: 'active',
                avatar_url: null,
                designation_name: 'Team Leader',
            },
            openingBalance: 0,
            entries: [],
            summary: {
                totalGrossEarning: 148703.24,
                totalDeductions: 26715.48,
                totalNetEarning: 121987.74,
                totalTakeHome: 25364.45,
                totalAdvancesTaken: 96623.29,
                totalAdvanceRecovered: 96623.29,
                totalCarryForwardGenerated: 78800,
                totalPaid: 0,
                closingBalance: 25364.45,
                pendingAdvanceBalance: 78800,
                overallAmountDue: 25364.45,
                lifetimeGrossEarning: 148703.24,
                lifetimeDeductions: 26715.48,
                lifetimeNetEarning: 121987.74,
                lifetimeAdvancesTaken: 96623.29,
                lifetimePaid: 0,
            },
        }

        const spy = jest.spyOn(SalaryService, 'getSalaryBook').mockResolvedValueOnce(mockLedgerResponse as any)
        const result = await SalaryService.getMyPaybook('emp-1', {
            fromMonth: 4,
            fromYear: 2026,
            toMonth: 11,
            toYear: 2026,
        })

        expect(spy).toHaveBeenCalledWith({
            profileId: 'emp-1',
            fromMonth: 4,
            fromYear: 2026,
            toMonth: 11,
            toYear: 2026,
        })
        expect(result).toEqual(mockLedgerResponse)
        spy.mockRestore()
    })
})

describe('SalaryService.deleteAdvance & recompileMonthlyAdvances', () => {
    const dbAny = db as any

    afterEach(() => {
        delete dbAny.query
        delete dbAny.delete
        delete dbAny.insert
        delete dbAny.transaction
        jest.restoreAllMocks()
    })

    it('blocks moderators from deleting an adjusted advance with FORBIDDEN', async () => {
        dbAny.query = {
            employeeAdvances: {
                findFirst: jest.fn().mockResolvedValue({
                    id: 'adv-1',
                    profile_id: 'emp-1',
                    amount: '5000.00',
                    particulars: 'Duplicate Advance',
                    status: 'adjusted',
                    adjusted_in_month: 8,
                    adjusted_in_year: 2026,
                }),
            },
        }

        await expect(
            SalaryService.deleteAdvance('adv-1', { callerRole: 'moderator', deletedBy: 'mod-1' })
        ).rejects.toMatchObject({
            code: 'FORBIDDEN',
            message: 'Only Admin or Super Admin can delete adjusted advances',
        })
    })

    it('allows admin and super_admin to delete an adjusted advance when payslip is unpaid', async () => {
        const whereDeleteMock = jest.fn().mockResolvedValue([])
        dbAny.query = {
            employeeAdvances: {
                findFirst: jest.fn().mockResolvedValue({
                    id: 'adv-1',
                    profile_id: 'emp-1',
                    amount: '5000.00',
                    particulars: 'Duplicate Advance',
                    status: 'adjusted',
                    adjusted_in_month: 8,
                    adjusted_in_year: 2026,
                }),
            },
            monthlyAttendanceSummary: {
                findFirst: jest.fn().mockResolvedValue({
                    id: 'sum-1',
                    paid_amount: null,
                    payments: [],
                }),
            },
        }
        dbAny.delete = jest.fn().mockReturnValue({ where: whereDeleteMock })
        dbAny.insert = jest.fn().mockReturnValue({ values: jest.fn().mockResolvedValue([]) })

        const adminResult = await SalaryService.deleteAdvance('adv-1', {
            callerRole: 'admin',
            deletedBy: 'adm-1',
        })
        expect(adminResult).toEqual({
            success: true,
            wasAdjusted: true,
            profileId: 'emp-1',
            amount: '5000.00',
            adjustedInMonth: 8,
            adjustedInYear: 2026,
        })
        expect(whereDeleteMock).toHaveBeenCalledTimes(1)

        const superAdminResult = await SalaryService.deleteAdvance('adv-1', {
            callerRole: 'super_admin',
            deletedBy: 'sup-1',
        })
        expect(superAdminResult.wasAdjusted).toBe(true)
        expect(whereDeleteMock).toHaveBeenCalledTimes(2)
    })

    it('blocks deleting an adjusted advance when that month payslip already has payments', async () => {
        dbAny.query = {
            employeeAdvances: {
                findFirst: jest.fn().mockResolvedValue({
                    id: 'adv-1',
                    profile_id: 'emp-1',
                    amount: '5000.00',
                    particulars: 'Duplicate Advance',
                    status: 'adjusted',
                    adjusted_in_month: 8,
                    adjusted_in_year: 2026,
                }),
            },
            monthlyAttendanceSummary: {
                findFirst: jest.fn().mockResolvedValue({
                    id: 'sum-1',
                    paid_amount: '5000.00',
                    payments: [{ id: 'pay-1' }],
                }),
            },
        }

        await expect(
            SalaryService.deleteAdvance('adv-1', { callerRole: 'admin', deletedBy: 'adm-1' })
        ).rejects.toMatchObject({
            code: 'BAD_REQUEST',
            message: 'Cannot delete an advance adjusted in an already-paid payslip',
        })
    })

    it('still allows moderators to delete pending non-carry-forward advances', async () => {
        const whereDeleteMock = jest.fn().mockResolvedValue([])
        dbAny.query = {
            employeeAdvances: {
                findFirst: jest.fn().mockResolvedValue({
                    id: 'adv-pend',
                    profile_id: 'emp-1',
                    amount: '1500.00',
                    particulars: 'Cash Advance',
                    status: 'pending',
                    adjusted_in_month: null,
                    adjusted_in_year: null,
                }),
            },
        }
        dbAny.delete = jest.fn().mockReturnValue({ where: whereDeleteMock })

        const res = await SalaryService.deleteAdvance('adv-pend', { callerRole: 'moderator', deletedBy: 'mod-1' })
        expect(res.success).toBe(true)
        expect(res.wasAdjusted).toBe(false)
        expect(whereDeleteMock).toHaveBeenCalledTimes(1)
    })

    it('blocks deleting system-generated carry-forward rows even for admin', async () => {
        dbAny.query = {
            employeeAdvances: {
                findFirst: jest.fn().mockResolvedValue({
                    id: 'adv-cf',
                    profile_id: 'emp-1',
                    amount: '2000.00',
                    particulars: 'Salary deficit carry-forward from August 2026 payslip',
                    status: 'adjusted',
                    adjusted_in_month: 9,
                    adjusted_in_year: 2026,
                }),
            },
        }

        await expect(
            SalaryService.deleteAdvance('adv-cf', { callerRole: 'admin', deletedBy: 'adm-1' })
        ).rejects.toMatchObject({
            code: 'BAD_REQUEST',
            message: 'Cannot delete a system-generated salary deficit carry-forward',
        })
    })

    it('recompiles unpaid generated payslips using applyPayslipCalculation with cascade=true', async () => {
        const summary = {
            id: 'sum-aug',
            profile_id: 'emp-1',
            month: 8,
            year: 2026,
            status: 'payslip_generated',
            paid_amount: null,
            payments: [],
            profile: { id: 'emp-1', full_name: 'Md Asif', email: 'asif@example.com' },
        }
        const setup = { id: 'setup-1', basic_salary: '16000.00' }

        dbAny.query = {
            monthlyAttendanceSummary: {
                findMany: jest.fn().mockResolvedValue([summary]),
            },
        }
        dbAny.transaction = jest.fn().mockImplementation(async (fn: any) => fn({}))
        dbAny.insert = jest.fn().mockReturnValue({ values: jest.fn().mockResolvedValue([]) })

        const setupSpy = jest.spyOn(SalaryService, 'getActiveSalaryForPeriod').mockResolvedValueOnce(setup as any)
        const calcSpy = jest.spyOn(SalaryService, 'applyPayslipCalculation').mockResolvedValueOnce({
            ...summary,
            advance_recovery: '15000.00',
            take_home: '1000.00',
        } as any)

        const res = await SalaryService.recompileMonthlyAdvances({
            month: 8,
            year: 2026,
            profileId: 'emp-1',
            recompiledBy: 'adm-1',
            recompilerName: 'Sr Admin',
        })

        expect(setupSpy).toHaveBeenCalledWith('emp-1', 8, 2026, {})
        expect(calcSpy).toHaveBeenCalledWith({
            summary,
            salarySetup: setup,
            resetPaymentFields: false,
            cascade: true,
            client: {},
        })
        expect(res.recompiled).toBe(1)
        expect(res.skippedPaid).toBe(0)
        expect(res.errors).toEqual([])
    })
})

describe('SalaryService compilation safeguards', () => {
    const dbAny = db as any

    afterEach(() => {
        delete dbAny.query
        delete dbAny.update
        delete dbAny.insert
        jest.restoreAllMocks()
    })

    it('does not overwrite already-paid payslip_generated summaries during updateAndRecalculateSummary', async () => {
        const paidSummary = {
            id: 'sum-jun',
            profile_id: 'emp-1',
            month: 6,
            year: 2026,
            status: 'payslip_generated',
            paid_amount: '9500.00',
            payments: [{ id: 'pay-1' }],
        }

        const calcSpy = jest.spyOn(SalaryService, 'applyPayslipCalculation')
        const result = await SalaryService.updateAndRecalculateSummary(paidSummary, {
            totalWorkingDays: 30,
            presentDays: 24,
            halfDays: 1,
            absentDays: 1,
            leaveDays: 0,
            totalWorkingHours: 200,
            totalExtraHours: 0,
            extraDays: 1,
            source: 'compiled',
        })

        expect(calcSpy).not.toHaveBeenCalled()
        expect(result).toBe(paidSummary)
    })

    it('does not double-count verified check-in rows with System Generated (Absent) remark as both Present and Absent', async () => {
        const junDays: any[] = []
        // June 2026 has 30 days (Sundays: 7, 14, 21, 28)
        for (let d = 1; d <= 30; d++) {
            const date = `2026-06-${String(d).padStart(2, '0')}`
            const dow = new Date(2026, 5, d).getDay()
            if (dow === 0) continue
            if (d === 9) {
                junDays.push({
                    profile_id: 'emp-1',
                    date,
                    status: 'verified',
                    is_half_day: false,
                    is_extra_day: false,
                    check_in: new Date('2026-06-09T06:33:00Z'),
                    check_out: new Date('2026-06-09T12:30:00Z'),
                    working_hours: '5.95',
                    remarks: 'System Generated (Absent)',
                })
            } else if (d === 26) {
                junDays.push({
                    profile_id: 'emp-1',
                    date,
                    status: 'verified',
                    is_half_day: false,
                    is_extra_day: false,
                    check_in: null,
                    check_out: null,
                    working_hours: null,
                    remarks: 'System Generated (Absent)',
                })
            } else {
                junDays.push({
                    profile_id: 'emp-1',
                    date,
                    status: 'verified',
                    is_half_day: d === 30,
                    is_extra_day: false,
                    check_in: new Date(`${date}T04:30:00Z`),
                    check_out: new Date(`${date}T13:30:00Z`),
                    working_hours: '9.00',
                    remarks: null,
                })
            }
        }

        dbAny.query = {
            profiles: { findMany: jest.fn().mockResolvedValue([{ id: 'emp-1', full_name: 'Muhammad Raza', email: 'razamahboob2003@gmail.com' }]) },
            officeClosures: { findMany: jest.fn().mockResolvedValue([]) },
            attendance: { findMany: jest.fn().mockResolvedValue(junDays) },
            leaves: { findMany: jest.fn().mockResolvedValue([]) },
            monthlyAttendanceSummary: { findMany: jest.fn().mockResolvedValue([]) },
        }

        let insertedValues: any = null
        dbAny.insert = jest.fn().mockReturnValue({
            values: jest.fn().mockImplementation((vals: any) => {
                insertedValues = vals
                return { returning: jest.fn().mockResolvedValue([vals]) }
            }),
        })

        await SalaryService.compileMonthlyAttendance(6, 2026, 'emp-1')

        // 26 Mon-Sat days = 24 Present (incl. Jun 09) + 1 Half (Jun 30) + 1 Absent (Jun 26)
        expect(insertedValues.total_present_days).toBe(24)
        expect(insertedValues.total_half_days).toBe(1)
        expect(insertedValues.total_absent_days).toBe(1)
    })

    it('updates stale carry-forward amount even when a future month is paid if source carry-forward changed', async () => {
        const maySummary = {
            id: 'sum-may',
            profile_id: 'emp-1',
            month: 5,
            year: 2026,
            status: 'payslip_generated',
            total_working_days: 31,
            total_present_days: 24,
            total_absent_days: 0,
            total_half_days: 1,
            salary_breakdown: { extra_days: 1, source: 'compiled' },
        }
        const paidJunSummary = {
            id: 'sum-jun',
            profile_id: 'emp-1',
            month: 6,
            year: 2026,
            status: 'payslip_generated',
            paid_amount: '9500.00',
            payments: [{ id: 'pay-jun' }],
        }
        const salarySetup = {
            basic_salary: '9500.00',
            hra: '0',
            da: '0',
            ta: '0',
            special_allowance: '0',
            incentive: '0',
            other_deductions: '0',
        }

        let selectCall = 0
        const deletedCFs: any[] = []
        const insertedCFs: any[] = []

        const mockClient: any = {
            query: {
                monthlyAttendanceSummary: {
                    findMany: jest.fn().mockResolvedValue([paidJunSummary]),
                },
            },
            update: jest.fn().mockReturnValue({
                set: jest.fn().mockReturnValue({
                    where: jest.fn().mockImplementation(() => ({
                        returning: jest.fn().mockResolvedValue([{ id: 'sum-may' }]),
                    })),
                }),
            }),
            select: jest.fn().mockReturnValue({
                from: jest.fn().mockReturnValue({
                    where: jest.fn().mockImplementation(async () => {
                        selectCall++
                        if (selectCall === 1) return [] // reclaim check
                        if (selectCall === 2) return [{ amount: '10550.00', particulars: 'NET BANKING' }] // May advances after duplicate deleted
                        if (selectCall === 3) {
                            // Stale carry-forward from before duplicate was deleted (locked in paid June)
                            return [{
                                id: 'cf-stale',
                                amount: '11446.77',
                                status: 'adjusted',
                                adjusted_in_month: 6,
                                adjusted_in_year: 2026,
                            }]
                        }
                        return []
                    }),
                }),
            }),
            delete: jest.fn().mockReturnValue({
                where: jest.fn().mockImplementation(async (w: any) => {
                    deletedCFs.push(w)
                    return []
                }),
            }),
            insert: jest.fn().mockReturnValue({
                values: jest.fn().mockImplementation(async (v: any) => {
                    insertedCFs.push(v)
                    return []
                }),
            }),
        }

        await SalaryService.applyPayslipCalculation({
            summary: maySummary,
            salarySetup,
            resetPaymentFields: false,
            cascade: true,
            client: mockClient,
        })

        expect(deletedCFs).toHaveLength(1)
        expect(insertedCFs).toHaveLength(1)
        expect(insertedCFs[0]).toMatchObject({
            date: '2026-06-01',
            amount: '896.77',
            status: 'pending',
            particulars: 'Salary deficit carry-forward from May 2026 payslip',
        })
    })
})

describe('SalaryService.compileMonthlyAttendance joining_date exclusion', () => {
    const originalDb = { ...db }

    afterEach(() => {
        Object.assign(db, originalDb)
        jest.restoreAllMocks()
    })

    it('excludes all days strictly before joining_date including weekly offs and holidays, and skips full pre-joining months on bulk compile', async () => {
        const insertedValues: any[] = []
        const raginiPresentDates = [
            '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14',
            '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21',
            '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28',
            '2026-11-30',
        ]
        const mockAttendance = [
            // Suppose an accidental pre-joining absent row existed on Nov 5 — must be ignored
            { profile_id: 'ragini-1', date: '2026-11-05', status: 'absent', check_in: null, check_out: null, working_hours: null, is_half_day: false, is_extra_day: false, remarks: 'System Generated (Absent)' },
            ...raginiPresentDates.map(date => ({
                profile_id: 'ragini-1',
                date,
                status: 'verified',
                check_in: `${date}T04:30:00Z`,
                check_out: `${date}T13:30:00Z`,
                working_hours: '9.00',
                is_half_day: false,
                is_extra_day: false,
                remarks: null,
            })),
        ]

        ;(db as any).query = {
            profiles: {
                findMany: jest.fn().mockResolvedValue([
                    { id: 'ragini-1', full_name: 'Ragini Yadav', email: 'raginirabindrakiran05@gmail.com', joining_date: '2026-11-10' },
                ]),
            },
            officeClosures: {
                findMany: jest.fn().mockResolvedValue([
                    // Holiday before joining date must NOT reduce deduction / pay before joining
                    { date: '2026-11-04', reason: 'Pre-joining Festival' },
                ]),
            },
            attendance: {
                findMany: jest.fn().mockResolvedValue(mockAttendance),
            },
            leaves: {
                findMany: jest.fn().mockResolvedValue([
                    // Leave before joining date must NOT count as paid leave
                    { profile_id: 'ragini-1', start_date: '2026-11-02', end_date: '2026-11-03', status: 'approved', is_half_day: false },
                ]),
            },
            monthlyAttendanceSummary: {
                findMany: jest.fn().mockResolvedValue([]),
            },
        }
        ;(db as any).insert = jest.fn().mockReturnValue({
            values: jest.fn().mockImplementation((val: any) => {
                insertedValues.push(val)
                return {
                    returning: jest.fn().mockResolvedValue([{ id: 'new-sum', ...val }]),
                }
            }),
        })

        // Bulk compile Oct 2026: Ragini joined 2026-11-10, so no Oct draft should be created
        const octResults = await SalaryService.compileMonthlyAttendance(10, 2026)
        expect(octResults).toHaveLength(0)

        // Bulk compile Nov 2026: Nov 1-9 (7 weekdays/Sat + 2 Sundays + Nov 4 Holiday + Nov 2-3 Leave) => 9 pre-joining days, 0 absent, 18 present
        const novResults = await SalaryService.compileMonthlyAttendance(11, 2026)
        expect(novResults).toHaveLength(1)
        expect(insertedValues[0]).toMatchObject({
            profile_id: 'ragini-1',
            month: 11,
            year: 2026,
            total_working_days: 30,
            total_present_days: 18,
            total_absent_days: 0,
            total_half_days: 0,
            total_leaves: 0,
            salary_breakdown: expect.objectContaining({
                pre_joining_days: 9,
                joining_date: '2026-11-10',
                extra_days: 0,
            }),
        })
    })
})

