/** @jest-environment node */

jest.mock('@/lib/db', () => ({
  db: {
    query: {
      profiles: { findFirst: jest.fn() },
    },
    update: jest.fn(),
  },
}))

jest.mock('@/lib/cache/smart-cache', () => ({
  SmartCache: {
    getOfficeSettingsCached: jest.fn(),
    getOfficeLocationsCached: jest.fn(),
  },
}))

import { SalaryService } from '@/lib/services/salary.service'
import { requireTenantId } from '@/lib/tenant/guards'
import { db } from '@/lib/db'

describe('Develop port: joining-date proration, passbook ledger & tenant guards', () => {
  describe('requireTenantId guard', () => {
    it('returns tenantId when context is trusted', () => {
      expect(requireTenantId({ tenant: { trusted: true, tenantId: 'tenant-abc' } })).toBe('tenant-abc')
    })

    it('throws FORBIDDEN when tenant context is missing or untrusted', () => {
      expect(() => requireTenantId({ tenant: null })).toThrow(/workspace context/i)
      expect(() => requireTenantId({ tenant: { trusted: false, tenantId: 'tenant-abc' } })).toThrow(/workspace context/i)
      expect(() => requireTenantId({ tenant: { trusted: true, tenantId: '' } })).toThrow(/workspace context/i)
    })
  })

  describe('calculatePayslipAmounts proration & statutory compliance', () => {
    it('prorates mid-month joiner earnings strictly for eligible working days (21/30)', () => {
      const result = SalaryService.calculatePayslipAmounts({
        salarySetup: {
          basic_salary: 8000,
          hra: 0,
          da: 0,
          ta: 0,
          special_allowance: 0,
          incentive: 0,
          other_deductions: 0,
        },
        totalWorkingDays: 30,
        absentDays: 0,
        halfDays: 0,
        extraDays: 0,
        preJoiningDays: 9,
        joiningDate: '2026-11-10',
        multiplier: 1,
        advances: [],
      })

      expect(result.eligibleWorkingDays).toBe(21)
      expect(result.grossSalary).toBe(5600)
      expect(result.salaryBreakdownBase.monthly_basic_salary).toBe(8000)
      expect(result.salaryBreakdownBase.basic_salary).toBe(5600)
      expect(result.salaryBreakdownBase.pre_joining_deduction).toBe(0)
      expect(result.absenceDeduction).toBe(0)
      expect(result.netSalary).toBe(5600)
      expect(result.actualTakeHome).toBe(5600)
    })

    it('absorbs rounding diff on basic_salary and combines flat bonus, extra day, extra shift & PF/ESI', () => {
      const result = SalaryService.calculatePayslipAmounts({
        salarySetup: {
          basic_salary: 10000,
          hra: 2500,
          da: 1000,
          ta: 500,
          special_allowance: 1000,
          incentive: 0,
          other_deductions: 200,
          pf_enabled: true,
          pf_mode: 'statutory',
          pf_employee_rate: 12,
          pf_employer_rate: 12,
          pf_ceiling_enabled: true,
          esi_enabled: true,
          esi_mode: 'statutory',
          esi_employee_rate: 0.75,
          esi_employer_rate: 3.25,
          esi_limit_enabled: true,
        },
        totalWorkingDays: 30,
        absentDays: 1,
        halfDays: 0,
        extraDays: 1,
        extraShiftFull: 1,
        extraShiftHalf: 0,
        extraShiftEquivalentDays: 1,
        preJoiningDays: 10,
        joiningDate: '2026-11-11',
        multiplier: 1,
        bonusAmount: 1000,
        bonusTitle: 'Festival Bonus',
        companyPfEnabled: true,
        companyEsiEnabled: true,
        advances: [{ amount: 500, particulars: 'Cash Advance' }],
      })

      const bd = result.salaryBreakdownBase
      expect(bd.eligible_working_days).toBe(20)
      const componentSum = Number(
        (bd.basic_salary + bd.hra + bd.da + bd.ta + bd.special_allowance + bd.incentive).toFixed(2)
      )
      expect(componentSum).toBe(10000) // 15000 * 20/30 = 10000
      expect(bd.monthly_bonus).toBe(1000) // flat bonus
      expect(bd.extra_day_payment).toBe(500) // 15000 / 30
      expect(bd.extra_shift_payment).toBe(500) // 15000 / 30
      expect(bd.pf_enabled).toBe(true)
      expect(bd.pf_employee).toBeGreaterThan(0)
      expect(bd.esi_enabled).toBe(true)
      expect(bd.esi_employee).toBeGreaterThan(0)
      expect(result.netSalary).toBeCloseTo(
        bd.gross_salary + bd.extra_day_payment + bd.extra_shift_payment - bd.absence_deduction - 200 - bd.statutory_deductions,
        2
      )
      expect(result.actualTakeHome).toBeCloseTo(result.netSalary - 500, 2)
    })

    it('waives bonus, PF/ESI, and other deductions when entire month is pre-joining', () => {
      const result = SalaryService.calculatePayslipAmounts({
        salarySetup: {
          basic_salary: 12000,
          hra: 0,
          da: 0,
          ta: 0,
          special_allowance: 0,
          incentive: 0,
          other_deductions: 500,
          pf_enabled: true,
          esi_enabled: true,
        },
        totalWorkingDays: 30,
        absentDays: 0,
        halfDays: 0,
        extraDays: 0,
        preJoiningDays: 30,
        joiningDate: '2026-12-01',
        multiplier: 1,
        bonusAmount: 1000,
        companyPfEnabled: true,
        companyEsiEnabled: true,
        advances: [],
      })

      expect(result.isEntireMonthPreJoining).toBe(true)
      expect(result.salaryBreakdownBase.monthly_bonus).toBe(0)
      expect(result.salaryBreakdownBase.pf_employee).toBe(0)
      expect(result.salaryBreakdownBase.esi_employee).toBe(0)
      expect(result.salaryBreakdownBase.other_deductions).toBe(0)
      expect(result.netSalary).toBe(0)
      expect(result.actualTakeHome).toBe(0)
    })
  })

  describe('buildPassbookLedger', () => {
    it('includes bonuses, extra days/shifts, PF/ESI, skips synthetic CF advance rows, and balances exactly', () => {
      const ledger = SalaryService.buildPassbookLedger({
        summaries: [
          {
            id: 's-may',
            month: 5,
            year: 2026,
            total_present_days: 24,
            total_absent_days: 0,
            total_half_days: 0,
            total_leaves: '1.5',
            gross_salary: '10000.00',
            absence_deduction: '100.00',
            net_salary: '9600.00',
            advance_recovery: '10000.00',
            take_home: '0.00',
            salary_breakdown: {
              gross_salary: 9500,
              extra_day_payment: 200,
              extra_shift_payment: 300,
              other_deductions: 100,
              pf_employee: 200,
              esi_employee: 0,
              statutory_deductions: 200,
              carry_forward: 400,
            },
            payments: [],
          },
          {
            id: 's-jun',
            month: 6,
            year: 2026,
            total_present_days: 26,
            total_absent_days: 0,
            total_half_days: 0,
            total_leaves: '0',
            gross_salary: '9500.00',
            absence_deduction: '0.00',
            net_salary: '9500.00',
            advance_recovery: '400.00',
            take_home: '9100.00',
            salary_breakdown: {
              gross_salary: 9500,
              advance_recovery: 0,
              carry_forward_recovery: 400,
              total_advance_recovery: 400,
              carry_forward: 0,
            },
            payments: [
              {
                id: 'p-1',
                amount: '5000.00',
                paid_mode: 'bank_transfer',
                pay_date: '2026-07-05',
                pay_reference_no: 'UTR123',
              },
            ],
          },
        ],
        advances: [
          {
            id: 'a-1',
            date: '2026-05-20',
            amount: '10000.00',
            particulars: 'Bank Transfer Advance',
            status: 'adjusted',
            adjusted_in_month: 5,
            adjusted_in_year: 2026,
          },
          {
            id: 'a-cf',
            date: '2026-06-01',
            amount: '400.00',
            particulars: 'Salary deficit carry-forward from May 2026 payslip',
            status: 'adjusted',
            adjusted_in_month: 6,
            adjusted_in_year: 2026,
          },
        ],
      })

      // Synthetic carry-forward advance must NOT appear as a fresh cash advance row
      expect(ledger.entries.map(e => e.id)).toEqual(['adv-a-1', 'sal-s-may', 'sal-s-jun', 'pay-p-1'])
      expect(ledger.entries[1].grossEarning).toBe(10000) // 9500 + 200 + 300
      expect(ledger.entries[1].deduction).toBe(400) // 100 absence + 100 other + 200 PF
      expect(ledger.entries[1].carryForwardGenerated).toBe(400)
      expect(ledger.summary.totalAdvancesTaken).toBe(10000)
      expect(ledger.summary.totalTakeHome).toBe(9100)
      expect(ledger.summary.totalCarryForwardGenerated).toBe(400)
      expect(ledger.summary.totalPaid).toBe(5000)
      // (9600 + 9500) - 10000 - 5000 = 4100
      expect(ledger.summary.closingBalance).toBe(4100)
    })
  })

  describe('tenant isolation checks', () => {
    it('rejects cross-tenant profileId in upsertSalarySetup', async () => {
      ;(db.query.profiles.findFirst as jest.Mock).mockResolvedValueOnce(null)

      await expect(
        SalaryService.upsertSalarySetup({
          profileId: '00000000-0000-4000-8000-000000000099',
          tenantId: 'tenant-A',
          basicSalary: '10000',
          hra: '0',
          da: '0',
          ta: '0',
          specialAllowance: '0',
          incentive: '0',
          otherDeductions: '0',
          effectiveFromMonth: 11,
          effectiveFromYear: 2026,
          joiningDate: '2026-11-10',
          createdBy: '00000000-0000-4000-8000-000000000001',
        })
      ).rejects.toThrow(/not found in this workspace/i)
    })

    it('rejects cross-tenant profileId in getEmployeePassbookLedger', async () => {
      ;(db.query.profiles.findFirst as jest.Mock).mockResolvedValueOnce(null)

      await expect(
        SalaryService.getEmployeePassbookLedger({
          tenantId: 'tenant-A',
          profileId: '00000000-0000-4000-8000-000000000099',
        })
      ).rejects.toThrow(/not found in this workspace/i)
    })
  })
})
