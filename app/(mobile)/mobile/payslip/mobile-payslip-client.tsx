"use client"

import { useState } from "react"
import { motion } from "framer-motion"
import { format } from "date-fns"
import { trpc } from "@/lib/trpc/client"
import { useRouter } from "next/navigation"
import {
    Receipt,
    FileText,
    TrendingDown,
    TrendingUp,
    Loader2,
    Download,
    CheckCircle,
    Lock,
    ShieldAlert,
    ArrowLeft,
    ArrowDownLeft,
    ArrowUpRight,
    ChevronDown,
    ChevronUp,
    Wallet,
    CreditCard,
    HandCoins
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { addTenantPdfHeader } from "@/lib/report-utils"


const containerVars = {
    hidden: { opacity: 0 },
    show: {
        opacity: 1,
        transition: { staggerChildren: 0.1 }
    }
}

const itemVars = {
    hidden: { opacity: 0, y: 20 },
    show: { opacity: 1, y: 0 }
}

const MONTHS = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
]

const formatCurr = (amount: number | string | null | undefined) => {
    const num = Number(amount) || 0
    const hasFraction = Math.abs(num % 1) > 0.004
    return new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        minimumFractionDigits: hasFraction ? 2 : 0,
        maximumFractionDigits: 2,
    }).format(num)
}

const formatShortDate = (dateStr?: string | null) => {
    if (!dateStr) return '—'
    const d = new Date(`${dateStr.slice(0, 10)}T00:00:00`)
    if (isNaN(d.getTime())) return dateStr
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' })
}

const numberToWords = (num: number): string => {
    if (num === 0) return 'Zero'
    const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
        'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
    const scales = ['', 'Thousand', 'Lakh', 'Crore']

    const absNum = Math.abs(Math.round(num))
    if (absNum === 0) return 'Zero'

    const groups: number[] = []
    let remaining = absNum
    groups.push(remaining % 1000)
    remaining = Math.floor(remaining / 1000)
    while (remaining > 0) {
        groups.push(remaining % 100)
        remaining = Math.floor(remaining / 100)
    }

    const twoDigitToWords = (n: number): string => {
        if (n === 0) return ''
        if (n < 20) return ones[n]
        return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '')
    }

    const threeDigitToWords = (n: number): string => {
        if (n === 0) return ''
        const h = Math.floor(n / 100)
        const rest = n % 100
        let result = ''
        if (h > 0) result = ones[h] + ' Hundred'
        if (rest > 0) result += (h > 0 ? ' ' : '') + twoDigitToWords(rest)
        return result
    }

    const parts: string[] = []
    for (let i = groups.length - 1; i >= 0; i--) {
        if (groups[i] === 0) continue
        const words = i === 0 ? threeDigitToWords(groups[i]) : twoDigitToWords(groups[i])
        if (words) parts.push(words + (scales[i] ? ' ' + scales[i] : ''))
    }

    return (num < 0 ? 'Minus ' : '') + parts.join(' ') + ' Rupees Only'
}

export function MobilePayslipClient({ profile }: { profile: any }) {
    // Default to last completed month
    const currentDate = new Date()
    let defaultMonth = currentDate.getMonth()
    let defaultYear = currentDate.getFullYear()
    if (defaultMonth === 0) {
        defaultMonth = 12
        defaultYear -= 1
    }

    const router = useRouter()
    const [activeTab, setActiveTab] = useState<"monthly" | "passbook">("monthly")
    const [month, setMonth] = useState<number>(defaultMonth)
    const [year, setYear] = useState<number>(defaultYear)
    const [isDownloading, setIsDownloading] = useState<string | null>(null)
    const [periodPreset, setPeriodPreset] = useState<"all" | "last6" | "fy">("all")
    const [txnTypeFilter, setTxnTypeFilter] = useState<"all" | "salary" | "advance" | "payment">("all")
    const [expandedTxnId, setExpandedTxnId] = useState<string | null>(null)
    const [isExportingPassbookPdf, setIsExportingPassbookPdf] = useState(false)

    // Compute passbook period bounds from preset
    const passbookPeriodInput = (() => {
        if (periodPreset === "all") return undefined
        if (periodPreset === "last6") {
            const end = new Date()
            const start = new Date(end.getFullYear(), end.getMonth() - 5, 1)
            return {
                fromMonth: start.getMonth() + 1,
                fromYear: start.getFullYear(),
                toMonth: end.getMonth() + 1,
                toYear: end.getFullYear(),
            }
        }
        // Apr-Mar financial year
        const now = new Date()
        const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1
        return {
            fromMonth: 4,
            fromYear: fyStartYear,
            toMonth: 3,
            toYear: fyStartYear + 1,
        }
    })()

    // Load tenant business branding for PDF letterhead
    const { data: orgData } = trpc.organization.getBranding.useQuery(undefined, {
        staleTime: 5 * 60 * 1000,
        refetchOnWindowFocus: false,
    })

    // Check if payslips are accessible
    const { data: payslipAccess, isLoading: isAccessLoading } = trpc.salary.getPayslipAccessSettings.useQuery()
    const isAccessible = payslipAccess ? payslipAccess.isAccessible !== false : true

    const { data: payslips, isLoading, isFetching } = trpc.salary.getMyPayslips.useQuery(
        { month, year },
        { enabled: isAccessible }
    )
    const { data: paybook, isLoading: isPaybookLoading } = trpc.salary.getMyPaybook.useQuery(
        passbookPeriodInput,
        { enabled: isAccessible && activeTab === "passbook" }
    )

    const passbookEntries = paybook?.entries || []
    const filteredPassbookEntries = txnTypeFilter === "all"
        ? passbookEntries
        : passbookEntries.filter((e: any) => e.type === txnTypeFilter)
    const passbookSummary = paybook?.summary || {
        openingBalance: 0,
        closingBalance: 0,
        totalGrossEarning: 0,
        totalDeductions: 0,
        totalNetEarning: 0,
        totalTakeHome: 0,
        totalAdvancesTaken: 0,
        totalAdvanceRecovered: 0,
        totalCarryForwardGenerated: 0,
        totalPaid: 0,
        pendingAdvanceBalance: 0,
    }

    const months = Array.from({ length: 12 }, (_, i) => ({
        value: i + 1,
        label: format(new Date(2024, i, 1), "MMMM")
    }))

    const years = Array.from({ length: 5 }, (_, i) => year - 2 + i)

    // No top-level breakdown needed as details are rendered inline in the list cards

    const handleDownloadPdf = async (slip: any, e: React.MouseEvent) => {
        e.stopPropagation();
        setIsDownloading(slip.id);
        
        try {
            const bd = slip.salary_breakdown as Record<string, any>;
            const monthName = MONTHS[slip.month - 1];
            
            const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
                import('jspdf'),
                import('jspdf-autotable'),
            ]);
            
            const doc = new jsPDF();
            
            const monthDaysCount = Number(bd?.total_working_days ?? slip.total_working_days ?? new Date(slip.year, slip.month, 0).getDate());
            const eligibleWorkingDays = bd?.eligible_working_days !== undefined
                ? Number(bd.eligible_working_days)
                : Math.max(0, monthDaysCount - Number(bd?.pre_joining_days || 0));
            const isProrated = Number(bd?.pre_joining_days || 0) > 0;
            const monthlyBasic = Number(bd?.monthly_basic_salary ?? bd?.basic_salary ?? 0);
            const proratedSuffix = isProrated ? ` (${eligibleWorkingDays} Days)` : '';

            // Add official tenant business letterhead with logo, address & GSTIN
            const startY = await addTenantPdfHeader(doc, orgData?.branding, {
                title: "SALARY SLIP",
                subtitle: `For the month of ${monthName} ${slip.year}`,
            });
            
            const tableBodyRows = [
                ['Employee Name', profile.full_name || '—', 'Working Days', String(eligibleWorkingDays)],
                ['Designation', profile.designation?.name || '—', 'Present Days', slip.total_present_days ?? '—'],
                ['Email', profile.email || '—', 'Half Days', bd?.half_days || '0'],
                ['Month / Year', `${monthName} ${slip.year} (${monthDaysCount} Days)`, 'Leaves', slip.total_leaves != null ? String(Number(slip.total_leaves)) : '—'],
                ['Basic (Monthly)', `Rs. ${monthlyBasic.toFixed(2)}`, 'Absent Days', bd?.absent_days ?? '0'],
                ['Status', slip.paid_mode ? 'Paid' : 'Unpaid', 'Extra Days', bd?.extra_days || '0'],
            ];

            autoTable(doc, {
                startY: startY,
                body: tableBodyRows,
                theme: 'grid',
                styles: { fontSize: 9, cellPadding: 3 },
                columnStyles: {
                    0: { fontStyle: 'bold', fillColor: [245, 245, 245] },
                    2: { fontStyle: 'bold', fillColor: [245, 245, 245] }
                }
            });
            
            const eItems = bd ? [
                { label: isProrated ? `Salary (${eligibleWorkingDays} Days)` : 'Basic Salary', amount: bd.basic_salary },
                { label: `HRA${proratedSuffix}`, amount: bd.hra },
                { label: `DA${proratedSuffix}`, amount: bd.da },
                { label: `TA${proratedSuffix}`, amount: bd.ta },
                { label: `Special Allowance${proratedSuffix}`, amount: bd.special_allowance },
                { label: `Incentive${proratedSuffix}`, amount: bd.incentive },
                ...(Number(bd.monthly_bonus) > 0 ? [{ label: bd.bonus_title || 'Monthly Bonus / Incentive', amount: bd.monthly_bonus }] : []),
                ...(Number(bd.extra_day_payment) > 0 ? [{ label: 'Extra Days Payment', amount: bd.extra_day_payment }] : []),
                ...(Number(bd.extra_shift_payment) > 0 ? [{ label: `Extra Shift Pay (${bd.extra_shift_equivalent_days || 1} shifts)`, amount: bd.extra_shift_payment }] : []),
            ].filter(ev => Number(ev.amount) > 0) : [];
            
            const dItems = bd ? [
                ...(bd.absent_deduction !== undefined
                    ? [
                        { 
                            label: `Absent Deduction${Number(bd.absent_deduction_multiplier) > 1 ? ` (${bd.absent_deduction_multiplier}x)` : ''}`, 
                            amount: bd.absent_deduction 
                        },
                        { label: 'Half Day Deduction', amount: bd.half_day_deduction },
                      ]
                    : [
                        { label: 'Absence Deduction', amount: bd.absence_deduction }
                      ]
                ),
                ...(Number(bd.pf_employee) > 0 ? [{ label: `Provident Fund (PF)${bd.pf_uan ? ` • UAN ${bd.pf_uan}` : ''}`, amount: bd.pf_employee }] : []),
                ...(Number(bd.esi_employee) > 0 ? [{ label: `ESI Contribution${bd.esi_number ? ` • IP ${bd.esi_number}` : ''}`, amount: bd.esi_employee }] : []),
                { label: 'Other Deductions', amount: bd.other_deductions },
                ...(bd.carry_forward_recovery !== undefined
                    ? [
                        ...(Number(bd.carry_forward_recovery) > 0 ? [{ label: 'Salary Deficit Carry-Forward', amount: bd.carry_forward_recovery }] : []),
                        ...(Number(bd.advance_recovery) > 0 ? [{ label: 'Advance Recovery', amount: bd.advance_recovery }] : []),
                      ]
                    : [
                        ...(Number(bd.advance_recovery) > 0 ? [{ label: 'Advance Recovery', amount: bd.advance_recovery }] : []),
                      ]
                ),
            ].filter(ev => Number(ev.amount) > 0 || ['Absent Deduction', 'Half Day Deduction'].some(lbl => ev.label.startsWith(lbl))) : [];
            
            const tEarn = eItems.reduce((s, ev) => s + Number(ev.amount || 0), 0);
            const tDed = dItems.reduce((s, ev) => s + Number(ev.amount || 0), 0);
            
            const maxRows = Math.max(eItems.length, dItems.length);
            const tableBody: any[] = [];
            for (let i = 0; i < maxRows; i++) {
                tableBody.push([
                    eItems[i]?.label || '',
                    eItems[i] ? `Rs. ${Number(eItems[i].amount).toFixed(2)}` : '',
                    dItems[i]?.label || '',
                    dItems[i] ? `Rs. ${Number(dItems[i].amount).toFixed(2)}` : ''
                ]);
            }
            
            tableBody.push([
                { content: 'Total Earnings', styles: { fontStyle: 'bold' } },
                { content: `Rs. ${Number(tEarn).toFixed(2)}`, styles: { fontStyle: 'bold' } },
                { content: 'Total Deductions', styles: { fontStyle: 'bold' } },
                { content: `Rs. ${Number(tDed).toFixed(2)}`, styles: { fontStyle: 'bold' } }
            ]);
            
            let finalY = (doc as any).lastAutoTable.finalY + 10;
            
            autoTable(doc, {
                startY: finalY,
                head: [['Earnings', 'Amount', 'Deductions', 'Amount']],
                body: tableBody,
                theme: 'grid',
                headStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0], fontStyle: 'bold' },
                styles: { fontSize: 9, cellPadding: 3 },
                columnStyles: {
                    1: { halign: 'right' },
                    3: { halign: 'right' }
                }
            });
            
            finalY = (doc as any).lastAutoTable.finalY + 15;
            
            doc.setFontSize(16);
            doc.setFont('helvetica', 'bold');
            doc.text(`NET PAY: Rs. ${Number(slip.take_home).toFixed(2)}`, 14, finalY);
            
            doc.setFontSize(9);
            doc.setFont('helvetica', 'italic');
            doc.text(`(${numberToWords(Number(slip.take_home))})`, 14, finalY + 6);

            if (slip.paid_mode) {
                const paymentTableBody = [
                    ['Payment Mode', slip.paid_mode.replace('_', ' ').toUpperCase(), 'Payment Date', slip.pay_date || '—'],
                ];
                if (slip.pay_reference_no || slip.payment_remarks) {
                    paymentTableBody.push([
                        'Reference No', slip.pay_reference_no || '—',
                        'Remarks', slip.payment_remarks || '—'
                    ]);
                }

                autoTable(doc, {
                    startY: finalY + 14,
                    head: [[{ content: 'Payment Information', colSpan: 4, styles: { fontStyle: 'bold', fillColor: [240, 240, 240] } }]],
                    body: paymentTableBody,
                    theme: 'grid',
                    styles: { fontSize: 9, cellPadding: 3 },
                    columnStyles: {
                        0: { fontStyle: 'bold', fillColor: [245, 245, 245] },
                        2: { fontStyle: 'bold', fillColor: [245, 245, 245] }
                    }
                });
            }
            
            // Add custom payslip notes / disclaimer footer if configured
            if (orgData?.branding?.payslipNotes) {
                const pageHeight = (doc as any).internal?.pageSize?.getHeight() || 297;
                doc.setFontSize(8);
                doc.setFont('helvetica', 'italic');
                doc.setTextColor(148, 163, 184);
                doc.text(orgData.branding.payslipNotes, 14, pageHeight - 12);
            }

            const fileName = `Salary_Slip_${profile.full_name?.replace(/\s+/g, '_')}_${monthName}_${slip.year}.pdf`;
            doc.save(fileName);
        } catch (error) {
            console.error("Failed to generate PDF", error);
        } finally {
            setIsDownloading(null);
        }
    }



    const handleExportPassbookPdf = async () => {
        if (!paybook) return
        setIsExportingPassbookPdf(true)
        try {
            const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
                import('jspdf'),
                import('jspdf-autotable'),
            ])
            const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
            const periodLabel = periodPreset === 'all' ? 'All Periods' : periodPreset === 'last6' ? 'Last 6 Months' : 'Current FY (Apr–Mar)'
            const startY = await addTenantPdfHeader(doc, orgData?.branding, {
                title: "SALARY PASSBOOK",
                subtitle: `${profile.full_name || profile.email} · ${periodLabel}`,
            })

            const rows = filteredPassbookEntries.map((e: any) => {
                const totalDed = e.type === 'salary' ? Number((e.deduction + e.advanceRecovered).toFixed(2)) : 0
                return [
                    formatShortDate(e.date),
                    `${e.title}\n${e.particulars || ''}`,
                    e.type === 'salary' ? formatCurr(e.grossEarning) : '—',
                    e.type === 'salary' && totalDed > 0 ? `-${formatCurr(totalDed)}` : '—',
                    e.type === 'salary' ? formatCurr(e.takeHome) : '—',
                    e.type === 'salary' && e.carryForwardGenerated > 0 ? formatCurr(e.carryForwardGenerated) : '—',
                    e.type === 'advance' ? `-${formatCurr(e.advanceTaken)}` : e.type === 'payment' ? `-${formatCurr(e.paidAmount)}` : '—',
                    formatCurr(e.runningBalance),
                ]
            })

            const totalCombinedDed = Number((passbookSummary.totalDeductions + passbookSummary.totalAdvanceRecovered).toFixed(2))
            rows.push([
                'TOTAL',
                'Period Summary',
                formatCurr(passbookSummary.totalGrossEarning),
                totalCombinedDed > 0 ? `-${formatCurr(totalCombinedDed)}` : '—',
                formatCurr(passbookSummary.totalTakeHome),
                passbookSummary.totalCarryForwardGenerated > 0 ? formatCurr(passbookSummary.totalCarryForwardGenerated) : '—',
                `-${formatCurr(passbookSummary.totalAdvancesTaken + passbookSummary.totalPaid)}`,
                formatCurr(passbookSummary.closingBalance),
            ])

            autoTable(doc, {
                startY,
                head: [['Date', 'Type & Particulars', 'Gross Earning', 'Deduction (incl. Adv)', 'Net Salary', 'CF Value', 'Adv / Paid (Dr -)', 'Balance']],
                body: rows,
                theme: 'grid',
                headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8 },
                styles: { fontSize: 7.5, cellPadding: 2.2 },
                columnStyles: {
                    2: { halign: 'right' },
                    3: { halign: 'right' },
                    4: { halign: 'right', fontStyle: 'bold' },
                    5: { halign: 'right' },
                    6: { halign: 'right' },
                    7: { halign: 'right', fontStyle: 'bold' },
                },
            })

            doc.save(`Salary_Passbook_${(profile.full_name || 'Staff').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`)
        } finally {
            setIsExportingPassbookPdf(false)
        }
    }

    if (!isAccessLoading && !isAccessible) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh] px-6 text-center space-y-4">
                <div className="w-16 h-16 rounded-3xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center shadow-inner">
                    <Lock className="w-8 h-8 text-amber-600" />
                </div>
                <div className="space-y-1">
                    <h2 className="text-lg font-bold text-foreground">Payslip Access Disabled</h2>
                    <p className="text-xs text-muted-foreground max-w-xs leading-relaxed">
                        Payslip and Salary Book features have been disabled by your workspace administrator. Please contact HR or your admin for any inquiries.
                    </p>
                </div>
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() => router.push('/mobile')}
                    className="gap-2 text-xs font-semibold rounded-xl"
                >
                    <ArrowLeft className="w-3.5 h-3.5" /> Back to Dashboard
                </Button>
            </div>
        )
    }

    return (
        <div className="flex flex-col h-[calc(100dvh-5rem-5rem)] -mx-4 -mt-4 bg-slate-50 dark:bg-slate-950">
            {/* Fixed Top Section */}
            <div className="flex-none px-4 pt-3 pb-3 space-y-3 z-10 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 shadow-sm relative">
                {/* Header */}
                <header className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                        <Receipt className="w-5 h-5 text-orange-500 shrink-0" />
                        <h1 className="text-lg font-black tracking-tight truncate">
                            My PaySlips
                        </h1>
                    </div>
                    {activeTab === "passbook" && (
                        <div className="flex items-center gap-1.5 shrink-0">
                            <span className="px-2 py-0.5 rounded-full bg-slate-200/70 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                                {filteredPassbookEntries.length} Txns
                            </span>
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-7 px-2.5 text-[11px] font-bold gap-1 rounded-lg"
                                onClick={handleExportPassbookPdf}
                                disabled={isExportingPassbookPdf || !paybook}
                            >
                                {isExportingPassbookPdf ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                                PDF
                            </Button>
                        </div>
                    )}
                </header>

                {/* Tabs switcher */}
                <div className="flex bg-slate-100 dark:bg-slate-900 p-1 rounded-xl">
                    <button
                        onClick={() => setActiveTab("monthly")}
                        className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${
                            activeTab === "monthly"
                                ? "bg-white dark:bg-slate-800 shadow text-orange-600 dark:text-orange-400"
                                : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                        }`}
                    >
                        Monthly Slips
                    </button>
                    <button
                        onClick={() => setActiveTab("passbook")}
                        className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-all ${
                            activeTab === "passbook"
                                ? "bg-white dark:bg-slate-800 shadow text-orange-600 dark:text-orange-400"
                                : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                        }`}
                    >
                        Salary Passbook
                    </button>
                </div>

                {/* Filters */}
                {activeTab === "monthly" && (
                    <motion.div variants={itemVars} initial="hidden" animate="show" className="flex items-center gap-3">
                        <div className="flex-1">
                            <Select value={month.toString()} onValueChange={(val) => setMonth(parseInt(val))}>
                                <SelectTrigger className="w-full bg-white dark:bg-slate-900 border-none shadow-sm rounded-xl h-11 font-bold">
                                    <SelectValue placeholder="Month" />
                                </SelectTrigger>
                                <SelectContent className="rounded-xl border-none shadow-xl">
                                    {months.map(m => (
                                        <SelectItem key={m.value} value={m.value.toString()} className="font-medium">
                                            {m.label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="w-32">
                            <Select value={year.toString()} onValueChange={(val) => setYear(parseInt(val))}>
                                <SelectTrigger className="w-full bg-white dark:bg-slate-900 border-none shadow-sm rounded-xl h-11 font-bold">
                                    <SelectValue placeholder="Year" />
                                </SelectTrigger>
                                <SelectContent className="rounded-xl border-none shadow-xl">
                                    {years.map(y => (
                                        <SelectItem key={y} value={y.toString()} className="font-medium">
                                            {y}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </motion.div>
                )}
            </div>

            {/* Scrollable List */}
            <div className="flex-1 overflow-y-auto px-2.5 pb-4 pt-4 space-y-4 hide-scrollbar">
                {activeTab === "monthly" ? (
                    <div className="space-y-4">

                        {isLoading || isFetching ? (
                            <div className="flex flex-col items-center justify-center min-h-[280px] p-6 bg-white dark:bg-slate-900 border dark:border-slate-800 rounded-[1.5rem] shadow-sm space-y-4">
                                <div className="relative flex items-center justify-center">
                                    {/* Spinner animation */}
                                    <motion.div
                                        animate={{ rotate: 360 }}
                                        transition={{ repeat: Infinity, duration: 1.2, ease: "linear" }}
                                        className="w-12 h-12 rounded-full border-4 border-slate-100 dark:border-slate-800 border-t-orange-500 dark:border-t-orange-400"
                                    />
                                    {/* Inner glowing core */}
                                    <div className="absolute w-4 h-4 rounded-full bg-orange-500/20 dark:bg-orange-400/20 blur-sm animate-pulse" />
                                </div>
                                <div className="text-center space-y-1">
                                    <h4 className="text-sm font-black text-slate-800 dark:text-slate-200 tracking-wide animate-pulse">
                                        Fetching Payslip Data...
                                    </h4>
                                    <p className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                                        Connecting to database
                                    </p>
                                </div>
                            </div>
                        ) : !payslips || payslips.length === 0 ? (
                            <motion.div
                                initial={{ opacity: 0, scale: 0.95 }}
                                animate={{ opacity: 1, scale: 1 }}
                                className="bg-white dark:bg-slate-900 border dark:border-slate-800 rounded-[1.5rem] p-8 text-center flex flex-col items-center justify-center min-h-[200px]"
                            >
                                <div className="w-16 h-16 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mb-4">
                                    <Receipt className="w-8 h-8 text-slate-400" />
                                </div>
                                <h3 className="text-base font-black text-slate-900 dark:text-white mb-1">No PaySlips Found</h3>
                                <p className="text-[13px] font-medium text-slate-500 max-w-[220px] leading-snug">
                                    No salary slips have been generated for {MONTHS[month - 1]} {year} yet.
                                </p>
                            </motion.div>
                        ) : (
                            <motion.div variants={containerVars} initial="hidden" animate="show" className="space-y-3">
                                {payslips.map((slip: any) => {
                                    const bd = slip.salary_breakdown as Record<string, any> | null
                                    const monthDaysCount = Number(bd?.total_working_days ?? slip.total_working_days ?? new Date(slip.year, slip.month, 0).getDate())
                                    const eligibleDays = bd?.eligible_working_days !== undefined
                                        ? Number(bd.eligible_working_days)
                                        : Math.max(0, monthDaysCount - Number(bd?.pre_joining_days || 0))
                                    const isProrated = Number(bd?.pre_joining_days || 0) > 0
                                    const monthlyBasic = Number(bd?.monthly_basic_salary ?? bd?.basic_salary ?? 0)
                                    const pfx = isProrated ? ` (${eligibleDays}d)` : ''
                                    const cardEarnings = bd ? [
                                        { label: isProrated ? `Salary (${eligibleDays} Days)` : 'Basic', amount: bd.basic_salary },
                                        { label: `HRA${pfx}`, amount: bd.hra },
                                        { label: `DA${pfx}`, amount: bd.da },
                                        { label: `TA${pfx}`, amount: bd.ta },
                                        { label: `Special Allow.${pfx}`, amount: bd.special_allowance },
                                        { label: `Incentive${pfx}`, amount: bd.incentive },
                                        ...(Number(bd.monthly_bonus) > 0 ? [{ label: bd.bonus_title || 'Monthly Bonus', amount: bd.monthly_bonus }] : []),
                                        ...(Number(bd.extra_day_payment) > 0 ? [{ label: 'Extra Days Pay', amount: bd.extra_day_payment }] : []),
                                        ...(Number(bd.extra_shift_payment) > 0 ? [{ label: `Extra Shift Pay (${bd.extra_shift_equivalent_days || 1}s)`, amount: bd.extra_shift_payment }] : []),
                                    ].filter(e => Number(e.amount) > 0) : []
                                    const cardDeductions = bd ? [
                                        ...(bd.absent_deduction !== undefined
                                            ? [
                                                { label: 'Absent Ded.', amount: bd.absent_deduction },
                                                { label: 'Half Day Ded.', amount: bd.half_day_deduction },
                                              ]
                                            : [
                                                { label: 'Absence Ded.', amount: bd.absence_deduction }
                                              ]
                                        ),
                                        ...(Number(bd.pf_employee) > 0 ? [{ label: 'PF (Emp)', amount: bd.pf_employee }] : []),
                                        ...(Number(bd.esi_employee) > 0 ? [{ label: 'ESI (Emp)', amount: bd.esi_employee }] : []),
                                        { label: 'Other Ded.', amount: bd.other_deductions },
                                        ...(bd.carry_forward_recovery !== undefined
                                            ? [
                                                ...(Number(bd.carry_forward_recovery) > 0 ? [{ label: 'Salary Deficit CF', amount: bd.carry_forward_recovery }] : []),
                                                ...(Number(bd.advance_recovery) > 0 ? [{ label: 'Adv. Recovery', amount: bd.advance_recovery }] : []),
                                              ]
                                            : [
                                                ...(Number(bd.advance_recovery) > 0 ? [{ label: 'Adv. Recovery', amount: bd.advance_recovery }] : []),
                                              ]
                                        ),
                                    ].filter(e => Number(e.amount) > 0) : []
                                    const cardTotalEarnings = cardEarnings.reduce((s: number, e: any) => s + Number(e.amount || 0), 0)
                                    const cardTotalDeductions = cardDeductions.reduce((s: number, e: any) => s + Number(e.amount || 0), 0)
                                    return (
                                        <motion.div
                                            key={slip.id}
                                            variants={itemVars}
                                            className="bg-white dark:bg-slate-900 rounded-[1.5rem] p-2.5 shadow-md border border-slate-100 dark:border-slate-800/50"
                                        >
                                            {/* Header: Month + Generated Badge */}
                                            <div className="flex items-center justify-between mb-3">
                                                <div className="flex items-center gap-2">
                                                    <div className="w-10 h-10 rounded-xl bg-orange-50 dark:bg-orange-500/10 flex items-center justify-center shrink-0">
                                                        <Receipt className="w-5 h-5 text-orange-600 dark:text-orange-400" />
                                                    </div>
                                                    <div className="min-w-0">
                                                        <div className="text-base font-black text-slate-900 dark:text-white leading-tight">
                                                            {MONTHS[slip.month - 1]} {slip.year} ({monthDaysCount} Days)
                                                        </div>
                                                        <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                                                            Basic (Monthly): {formatCurr(monthlyBasic)}
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    {(() => {
                                                        const netSalary = Number(slip.take_home) || 0
                                                        const paidSoFar = slip.payments?.reduce((sum: number, pm: any) => sum + (Number(pm.amount) || 0), 0) || 0
                                                        if (paidSoFar === 0) {
                                                            return (
                                                                <Badge variant="outline" className="border-amber-200 text-amber-600 bg-amber-50/50 font-black uppercase tracking-widest text-[9px] py-1 px-2 rounded-lg gap-1">
                                                                    Unpaid
                                                                </Badge>
                                                            )
                                                        } else if (paidSoFar < netSalary) {
                                                            return (
                                                                <Badge variant="outline" className="border-orange-200 text-orange-600 bg-orange-50/50 font-black uppercase tracking-widest text-[9px] py-1 px-2 rounded-lg gap-1">
                                                                    Partially Paid ({formatCurr(paidSoFar)})
                                                                </Badge>
                                                            )
                                                        } else {
                                                            return (
                                                                <Badge variant="outline" className="border-emerald-200 text-emerald-600 bg-emerald-50/50 font-black uppercase tracking-widest text-[9px] py-1 px-2 rounded-lg gap-1">
                                                                    Paid
                                                                </Badge>
                                                            )
                                                        }
                                                    })()}
                                                    <Button 
                                                        variant="ghost" 
                                                        size="icon" 
                                                        className="w-8 h-8 rounded-full text-slate-400 hover:text-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700" 
                                                        onClick={(e) => handleDownloadPdf(slip, e)}
                                                        disabled={isDownloading === slip.id}
                                                    >
                                                        {isDownloading === slip.id ? <Loader2 className="w-4 h-4 animate-spin"/> : <Download className="w-4 h-4" />}
                                                    </Button>
                                                </div>
                                            </div>

                                             {/* Attendance Stats */}
                                             <div className="grid grid-cols-6 gap-1 pt-3 border-t border-slate-100 dark:border-slate-800 text-center">
                                                 <div className="flex flex-col items-center justify-center py-2 px-0 rounded-xl border border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-800/20">
                                                     <span className="text-[9px] font-black uppercase tracking-tighter text-slate-400 dark:text-slate-500">Work</span>
                                                     <span className="text-sm font-black text-slate-800 dark:text-slate-200 mt-0.5">{eligibleDays}</span>
                                                 </div>
                                                 <div className="flex flex-col items-center justify-center py-2 px-0 rounded-xl border border-emerald-100 dark:border-emerald-950/40 bg-emerald-50/30 dark:bg-emerald-950/15">
                                                     <span className="text-[9px] font-black uppercase tracking-tighter text-emerald-600/70 dark:text-emerald-500/50">Present</span>
                                                     <span className="text-sm font-black text-emerald-600 dark:text-emerald-400 mt-0.5">{slip.total_present_days ?? '—'}</span>
                                                 </div>
                                                 <div className="flex flex-col items-center justify-center py-2 px-0 rounded-xl border border-orange-100 dark:border-orange-950/40 bg-orange-50/30 dark:bg-orange-950/15">
                                                     <span className="text-[9px] font-black uppercase tracking-tighter text-orange-600/70 dark:text-orange-500/50">Half</span>
                                                     <span className="text-sm font-black text-orange-500 dark:text-orange-400 mt-0.5">{bd?.half_days ?? slip.total_half_days ?? '—'}</span>
                                                 </div>
                                                 <div className="flex flex-col items-center justify-center py-2 px-0 rounded-xl border border-blue-100 dark:border-blue-950/40 bg-blue-50/30 dark:bg-blue-950/15">
                                                     <span className="text-[9px] font-black uppercase tracking-tighter text-blue-600/70 dark:text-blue-500/50">Leave</span>
                                                     <span className="text-sm font-black text-blue-600 dark:text-blue-400 mt-0.5">{slip.total_leaves != null ? String(Number(slip.total_leaves)) : '—'}</span>
                                                 </div>
                                                 <div className="flex flex-col items-center justify-center py-2 px-0 rounded-xl border border-rose-100 dark:border-rose-950/40 bg-rose-50/30 dark:bg-rose-950/15">
                                                     <span className="text-[9px] font-black uppercase tracking-tighter text-rose-600/70 dark:text-rose-500/50">Absent</span>
                                                     <span className="text-sm font-black text-rose-600 dark:text-rose-400 mt-0.5">{bd?.absent_days ?? slip.total_absent_days ?? '—'}</span>
                                                 </div>
                                                 <div className="flex flex-col items-center justify-center py-2 px-0 rounded-xl border border-amber-100 dark:border-amber-950/40 bg-amber-50/30 dark:bg-amber-950/15">
                                                     <span className="text-[9px] font-black uppercase tracking-tighter text-amber-600/70 dark:text-amber-500/50">Extra</span>
                                                     <span className="text-sm font-black text-amber-600 dark:text-amber-400 mt-0.5">{bd?.extra_days ?? '0'}</span>
                                                 </div>
                                             </div>

                                            {/* Earnings & Deductions */}
                                            <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                                                {cardEarnings.length > 0 && (
                                                    <div>
                                                        <div className="text-[11px] font-black uppercase tracking-wider text-emerald-600 mb-1.5 flex items-center gap-1">
                                                            <TrendingUp className="w-3.5 h-3.5" /> Earnings
                                                        </div>
                                                        <div className="bg-emerald-50/50 dark:bg-emerald-500/5 rounded-xl border border-emerald-100/50 dark:border-emerald-500/10 overflow-hidden">
                                                            {cardEarnings.map((item, i) => (
                                                                <div key={i} className={`flex justify-between px-3 py-2 text-xs ${i > 0 ? 'border-t border-emerald-100/50 dark:border-emerald-500/10' : ''}`}>
                                                                    <span className="text-slate-500 dark:text-slate-400 font-semibold">{item.label}</span>
                                                                    <span className="font-bold tabular-nums text-slate-700 dark:text-slate-300">{formatCurr(item.amount)}</span>
                                                                </div>
                                                            ))}
                                                            <div className="flex justify-between px-3 py-2 text-sm border-t-2 border-emerald-200/60 dark:border-emerald-500/20 bg-emerald-100/40 dark:bg-emerald-500/10">
                                                                <span className="font-black text-emerald-700 dark:text-emerald-400">Total Earnings</span>
                                                                <span className="font-black text-emerald-700 dark:text-emerald-400 tabular-nums">{formatCurr(cardTotalEarnings)}</span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}
                                                {cardDeductions.length > 0 && (
                                                    <div>
                                                        <div className="text-[11px] font-black uppercase tracking-wider text-rose-600 mb-1.5 flex items-center gap-1">
                                                            <TrendingDown className="w-3.5 h-3.5" /> Deductions
                                                        </div>
                                                        <div className="bg-rose-50/50 dark:bg-rose-500/5 rounded-xl border border-rose-100/50 dark:border-rose-500/10 overflow-hidden">
                                                            {cardDeductions.map((item, i) => (
                                                                <div key={i} className={`flex justify-between px-3 py-2 text-xs ${i > 0 ? 'border-t border-rose-100/50 dark:border-rose-500/10' : ''}`}>
                                                                    <span className="text-slate-500 dark:text-slate-400 font-semibold">{item.label}</span>
                                                                    <span className="font-bold tabular-nums text-rose-600">{formatCurr(item.amount)}</span>
                                                                </div>
                                                            ))}
                                                            <div className="flex justify-between px-3 py-2 text-sm border-t-2 border-rose-200/60 dark:border-rose-500/20 bg-rose-100/40 dark:bg-rose-500/10">
                                                                <span className="font-black text-rose-700 dark:text-rose-400">Total Deductions</span>
                                                                <span className="font-black text-rose-700 dark:text-rose-400 tabular-nums">{formatCurr(cardTotalDeductions)}</span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Net Pay Solid Emerald Card */}
                                            <div className="mt-4 bg-emerald-600 dark:bg-emerald-700 rounded-xl px-4 py-3 flex justify-between items-center text-white shadow-sm">
                                                <span className="text-[11px] font-black uppercase tracking-wider opacity-90">Net Pay</span>
                                                <span className="text-xl font-black tracking-tight tabular-nums">{formatCurr(slip.take_home)}</span>
                                            </div>

                                            {/* Carry-Forward Notice */}
                                            {bd && Number(bd.carry_forward || 0) > 0 && (
                                                <div className="mt-4 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 rounded-xl p-3">
                                                    <p className="text-[11px] text-rose-700 dark:text-rose-400 font-medium">
                                                        <strong>Note:</strong> Deductions exceeded earnings by {formatCurr(bd.carry_forward)}.
                                                        This amount has been carried forward as an advance.
                                                    </p>
                                                </div>
                                            )}

                                            {/* Payment History Card */}
                                            {slip.payments && slip.payments.length > 0 && (
                                                 <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                                                     <div className="flex items-center justify-between text-slate-700 dark:text-slate-300 font-black text-xs uppercase tracking-wider">
                                                         <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                                                             <CheckCircle className="w-3.5 h-3.5 text-emerald-600" /> Payment Transactions
                                                         </div>
                                                         <Badge variant="secondary" className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-[10px] py-0.5 px-2 rounded-md">
                                                             {slip.payments.length} Paid
                                                         </Badge>
                                                     </div>
                                                     
                                                     <div className="space-y-2">
                                                         {slip.payments.map((pm: any, pIdx: number) => (
                                                             <div key={pm.id || pIdx} className="bg-slate-50 dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-3 rounded-xl text-[13px]">
                                                                 <div className="flex justify-between items-center font-bold">
                                                                     <span className="text-slate-800 dark:text-slate-200 capitalize">{pm.paid_mode.replace('_', ' ')}</span>
                                                                     <span className="text-emerald-600">{formatCurr(pm.amount)}</span>
                                                                 </div>
                                                                 <div className="grid grid-cols-2 gap-1 text-[11px] mt-1.5 text-slate-500 font-semibold border-t border-dashed border-slate-200/50 dark:border-slate-800/50 pt-1.5">
                                                                     <div>Date: <span className="text-slate-700 dark:text-slate-300">{pm.pay_date}</span></div>
                                                                     {pm.pay_reference_no && <div>Ref: <span className="text-slate-700 dark:text-slate-300 break-all">{pm.pay_reference_no}</span></div>}
                                                                     {pm.payment_remarks && <div className="col-span-2 mt-0.5">Remarks: <span className="text-slate-700 dark:text-slate-300 font-normal">{pm.payment_remarks}</span></div>}
                                                                 </div>
                                                             </div>
                                                         ))}
                                                     </div>
                                                 </div>
                                            )}
                                        </motion.div>
                                    )
                                })}
                            </motion.div>
                        )}
                    </div>
                ) : (
                    /* Compact One-Screen Chronological Salary Passbook */
                    <div className="space-y-2.5">
                        {isPaybookLoading ? (
                            <div className="flex flex-col items-center justify-center min-h-[240px] p-6 bg-white dark:bg-slate-900 border dark:border-slate-800 rounded-2xl shadow-sm space-y-3">
                                <motion.div
                                    animate={{ rotate: 360 }}
                                    transition={{ repeat: Infinity, duration: 1.2, ease: "linear" }}
                                    className="w-10 h-10 rounded-full border-4 border-slate-100 dark:border-slate-800 border-t-orange-500"
                                />
                                <p className="text-xs font-bold text-slate-500">Fetching Salary Passbook...</p>
                            </div>
                        ) : (
                            <>
                                {/* Compact 2x2 KPI Grid (Row 1: Amount Due & Net Earn | Row 2: Paid & Advances) */}
                                <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-2.5 shadow-sm space-y-2">
                                    <div className="grid grid-cols-2 gap-1.5">
                                        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-800/40 px-2.5 py-1.5">
                                            <div className="flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-amber-700 dark:text-amber-400">
                                                <Wallet className="w-3 h-3" /> Amount Due
                                            </div>
                                            <div className="text-base font-black tabular-nums text-amber-700 dark:text-amber-300 leading-tight mt-0.5">
                                                {formatCurr(passbookSummary.closingBalance)}
                                            </div>
                                        </div>
                                        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-800/40 px-2.5 py-1.5">
                                            <div className="flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                                                <TrendingUp className="w-3 h-3" /> Net Earn
                                            </div>
                                            <div className="text-base font-black tabular-nums text-emerald-700 dark:text-emerald-300 leading-tight mt-0.5">
                                                {formatCurr(passbookSummary.totalNetEarning)}
                                            </div>
                                        </div>
                                        <div className="rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200/60 dark:border-blue-800/40 px-2.5 py-1.5">
                                            <div className="flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-blue-700 dark:text-blue-400">
                                                <CreditCard className="w-3 h-3" /> Paid
                                            </div>
                                            <div className="text-sm font-black tabular-nums text-blue-700 dark:text-blue-300 leading-tight mt-0.5">
                                                {formatCurr(passbookSummary.totalPaid)}
                                            </div>
                                        </div>
                                        <div className="rounded-xl bg-violet-50 dark:bg-violet-950/30 border border-violet-200/60 dark:border-violet-800/40 px-2.5 py-1.5">
                                            <div className="flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-violet-700 dark:text-violet-400">
                                                <HandCoins className="w-3 h-3" /> Advances
                                            </div>
                                            <div className="text-sm font-black tabular-nums text-violet-700 dark:text-violet-300 leading-tight mt-0.5">
                                                {formatCurr(passbookSummary.totalAdvancesTaken)}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Compact 2-Row Breakdown Strip: Gross & Ded | Recov & Pend/CF */}
                                    <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[10px]">
                                        <div className="flex items-center justify-between">
                                            <span className="text-slate-500 font-semibold">Gross</span>
                                            <span className="font-bold tabular-nums text-slate-800 dark:text-slate-200">{formatCurr(passbookSummary.totalGrossEarning)}</span>
                                        </div>
                                        <div className="flex items-center justify-between">
                                            <span className="text-slate-500 font-semibold">Ded</span>
                                            <span className="font-bold tabular-nums text-rose-600">{formatCurr(passbookSummary.totalDeductions)}</span>
                                        </div>
                                        <div className="flex items-center justify-between">
                                            <span className="text-slate-500 font-semibold">Recov</span>
                                            <span className="font-bold tabular-nums text-amber-600">{formatCurr(passbookSummary.totalAdvanceRecovered)}</span>
                                        </div>
                                        <div className="flex items-center justify-between">
                                            <span className="text-slate-500 font-semibold">Pend/CF</span>
                                            <span className={`font-bold tabular-nums ${passbookSummary.pendingAdvanceBalance > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                                                {formatCurr(passbookSummary.pendingAdvanceBalance)}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                {/* Inline Period & Type Filters */}
                                <div className="flex items-center gap-1.5 justify-between">
                                    <Select value={periodPreset} onValueChange={(v) => setPeriodPreset(v as any)}>
                                        <SelectTrigger className="h-8 text-[11px] font-bold rounded-xl bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 w-[118px] px-2.5">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent className="rounded-xl">
                                            <SelectItem value="all" className="text-xs font-medium">All Periods</SelectItem>
                                            <SelectItem value="last6" className="text-xs font-medium">Last 6 Months</SelectItem>
                                            <SelectItem value="fy" className="text-xs font-medium">Current FY</SelectItem>
                                        </SelectContent>
                                    </Select>

                                    <div className="flex items-center gap-1 bg-slate-200/60 dark:bg-slate-900 p-0.5 rounded-xl">
                                        {([
                                            { id: 'all', label: 'All' },
                                            { id: 'salary', label: 'Sal' },
                                            { id: 'advance', label: 'Adv' },
                                            { id: 'payment', label: 'Paid' },
                                        ] as const).map((tab) => (
                                            <button
                                                key={tab.id}
                                                type="button"
                                                onClick={() => setTxnTypeFilter(tab.id)}
                                                className={`px-2 py-1 text-[10px] font-black rounded-lg transition-all ${
                                                    txnTypeFilter === tab.id
                                                        ? 'bg-white dark:bg-slate-800 text-orange-600 dark:text-orange-400 shadow-xs'
                                                        : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                                                }`}
                                            >
                                                {tab.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {/* 3-Column No-Horizontal-Scroll Ledger with Tap-to-Expand Drawer */}
                                {filteredPassbookEntries.length === 0 ? (
                                    <div className="bg-white dark:bg-slate-900 border dark:border-slate-800 rounded-2xl p-8 text-center">
                                        <Receipt className="w-7 h-7 text-slate-400 mx-auto mb-2" />
                                        <h3 className="text-sm font-black text-slate-900 dark:text-white">No Passbook Entries</h3>
                                        <p className="text-xs text-slate-500 mt-1">No transactions found for this filter.</p>
                                    </div>
                                ) : (
                                    <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
                                        <div className="grid grid-cols-[minmax(0,1fr)_82px_84px] gap-1 px-2.5 py-2 bg-slate-100 dark:bg-slate-800/70 text-[9px] font-black uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                                            <div>Date &amp; Transaction</div>
                                            <div className="text-right">Cr(+)/Dr(−)</div>
                                            <div className="text-right">Balance</div>
                                        </div>

                                        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                                            {filteredPassbookEntries.map((entry: any) => {
                                                const isSalary = entry.type === 'salary'
                                                const isAdvance = entry.type === 'advance'
                                                const isExpanded = expandedTxnId === entry.id
                                                const totalSalaryDed = isSalary ? Number((entry.deduction + entry.advanceRecovered).toFixed(2)) : 0
                                                const mainAmount = isSalary
                                                    ? `+${formatCurr(entry.netEarning)}`
                                                    : isAdvance
                                                    ? `-${formatCurr(entry.advanceTaken)}`
                                                    : `-${formatCurr(entry.paidAmount)}`

                                                return (
                                                    <div key={entry.id}>
                                                        <button
                                                            type="button"
                                                            onClick={() => setExpandedTxnId(isExpanded ? null : entry.id)}
                                                            className="w-full text-left grid grid-cols-[minmax(0,1fr)_82px_84px] gap-1 items-center px-2.5 py-2 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                                                        >
                                                            <div className="min-w-0">
                                                                <div className="flex items-center gap-1 min-w-0">
                                                                    <span className={`inline-flex items-center gap-0.5 px-1 py-0.5 rounded text-[8.5px] font-black shrink-0 ${
                                                                        isSalary
                                                                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400'
                                                                            : isAdvance
                                                                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400'
                                                                            : 'bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-400'
                                                                    }`}>
                                                                        {isSalary ? <ArrowDownLeft className="w-2.5 h-2.5" /> : <ArrowUpRight className="w-2.5 h-2.5" />}
                                                                        {isSalary ? 'Sal' : isAdvance ? 'Adv' : 'Paid'}
                                                                    </span>
                                                                    <span className="text-[11px] font-bold text-slate-900 dark:text-white truncate">
                                                                        {entry.title}
                                                                    </span>
                                                                    {isExpanded
                                                                        ? <ChevronUp className="w-3 h-3 text-slate-400 shrink-0" />
                                                                        : <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
                                                                    }
                                                                </div>
                                                                <div className="text-[9.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                                                    {formatShortDate(entry.date)} · {isSalary ? `Slip ${formatCurr(entry.takeHome)}` : entry.particulars}
                                                                </div>
                                                            </div>

                                                            <div className="text-right">
                                                                <div className={`text-[11px] font-black tabular-nums ${
                                                                    isSalary ? 'text-emerald-600 dark:text-emerald-400' : isAdvance ? 'text-rose-600 dark:text-rose-400' : 'text-blue-600 dark:text-blue-400'
                                                                }`}>
                                                                    {mainAmount}
                                                                </div>
                                                                <div className="text-[8.5px] font-semibold text-slate-400 truncate">
                                                                    {isSalary && entry.advanceRecovered > 0
                                                                        ? `Rec ${formatCurr(entry.advanceRecovered)}`
                                                                        : entry.statusLabel}
                                                                </div>
                                                            </div>

                                                            <div className="text-right">
                                                                <div className={`text-[11px] font-black tabular-nums ${
                                                                    entry.runningBalance >= 0 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'
                                                                }`}>
                                                                    {formatCurr(entry.runningBalance)}
                                                                </div>
                                                                <div className="text-[8px] font-black uppercase tracking-wider text-slate-400">
                                                                    {entry.runningBalance >= 0 ? 'DUE' : 'ADV'}
                                                                </div>
                                                            </div>
                                                        </button>

                                                        {isExpanded && (
                                                            <div className="px-3 pb-2.5 pt-1 bg-slate-50/90 dark:bg-slate-800/40 border-t border-dashed border-slate-200 dark:border-slate-700/70 text-[10px] space-y-1.5">
                                                                {isSalary ? (
                                                                    <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                                                                        <div className="flex justify-between">
                                                                            <span className="text-slate-500">Gross Earning</span>
                                                                            <span className="font-bold tabular-nums">{formatCurr(entry.grossEarning)}</span>
                                                                        </div>
                                                                        <div className="flex justify-between">
                                                                            <span className="text-slate-500">Deduction</span>
                                                                            <span className="font-bold tabular-nums text-rose-600">
                                                                                {totalSalaryDed > 0 ? formatCurr(totalSalaryDed) : '₹0'}
                                                                            </span>
                                                                        </div>
                                                                        <div className="flex justify-between">
                                                                            <span className="text-slate-500">Net Salary</span>
                                                                            <span className="font-bold tabular-nums text-emerald-600">{formatCurr(entry.takeHome)}</span>
                                                                        </div>
                                                                        <div className="flex justify-between">
                                                                            <span className="text-slate-500">CF Value</span>
                                                                            <span className="font-bold tabular-nums text-rose-600">
                                                                                {entry.carryForwardGenerated > 0 ? formatCurr(entry.carryForwardGenerated) : '—'}
                                                                            </span>
                                                                        </div>
                                                                        {entry.advanceRecovered > 0 && (
                                                                            <div className="col-span-2 flex justify-between pt-0.5 border-t border-slate-200/70 dark:border-slate-700/50">
                                                                                <span className="text-amber-600">Incl. Adv. Recovery</span>
                                                                                <span className="font-bold tabular-nums text-amber-600">{formatCurr(entry.advanceRecovered)}</span>
                                                                            </div>
                                                                        )}
                                                                        {entry.statutoryDeduction > 0 && (
                                                                            <div className="col-span-2 flex justify-between">
                                                                                <span className="text-indigo-600 dark:text-indigo-400">Incl. PF / ESI</span>
                                                                                <span className="font-bold tabular-nums text-indigo-600 dark:text-indigo-400">{formatCurr(entry.statutoryDeduction)}</span>
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                ) : null}
                                                                {entry.particulars && (
                                                                    <p className="text-[9.5px] text-slate-500 dark:text-slate-400 leading-snug">
                                                                        {entry.particulars}
                                                                    </p>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                )
                                            })}
                                        </div>

                                        {/* Sticky Period Totals Footer */}
                                        <div className="sticky bottom-0 grid grid-cols-[minmax(0,1fr)_82px_84px] gap-1 items-center px-2.5 py-2 bg-slate-100 dark:bg-slate-800 border-t-2 border-slate-200 dark:border-slate-700">
                                            <div className="min-w-0">
                                                <div className="text-[9px] font-black uppercase tracking-wider text-slate-500">Period Totals</div>
                                                <div className="text-[9px] text-slate-500 truncate tabular-nums">
                                                    G {formatCurr(passbookSummary.totalGrossEarning)} · D {formatCurr(passbookSummary.totalDeductions)}
                                                </div>
                                            </div>
                                            <div className="text-right tabular-nums leading-tight">
                                                <div className="text-[10px] font-black text-emerald-600 dark:text-emerald-400">+{formatCurr(passbookSummary.totalNetEarning)}</div>
                                                <div className="text-[9px] font-bold text-rose-600 dark:text-rose-400">-{formatCurr(passbookSummary.totalAdvancesTaken + passbookSummary.totalPaid)}</div>
                                            </div>
                                            <div className="text-right text-[11px] font-black tabular-nums text-amber-600 dark:text-amber-400">
                                                {formatCurr(passbookSummary.closingBalance)}
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                )}
            </div>
        </div>
    )
}
