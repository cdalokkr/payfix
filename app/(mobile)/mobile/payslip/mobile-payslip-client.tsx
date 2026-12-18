"use client"

import { useState, useMemo } from "react"
import { motion } from "framer-motion"
import { format } from "date-fns"
import { trpc } from "@/lib/trpc/client"
import {
    Receipt,
    FileText,
    TrendingDown,
    TrendingUp,
    Loader2,
    Download,
    CheckCircle,
    ArrowDownLeft,
    ArrowUpRight,
    CheckCircle2,
    ChevronDown,
    Wallet,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"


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
    return new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 0,
    }).format(num)
}

const formatPassbookCurr = (amount: number | string | null | undefined) => {
    const num = Number(amount) || 0
    const abs = Math.abs(num)
    const formatted = new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
        maximumFractionDigits: 2,
    }).format(abs)
    return num < 0 ? `-${formatted}` : formatted
}

const formatDateLabel = (dateStr: string) => {
    if (!dateStr) return "—"
    const [y, m, d] = dateStr.split('-').map(Number)
    if (!y || !m || !d) return dateStr
    return format(new Date(y, m - 1, d), "dd MMM yyyy")
}

const formatShortDateLabel = (dateStr: string) => {
    if (!dateStr) return "—"
    const [y, m, d] = dateStr.split('-').map(Number)
    if (!y || !m || !d) return dateStr
    return format(new Date(y, m - 1, d), "dd MMM yy")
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

    const currentYearNow = currentDate.getFullYear()
    const currentMonthNow = currentDate.getMonth() + 1

    const [activeTab, setActiveTab] = useState<"monthly" | "passbook">("monthly")
    const [month, setMonth] = useState<number>(defaultMonth)
    const [year, setYear] = useState<number>(defaultYear)
    const [isDownloading, setIsDownloading] = useState<string | null>(null)
    const [periodMode, setPeriodMode] = useState<"all" | "custom">("all")
    const [fromMonth, setFromMonth] = useState<number>(4)
    const [fromYear, setFromYear] = useState<number>(currentYearNow)
    const [toMonth, setToMonth] = useState<number>(currentMonthNow)
    const [toYear, setToYear] = useState<number>(currentYearNow)
    const [typeFilter, setTypeFilter] = useState<"all" | "salary" | "advance" | "payment">("all")
    const [periodPreset, setPeriodPreset] = useState<"all" | "last_6" | "custom">("all")
    const [expandedEntryId, setExpandedEntryId] = useState<string | null>(null)
    const [isExportingPassbook, setIsExportingPassbook] = useState(false)

    const paybookQueryInput = useMemo(() => (
        periodMode === "custom" ? { fromMonth, fromYear, toMonth, toYear } : undefined
    ), [periodMode, fromMonth, fromYear, toMonth, toYear])

    const { data: payslips, isLoading, isFetching } = trpc.salary.getMyPayslips.useQuery({ month, year })
    const { data: paybook, isLoading: isPaybookLoading, isFetching: isPaybookFetching } = trpc.salary.getMyPaybook.useQuery(
        paybookQueryInput,
        { enabled: activeTab === "passbook" }
    )

    const filteredPassbookEntries = useMemo(() => {
        if (!paybook?.entries) return []
        if (typeFilter === "all") return paybook.entries
        return paybook.entries.filter((e) => e.type === typeFilter)
    }, [paybook?.entries, typeFilter])

    const applyPassbookPreset = (preset: "all" | "last_6" | "custom") => {
        setPeriodPreset(preset)
        if (preset === "all") {
            setPeriodMode("all")
            return
        }
        setPeriodMode("custom")
        if (preset === "last_6") {
            const start = new Date(currentYearNow, currentMonthNow - 6, 1)
            setFromMonth(start.getMonth() + 1)
            setFromYear(start.getFullYear())
            setToMonth(currentMonthNow)
            setToYear(currentYearNow)
        }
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
            
            doc.setFontSize(20);
            doc.text("SALARY SLIP", 105, 20, { align: "center" });
            
            doc.setFontSize(10);
            doc.text(`For the month of ${monthName} ${slip.year}`, 105, 28, { align: "center" });
            
            const pdfMonthDays = Number(bd?.total_working_days || slip.total_working_days || 0);
            const pdfWorkingDays = Number(bd?.eligible_working_days ?? Math.max(0, pdfMonthDays - Number(bd?.pre_joining_days || 0)));
            const pdfIsProrated = Number(bd?.pre_joining_days || 0) > 0 && pdfWorkingDays < pdfMonthDays;
            const pdfDaysSuffix = pdfIsProrated ? ` (${pdfWorkingDays} Days)` : '';
            const pdfMonthlyBasic = Number(bd?.monthly_basic_salary ?? bd?.basic_salary ?? 0);

            const tableBodyRows = [
                ['Employee Name', profile.full_name || '—', 'Working Days', pdfWorkingDays || '—'],
                ['Designation', profile.designation?.name || '—', 'Present Days', slip.total_present_days || '—'],
                ['Email', profile.email || '—', 'Half Days', bd?.half_days || '0'],
                ['Month / Year', `${monthName} ${slip.year} (${pdfMonthDays || '—'} Days)`, 'Leaves', slip.total_leaves || '—'],
                ['Basic (Monthly)', `Rs. ${pdfMonthlyBasic.toFixed(2)}`, 'Absent Days', bd?.absent_days || '—'],
                ['Status', slip.paid_mode ? 'Paid' : 'Unpaid', 'Extra Days', bd?.extra_days || '0'],
            ];



            autoTable(doc, {
                startY: 40,
                body: tableBodyRows,
                theme: 'grid',
                styles: { fontSize: 9, cellPadding: 3 },
                columnStyles: {
                    0: { fontStyle: 'bold', fillColor: [245, 245, 245] },
                    2: { fontStyle: 'bold', fillColor: [245, 245, 245] }
                }
            });
            
            const eItems = bd ? [
                { label: pdfIsProrated ? `Salary (${pdfWorkingDays} Days)` : 'Basic Salary', amount: bd.basic_salary },
                { label: `HRA${pdfDaysSuffix}`, amount: bd.hra },
                { label: `DA${pdfDaysSuffix}`, amount: bd.da },
                { label: `TA${pdfDaysSuffix}`, amount: bd.ta },
                { label: `Special Allowance${pdfDaysSuffix}`, amount: bd.special_allowance },
                { label: `Incentive${pdfDaysSuffix}`, amount: bd.incentive },
                ...(Number(bd.extra_day_payment) > 0 ? [{ label: 'Extra Days Payment', amount: bd.extra_day_payment }] : []),
            ].filter(ev => Number(ev.amount) > 0) : [];
            
            const dItems = bd ? [
                ...(bd.absent_deduction !== undefined
                    ? [
                        { 
                            label: `Absent Deduction${Number(bd.absent_deduction_multiplier) > 1 ? ` (${bd.absent_deduction_multiplier}x)` : ''}`, 
                            amount: bd.absent_deduction 
                        },
                        { label: 'Half Day Deduction', amount: bd.half_day_deduction },
                        ...(Number(bd.pre_joining_deduction) > 0
                            ? [{ label: `Pre-Joining Ded. (${bd.pre_joining_days || 0}d)`, amount: bd.pre_joining_deduction }]
                            : []),
                      ]
                    : [
                        { label: 'Absence Deduction', amount: bd.absence_deduction }
                      ]
                ),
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
        try {
            setIsExportingPassbook(true)
            const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
                import('jspdf'),
                import('jspdf-autotable'),
            ])

            const doc = new jsPDF({ orientation: "landscape" })
            doc.setFontSize(16)
            doc.setFont("helvetica", "bold")
            doc.text("STAFF SALARY BOOK / PASSBOOK", 14, 16)

            doc.setFontSize(10)
            doc.setFont("helvetica", "normal")
            const periodLabel = periodMode === "all"
                ? "All Periods"
                : `${MONTHS[fromMonth - 1]} ${fromYear} to ${MONTHS[toMonth - 1]} ${toYear}`

            doc.text(
                `Staff: ${paybook.employee.full_name} (${paybook.employee.designation_name || paybook.employee.role})`,
                14,
                24
            )
            doc.text(`Period: ${periodLabel}   |   Generated: ${format(new Date(), "dd MMM yyyy, hh:mm a")}`, 14, 30)

            const s = paybook.summary
            doc.setFont("helvetica", "bold")
            doc.text(
                `Net Earning: Rs. ${s.totalNetEarning.toFixed(2)}   |   Advances Taken: Rs. ${s.totalAdvancesTaken.toFixed(2)}   |   Total Paid: Rs. ${s.totalPaid.toFixed(2)}   |   Closing Balance Due: Rs. ${s.closingBalance.toFixed(2)}`,
                14,
                37
            )

            const rows: any[] = []
            if (periodMode === "custom") {
                rows.push([
                    `${MONTHS[fromMonth - 1].slice(0, 3)} 01, ${fromYear}`,
                    "Opening",
                    "Opening Balance Brought Forward",
                    "—",
                    "—",
                    "—",
                    "—",
                    "—",
                    `Rs. ${paybook.openingBalance.toFixed(2)}`,
                ])
            }

            for (const entry of filteredPassbookEntries) {
                const drAmt = entry.type === "advance" ? entry.advanceTaken : entry.type === "payment" ? entry.paidAmount : 0
                const totalDed = entry.deduction + entry.advanceRecovered
                rows.push([
                    formatDateLabel(entry.date),
                    entry.type.toUpperCase(),
                    `${entry.title} — ${entry.particulars}`,
                    entry.grossEarning > 0 ? `Rs. ${entry.grossEarning.toFixed(2)}` : "—",
                    entry.type === "salary" && totalDed > 0
                        ? `Rs. ${totalDed.toFixed(2)}${entry.advanceRecovered > 0 ? ` (Adv: ${entry.advanceRecovered.toFixed(2)})` : ""}`
                        : "—",
                    entry.type === "salary" ? `Rs. ${entry.takeHome.toFixed(2)}` : "—",
                    entry.type === "salary" && entry.carryForwardGenerated > 0
                        ? `Rs. ${entry.carryForwardGenerated.toFixed(2)}`
                        : "—",
                    drAmt > 0 ? `Rs. ${drAmt.toFixed(2)}` : "—",
                    `Rs. ${entry.runningBalance.toFixed(2)}`,
                ])
            }

            autoTable(doc, {
                startY: 43,
                head: [[
                    "Date",
                    "Type",
                    "Particulars",
                    "Gross Earning",
                    "Deduction",
                    "Net Salary",
                    "CF Value",
                    "Adv / Paid (-)",
                    "Balance",
                ]],
                body: rows,
                theme: "grid",
                styles: { fontSize: 8, cellPadding: 2.5 },
                headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: "bold" },
                columnStyles: {
                    3: { halign: "right" },
                    4: { halign: "right" },
                    5: { halign: "right" },
                    6: { halign: "right" },
                    7: { halign: "right" },
                    8: { halign: "right", fontStyle: "bold" },
                },
            })

            const safeName = (paybook.employee.full_name || "staff").replace(/\s+/g, "_")
            doc.save(`Salary_Book_${safeName}.pdf`)
        } catch (error) {
            console.error("Failed to export passbook PDF", error)
        } finally {
            setIsExportingPassbook(false)
        }
    }



    return (
        <div className="flex flex-col h-[calc(100dvh-5rem-5rem)] -mx-4 -mt-4 bg-slate-50 dark:bg-slate-950">
            {/* Fixed Top Section */}
            <div className={`flex-none px-3 z-10 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 shadow-sm relative ${activeTab === "passbook" ? "pt-2 pb-2 space-y-2" : "px-4 pt-3 pb-3 space-y-3"}`}>
                {/* Header */}
                <header className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                        <Receipt className="w-4 h-4 text-orange-500" />
                        <h1 className="text-base font-black tracking-tight flex items-center gap-1.5">
                            My PaySlips
                            {activeTab === "passbook" && isPaybookFetching && (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />
                            )}
                        </h1>
                    </div>
                    {activeTab === "passbook" && (
                        <div className="flex items-center gap-1.5">
                            <Badge variant="secondary" className="bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold rounded-md text-[10px] px-1.5 py-0.5">
                                {filteredPassbookEntries.length} Txns
                            </Badge>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-6 px-2 text-[10px] font-bold rounded-md"
                                onClick={handleExportPassbookPdf}
                                disabled={!paybook || isExportingPassbook || filteredPassbookEntries.length === 0}
                            >
                                {isExportingPassbook ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Download className="w-3 h-3 mr-1" />}
                                PDF
                            </Button>
                        </div>
                    )}
                </header>

                {/* Tabs switcher */}
                <div className="flex bg-slate-100 dark:bg-slate-900 p-0.5 rounded-xl">
                    <button
                        onClick={() => setActiveTab("monthly")}
                        className={`flex-1 py-1 text-xs font-bold rounded-lg transition-all ${
                            activeTab === "monthly"
                                ? "bg-white dark:bg-slate-800 shadow text-orange-600 dark:text-orange-400"
                                : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                        }`}
                    >
                        Monthly Slips
                    </button>
                    <button
                        onClick={() => setActiveTab("passbook")}
                        className={`flex-1 py-1 text-xs font-bold rounded-lg transition-all ${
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

            {/* Content Area */}
            <div className={activeTab === "passbook" ? "flex-1 min-h-0 flex flex-col px-2.5 py-2 gap-1.5 overflow-hidden" : "flex-1 overflow-y-auto px-2.5 pb-4 pt-4 space-y-4 hide-scrollbar"}>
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
                                    const cardMonthDays = Number(bd?.total_working_days ?? slip.total_working_days ?? 0)
                                    const cardWorkingDays = Number(bd?.eligible_working_days ?? Math.max(0, cardMonthDays - Number(bd?.pre_joining_days || 0)))
                                    const cardIsProrated = Number(bd?.pre_joining_days || 0) > 0 && cardWorkingDays < cardMonthDays
                                    const cardDaysSuffix = cardIsProrated ? ` (${cardWorkingDays} Days)` : ''
                                    const cardMonthlyBasic = Number(bd?.monthly_basic_salary ?? bd?.basic_salary ?? 0)
                                    const cardEarnings = bd ? [
                                        { label: cardIsProrated ? `Salary (${cardWorkingDays} Days)` : 'Basic', amount: bd.basic_salary },
                                        { label: `HRA${cardDaysSuffix}`, amount: bd.hra },
                                        { label: `DA${cardDaysSuffix}`, amount: bd.da },
                                        { label: `TA${cardDaysSuffix}`, amount: bd.ta },
                                        { label: `Special Allow.${cardDaysSuffix}`, amount: bd.special_allowance },
                                        { label: `Incentive${cardDaysSuffix}`, amount: bd.incentive },
                                        ...(Number(bd.extra_day_payment) > 0 ? [{ label: 'Extra Days Payment', amount: bd.extra_day_payment }] : []),
                                    ].filter(e => Number(e.amount) > 0) : []
                                    const cardDeductions = bd ? [
                                        ...(bd.absent_deduction !== undefined
                                            ? [
                                                { label: 'Absent Ded.', amount: bd.absent_deduction },
                                                { label: 'Half Day Ded.', amount: bd.half_day_deduction },
                                                ...(Number(bd.pre_joining_deduction) > 0
                                                    ? [{ label: `Pre-Join (${bd.pre_joining_days || 0}d)`, amount: bd.pre_joining_deduction }]
                                                    : []),
                                              ]
                                            : [
                                                { label: 'Absence Ded.', amount: bd.absence_deduction }
                                              ]
                                        ),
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
                                                    <div>
                                                        <div className="text-base font-black text-slate-900 dark:text-white leading-none">
                                                            {MONTHS[slip.month - 1]} {slip.year}
                                                        </div>
                                                        <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                                                            Month Days: {cardMonthDays || '—'}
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
                                                     <span className="text-[9px] font-black uppercase tracking-tighter text-slate-400 dark:text-slate-500">Work Days</span>
                                                     <span className="text-sm font-black text-slate-800 dark:text-slate-200 mt-0.5">{cardMonthDays > 0 ? cardWorkingDays : '—'}</span>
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
                                                     <span className="text-sm font-black text-blue-600 dark:text-blue-400 mt-0.5">{slip.total_leaves ?? '—'}</span>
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
                                                {bd && (
                                                    <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-emerald-50/40 dark:bg-emerald-950/20 border border-emerald-200/40 dark:border-emerald-500/15 text-[11px]">
                                                        <span className="font-semibold text-slate-500 dark:text-slate-400">Basic Salary (Monthly)</span>
                                                        <strong className="text-slate-800 dark:text-white tabular-nums">{formatCurr(cardMonthlyBasic)}</strong>
                                                    </div>
                                                )}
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

                                            {/* Net Pay */}
                                            <div className="mt-4 pt-4 border-t-2 border-dashed border-slate-200 dark:border-slate-800 flex justify-between items-center">
                                                <span className="text-xs font-black uppercase tracking-wider text-slate-500">Net Pay</span>
                                                <span className="text-xl font-black text-emerald-600 dark:text-emerald-400 tracking-tight">{formatCurr(slip.take_home)}</span>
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
                    /* Compact One-Screen Passbook View (zero horizontal scroll, fits summary + filters + ledger on screen) */
                    <div className="flex-1 min-h-0 flex flex-col gap-1.5">
                        {isPaybookLoading ? (
                            <div className="flex-1 flex flex-col items-center justify-center p-6 bg-white dark:bg-slate-900 border dark:border-slate-800 rounded-2xl shadow-sm space-y-3">
                                <div className="relative flex items-center justify-center">
                                    <motion.div
                                        animate={{ rotate: 360 }}
                                        transition={{ repeat: Infinity, duration: 1.2, ease: "linear" }}
                                        className="w-10 h-10 rounded-full border-4 border-slate-100 dark:border-slate-800 border-t-orange-500 dark:border-t-orange-400"
                                    />
                                    <div className="absolute w-3.5 h-3.5 rounded-full bg-orange-500/20 dark:bg-orange-400/20 blur-sm animate-pulse" />
                                </div>
                                <div className="text-center space-y-0.5">
                                    <h4 className="text-xs font-black text-slate-800 dark:text-slate-200 tracking-wide animate-pulse">
                                        Fetching Passbook Data...
                                    </h4>
                                    <p className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                                        Connecting to database
                                    </p>
                                </div>
                            </div>
                        ) : !paybook || (filteredPassbookEntries.length === 0 && periodMode === "all" && typeFilter === "all") ? (
                            <motion.div
                                initial={{ opacity: 0, scale: 0.95 }}
                                animate={{ opacity: 1, scale: 1 }}
                                className="flex-1 bg-white dark:bg-slate-900 border dark:border-slate-800 rounded-2xl p-6 text-center flex flex-col items-center justify-center"
                            >
                                <div className="w-12 h-12 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mb-3">
                                    <Receipt className="w-6 h-6 text-slate-400" />
                                </div>
                                <h3 className="text-sm font-black text-slate-900 dark:text-white mb-1">No Passbook Records</h3>
                                <p className="text-xs font-medium text-slate-500 max-w-[230px] leading-snug">
                                    No generated salary slips, advances, or salary payments found yet.
                                </p>
                            </motion.div>
                        ) : (
                            <>
                                {/* Unified Compact Summary Card */}
                                {(() => {
                                    const s = paybook.summary
                                    const dueBal = s.closingBalance ?? 0
                                    const dueLabel = dueBal > 0
                                        ? "Amount Due (Payable)"
                                        : dueBal < 0
                                        ? "Adv. Recoverable"
                                        : "Settled"
                                    const dueColor = dueBal > 0
                                        ? "text-amber-600 dark:text-amber-400"
                                        : dueBal < 0
                                        ? "text-rose-600 dark:text-rose-400"
                                        : "text-emerald-600 dark:text-emerald-400"

                                    return (
                                        <div className="flex-none bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl px-2.5 py-2 shadow-sm space-y-1.5">
                                            {/* Row 1: Amount Due & Net Earn */}
                                            <div className="grid grid-cols-2 gap-1.5">
                                                <div className="bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/50 dark:border-amber-500/20 rounded-xl px-2.5 py-1.5">
                                                    <div className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                        <Wallet className="w-3 h-3 text-amber-500 shrink-0" />
                                                        <span className="truncate">{dueLabel}</span>
                                                    </div>
                                                    <div className={`text-sm font-black tabular-nums leading-tight mt-0.5 ${dueColor}`}>
                                                        {formatPassbookCurr(dueBal)}
                                                    </div>
                                                </div>

                                                <div className="bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/50 dark:border-emerald-500/20 rounded-xl px-2.5 py-1.5">
                                                    <div className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-emerald-700/80 dark:text-emerald-400/80">
                                                        <TrendingUp className="w-3 h-3 text-emerald-500 shrink-0" />
                                                        <span className="truncate">Total Net Earn</span>
                                                    </div>
                                                    <div className="text-sm font-black tabular-nums text-emerald-600 dark:text-emerald-400 leading-tight mt-0.5">
                                                        {formatPassbookCurr(s.totalNetEarning)}
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Row 2: Total Paid & Advances */}
                                            <div className="grid grid-cols-2 gap-1.5">
                                                <div className="bg-blue-50/70 dark:bg-blue-500/10 border border-blue-200/50 dark:border-blue-500/20 rounded-xl px-2.5 py-1.5 flex items-center justify-between gap-1">
                                                    <span className="text-[9px] font-bold uppercase tracking-wider text-blue-700/80 dark:text-blue-400/80">Paid</span>
                                                    <span className="text-xs font-black tabular-nums text-blue-600 dark:text-blue-400">
                                                        {formatPassbookCurr(s.totalPaid)}
                                                    </span>
                                                </div>

                                                <div className="bg-indigo-50/70 dark:bg-indigo-500/10 border border-indigo-200/50 dark:border-indigo-500/20 rounded-xl px-2.5 py-1.5 flex items-center justify-between gap-1">
                                                    <span className="text-[9px] font-bold uppercase tracking-wider text-indigo-700/80 dark:text-indigo-400/80">Advances</span>
                                                    <span className="text-xs font-black tabular-nums text-indigo-600 dark:text-indigo-400">
                                                        {formatPassbookCurr(s.totalAdvancesTaken)}
                                                    </span>
                                                </div>
                                            </div>

                                            {/* Row 3 & Row 4: Gross / Ded and Recov / Pend/CF */}
                                            <div className="pt-1 border-t border-slate-100 dark:border-slate-800 space-y-0.5 text-[10px] text-slate-500">
                                                <div className="grid grid-cols-2 gap-3">
                                                    <div className="flex items-center justify-between gap-1">
                                                        <span>Gross</span>
                                                        <strong className="tabular-nums text-slate-800 dark:text-slate-200">{formatPassbookCurr(s.totalGrossEarning)}</strong>
                                                    </div>
                                                    <div className="flex items-center justify-between gap-1">
                                                        <span>Ded</span>
                                                        <strong className="tabular-nums text-rose-500">{formatPassbookCurr(s.totalDeductions)}</strong>
                                                    </div>
                                                </div>
                                                <div className="grid grid-cols-2 gap-3">
                                                    <div className="flex items-center justify-between gap-1">
                                                        <span>Recov</span>
                                                        <strong className="tabular-nums text-amber-500">{formatPassbookCurr(s.totalAdvanceRecovered)}</strong>
                                                    </div>
                                                    <div className="flex items-center justify-between gap-1">
                                                        <span>Pend/CF</span>
                                                        <strong className={`tabular-nums ${s.pendingAdvanceBalance > 0 ? "text-rose-500" : "text-emerald-500"}`}>
                                                            {formatPassbookCurr(s.pendingAdvanceBalance)}
                                                        </strong>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    )
                                })()}

                                {/* Single-Row Compact Filter Bar */}
                                <div className="flex-none bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl px-2 py-1.5 shadow-sm space-y-1.5">
                                    <div className="flex items-center justify-between gap-1.5">
                                        <Select
                                            value={periodPreset}
                                            onValueChange={(val) => applyPassbookPreset(val as "all" | "last_6" | "custom")}
                                        >
                                            <SelectTrigger className="h-7 w-[112px] text-[10px] font-bold bg-slate-100 dark:bg-slate-800 border-none rounded-lg px-2 shrink-0">
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="all" className="text-xs font-semibold">All Periods</SelectItem>
                                                <SelectItem value="last_6" className="text-xs font-semibold">Last 6 Months</SelectItem>
                                                <SelectItem value="custom" className="text-xs font-semibold">Month Range</SelectItem>
                                            </SelectContent>
                                        </Select>

                                        <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar">
                                            {([
                                                { key: "all", label: "All" },
                                                { key: "salary", label: "Salary" },
                                                { key: "advance", label: "Adv" },
                                                { key: "payment", label: "Paid" },
                                            ] as const).map((item) => (
                                                <button
                                                    key={item.key}
                                                    type="button"
                                                    onClick={() => setTypeFilter(item.key)}
                                                    className={`px-2 py-1 rounded-md text-[10px] font-bold whitespace-nowrap transition-colors ${
                                                        typeFilter === item.key
                                                            ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900"
                                                            : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                                                    }`}
                                                >
                                                    {item.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {periodPreset === "custom" && (
                                        <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                                            <div className="flex items-center gap-1">
                                                <span className="text-[9px] font-bold uppercase text-slate-400">From</span>
                                                <Select value={String(fromMonth)} onValueChange={(v) => setFromMonth(Number(v))}>
                                                    <SelectTrigger className="h-6 text-[10px] bg-slate-50 dark:bg-slate-800 border-none rounded px-1.5 flex-1">
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        {MONTHS.map((m, i) => (
                                                            <SelectItem key={m} value={String(i + 1)}>{m.slice(0, 3)}</SelectItem>
                                                        ))}
                                                    </SelectContent>
                                                </Select>
                                                <Select value={String(fromYear)} onValueChange={(v) => setFromYear(Number(v))}>
                                                    <SelectTrigger className="h-6 w-16 text-[10px] bg-slate-50 dark:bg-slate-800 border-none rounded px-1.5">
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        {years.map((y) => (
                                                            <SelectItem key={y} value={String(y)}>{y}</SelectItem>
                                                        ))}
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <span className="text-[9px] font-bold uppercase text-slate-400">To</span>
                                                <Select value={String(toMonth)} onValueChange={(v) => setToMonth(Number(v))}>
                                                    <SelectTrigger className="h-6 text-[10px] bg-slate-50 dark:bg-slate-800 border-none rounded px-1.5 flex-1">
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        {MONTHS.map((m, i) => (
                                                            <SelectItem key={m} value={String(i + 1)}>{m.slice(0, 3)}</SelectItem>
                                                        ))}
                                                    </SelectContent>
                                                </Select>
                                                <Select value={String(toYear)} onValueChange={(v) => setToYear(Number(v))}>
                                                    <SelectTrigger className="h-6 w-16 text-[10px] bg-slate-50 dark:bg-slate-800 border-none rounded px-1.5">
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        {years.map((y) => (
                                                            <SelectItem key={y} value={String(y)}>{y}</SelectItem>
                                                        ))}
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Compact One-Screen Ledger Card (No Horizontal Scroll + Tap Row for Full Details) */}
                                <div className="flex-1 min-h-0 flex flex-col bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
                                    {/* Sticky Table Column Header */}
                                    <div className="flex-none grid grid-cols-[minmax(0,1fr)_80px_84px] items-center gap-1.5 px-2.5 py-1.5 bg-slate-100/90 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[9px] font-black uppercase tracking-wider text-slate-500">
                                        <div>Date &amp; Transaction</div>
                                        <div className="text-right">Cr (+) / Dr (−)</div>
                                        <div className="text-right">Balance</div>
                                    </div>

                                    {/* Scrollable Compact Rows */}
                                    <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 hide-scrollbar">
                                        {periodMode === "custom" && (
                                            <div className="grid grid-cols-[minmax(0,1fr)_80px_84px] items-center gap-1.5 px-2.5 py-1.5 bg-slate-50/70 dark:bg-slate-800/30 text-[11px]">
                                                <div className="min-w-0">
                                                    <div className="font-bold text-slate-600 dark:text-slate-300 truncate">Opening Balance</div>
                                                    <div className="text-[9px] text-slate-400">{MONTHS[fromMonth - 1].slice(0, 3)} 01, {fromYear}</div>
                                                </div>
                                                <div className="text-right text-slate-400">—</div>
                                                <div className={`text-right font-black tabular-nums ${
                                                    paybook.openingBalance > 0
                                                        ? "text-amber-500"
                                                        : paybook.openingBalance < 0
                                                        ? "text-rose-500"
                                                        : "text-slate-400"
                                                }`}>
                                                    {formatPassbookCurr(paybook.openingBalance)}
                                                </div>
                                            </div>
                                        )}

                                        {filteredPassbookEntries.length === 0 ? (
                                            <div className="px-3 py-8 text-center text-xs text-slate-400">
                                                No transactions match this filter.
                                            </div>
                                        ) : (
                                            filteredPassbookEntries.map((entry) => {
                                                const isExpanded = expandedEntryId === entry.id
                                                const debitAmt = entry.type === "advance"
                                                    ? entry.advanceTaken
                                                    : entry.type === "payment"
                                                    ? entry.paidAmount
                                                    : 0

                                                return (
                                                    <div key={entry.id} className="transition-colors hover:bg-slate-50/60 dark:hover:bg-slate-800/25">
                                                        <button
                                                            type="button"
                                                            onClick={() => setExpandedEntryId(isExpanded ? null : entry.id)}
                                                            className="w-full text-left grid grid-cols-[minmax(0,1fr)_80px_84px] items-center gap-1.5 px-2.5 py-2"
                                                        >
                                                            {/* Left: Date + Badge + 1-line Title/Particulars */}
                                                            <div className="min-w-0">
                                                                <div className="flex items-center gap-1 min-w-0">
                                                                    {entry.type === "salary" && (
                                                                        <span className="inline-flex items-center gap-0.5 px-1 py-0 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[9px] font-bold shrink-0">
                                                                            <ArrowDownLeft className="w-2.5 h-2.5" />Sal
                                                                        </span>
                                                                    )}
                                                                    {entry.type === "advance" && (
                                                                        <span className="inline-flex items-center gap-0.5 px-1 py-0 rounded bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[9px] font-bold shrink-0">
                                                                            <ArrowUpRight className="w-2.5 h-2.5" />Adv
                                                                        </span>
                                                                    )}
                                                                    {entry.type === "payment" && (
                                                                        <span className="inline-flex items-center gap-0.5 px-1 py-0 rounded bg-blue-500/15 text-blue-700 dark:text-blue-400 text-[9px] font-bold shrink-0">
                                                                            <CheckCircle2 className="w-2.5 h-2.5" />Paid
                                                                        </span>
                                                                    )}
                                                                    <span className="text-[11px] font-bold text-slate-900 dark:text-white truncate">
                                                                        {entry.title}
                                                                    </span>
                                                                    <ChevronDown className={`w-3 h-3 text-slate-400 shrink-0 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                                                                </div>
                                                                <div className="flex items-center gap-1 text-[9px] text-slate-500 dark:text-slate-400 mt-0.5 min-w-0">
                                                                    <span className="font-semibold shrink-0">{formatShortDateLabel(entry.date)}</span>
                                                                    <span>·</span>
                                                                    <span className="truncate">
                                                                        {entry.type === "salary"
                                                                            ? `${entry.statusLabel} · Slip ${formatPassbookCurr(entry.takeHome)}`
                                                                            : entry.particulars}
                                                                    </span>
                                                                </div>
                                                            </div>

                                                            {/* Middle: Credit (+) or Debit (-) */}
                                                            <div className="text-right tabular-nums shrink-0">
                                                                {entry.type === "salary" ? (
                                                                    <>
                                                                        <div className="text-[11px] font-black text-emerald-600 dark:text-emerald-400">
                                                                            {entry.netEarning > 0 ? `+${formatPassbookCurr(entry.netEarning)}` : formatPassbookCurr(0)}
                                                                        </div>
                                                                        {entry.advanceRecovered > 0 && (
                                                                            <div className="text-[8.5px] font-semibold text-amber-600 dark:text-amber-400">
                                                                                Rec {formatPassbookCurr(entry.advanceRecovered)}
                                                                            </div>
                                                                        )}
                                                                    </>
                                                                ) : (
                                                                    <>
                                                                        <div className={`text-[11px] font-black ${entry.type === "advance" ? "text-rose-500" : "text-blue-500"}`}>
                                                                            {debitAmt > 0 ? `-${formatPassbookCurr(debitAmt)}` : "—"}
                                                                        </div>
                                                                        <div className="text-[8.5px] font-semibold text-slate-400 truncate">
                                                                            {entry.type === "advance" ? (entry.statusLabel.startsWith("Adjusted") ? "Adjusted" : "Pending") : "Paid"}
                                                                        </div>
                                                                    </>
                                                                )}
                                                            </div>

                                                            {/* Right: Running Balance */}
                                                            <div className={`text-right tabular-nums shrink-0 ${
                                                                entry.runningBalance > 0
                                                                    ? "text-amber-600 dark:text-amber-400"
                                                                    : entry.runningBalance < 0
                                                                    ? "text-rose-500"
                                                                    : "text-emerald-600 dark:text-emerald-400"
                                                            }`}>
                                                                <div className="text-[11px] font-black">{formatPassbookCurr(entry.runningBalance)}</div>
                                                                <div className="text-[8px] font-bold uppercase tracking-wider opacity-80">
                                                                    {entry.runningBalance > 0 ? "Due" : entry.runningBalance < 0 ? "Adv" : "Settled"}
                                                                </div>
                                                            </div>
                                                        </button>

                                                        {/* Expandable Full Details Drawer */}
                                                        {isExpanded && (
                                                            <div className="px-2.5 pb-2.5 pt-1 bg-slate-50/90 dark:bg-slate-800/40 border-t border-dashed border-slate-200/80 dark:border-slate-700/60 text-[10px] space-y-1">
                                                                <div className="flex flex-wrap items-center justify-between gap-1 text-slate-500">
                                                                    <span>Date: <strong className="text-slate-800 dark:text-slate-200">{formatDateLabel(entry.date)}</strong></span>
                                                                    {entry.secondaryDate && (
                                                                        <span>Gen: <strong className="text-slate-800 dark:text-slate-200">{formatDateLabel(entry.secondaryDate)}</strong></span>
                                                                    )}
                                                                    <Badge variant="secondary" className="text-[9px] px-1.5 py-0 font-semibold">
                                                                        {entry.statusLabel}
                                                                    </Badge>
                                                                </div>
                                                                <div className="text-slate-600 dark:text-slate-300 break-words">
                                                                    {entry.particulars}
                                                                </div>
                                                                {entry.type === "salary" && (
                                                                    <div className="grid grid-cols-2 gap-1.5 pt-1 text-[9.5px] tabular-nums">
                                                                        <div className="bg-white dark:bg-slate-900 rounded px-1.5 py-1 border border-slate-100 dark:border-slate-800">
                                                                            <span className="text-slate-400 block">Gross Earning</span>
                                                                            <strong className="text-slate-800 dark:text-white">{formatPassbookCurr(entry.grossEarning)}</strong>
                                                                        </div>
                                                                        <div className="bg-white dark:bg-slate-900 rounded px-1.5 py-1 border border-slate-100 dark:border-slate-800">
                                                                            <span className="text-slate-400 block">Deduction</span>
                                                                            <strong className="text-rose-500">{formatPassbookCurr(entry.deduction + entry.advanceRecovered)}</strong>
                                                                            {entry.advanceRecovered > 0 && (
                                                                                <span className="text-[8.5px] text-slate-400 block">
                                                                                    {entry.deduction > 0 ? `Ded ${formatPassbookCurr(entry.deduction)} + ` : ""}
                                                                                    Adv {formatPassbookCurr(entry.advanceRecovered)}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        <div className="bg-white dark:bg-slate-900 rounded px-1.5 py-1 border border-slate-100 dark:border-slate-800">
                                                                            <span className="text-slate-400 block">Net Salary</span>
                                                                            <strong className="text-emerald-600">{formatPassbookCurr(entry.takeHome)}</strong>
                                                                        </div>
                                                                        <div className="bg-white dark:bg-slate-900 rounded px-1.5 py-1 border border-slate-100 dark:border-slate-800">
                                                                            <span className="text-slate-400 block">CF Value</span>
                                                                            <strong className={entry.carryForwardGenerated > 0 ? "text-rose-500" : "text-slate-400"}>
                                                                                {entry.carryForwardGenerated > 0 ? formatPassbookCurr(entry.carryForwardGenerated) : "—"}
                                                                            </strong>
                                                                        </div>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                )
                                            })
                                        )}
                                    </div>

                                    {/* Sticky Period Totals Footer */}
                                    {(() => {
                                        const s = paybook.summary
                                        return (
                                            <div className="flex-none grid grid-cols-[minmax(0,1fr)_80px_84px] items-center gap-1.5 px-2.5 py-2 bg-slate-100 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-800 text-[10px]">
                                                <div className="min-w-0">
                                                    <div className="font-black uppercase tracking-wider text-slate-600 dark:text-slate-300 text-[9px]">
                                                        Period Totals {typeFilter !== "all" ? "(Full)" : ""}
                                                    </div>
                                                    <div className="text-[9px] text-slate-500 tabular-nums truncate">
                                                        G {formatPassbookCurr(s.totalGrossEarning)} · D {formatPassbookCurr(s.totalDeductions)}
                                                    </div>
                                                </div>
                                                <div className="text-right tabular-nums leading-tight shrink-0">
                                                    <div className="font-black text-emerald-600 dark:text-emerald-400 text-[9.5px]">
                                                        +{formatPassbookCurr(s.totalNetEarning)}
                                                    </div>
                                                    <div className="font-bold text-rose-500 text-[9.5px]">
                                                        -{formatPassbookCurr(s.totalAdvancesTaken + s.totalPaid)}
                                                    </div>
                                                </div>
                                                <div className={`text-right font-black tabular-nums text-[11px] shrink-0 ${
                                                    s.closingBalance > 0
                                                        ? "text-amber-600 dark:text-amber-400"
                                                        : s.closingBalance < 0
                                                        ? "text-rose-500"
                                                        : "text-emerald-600 dark:text-emerald-400"
                                                }`}>
                                                    {formatPassbookCurr(s.closingBalance)}
                                                </div>
                                            </div>
                                        )
                                    })()}
                                </div>
                            </>
                        )}
                    </div>
                )}
            </div>
        </div>
    )
}
