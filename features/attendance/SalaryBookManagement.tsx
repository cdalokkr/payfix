"use client"

import React, { useState, useMemo, useEffect } from "react"
import { format } from "date-fns"
import { trpc } from "@/lib/trpc/client"
import { cn } from "@/lib/utils"
import {
    BookOpen,
    Wallet,
    TrendingUp,
    CreditCard,
    HandCoins,
    Download,
    Filter,
    ArrowDownLeft,
    ArrowUpRight,
    CheckCircle2,
    Clock,
    User as UserIcon,
    Calendar as CalendarIcon,
    Loader2,
    RotateCcw,
} from "lucide-react"
import { CardShell } from "./CardShell"
import { CompactMetricCard } from "@/components/dashboard/compact-metric-card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"

const MONTHS = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
]

const formatCurr = (amount: number) => {
    const abs = Math.abs(Number(amount) || 0)
    const formatted = new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
        maximumFractionDigits: 2,
    }).format(abs)
    return amount < 0 ? `-${formatted}` : formatted
}

const formatDateLabel = (dateStr: string) => {
    if (!dateStr) return "—"
    const [y, m, d] = dateStr.split('-').map(Number)
    if (!y || !m || !d) return dateStr
    return format(new Date(y, m - 1, d), "dd MMM yyyy")
}

export function SalaryBookManagement() {
    const now = new Date()
    const currentYear = now.getFullYear()
    const currentMonth = now.getMonth() + 1

    const [selectedProfileId, setSelectedProfileId] = useState<string>("")
    const [periodMode, setPeriodMode] = useState<"all" | "custom">("all")
    const [fromMonth, setFromMonth] = useState<number>(4)
    const [fromYear, setFromYear] = useState<number>(currentYear)
    const [toMonth, setToMonth] = useState<number>(currentMonth)
    const [toYear, setToYear] = useState<number>(currentYear)
    const [typeFilter, setTypeFilter] = useState<"all" | "salary" | "advance" | "payment">("all")
    const [isExporting, setIsExporting] = useState(false)

    const { data: employees, isLoading: employeesLoading } = trpc.salary.getSalaryBookEmployees.useQuery()

    // Auto-select first active employee on initial load
    useEffect(() => {
        if (!selectedProfileId && employees && employees.length > 0) {
            const firstActive = employees.find((e) => e.status === 'active') || employees[0]
            setSelectedProfileId(firstActive.id)
        }
    }, [employees, selectedProfileId])

    const queryInput = useMemo(() => ({
        profileId: selectedProfileId,
        ...(periodMode === "custom" ? { fromMonth, fromYear, toMonth, toYear } : {}),
    }), [selectedProfileId, periodMode, fromMonth, fromYear, toMonth, toYear])

    const { data: salaryBook, isLoading: bookLoading, isFetching: bookFetching } = trpc.salary.getSalaryBook.useQuery(
        queryInput,
        { enabled: Boolean(selectedProfileId) }
    )

    const years = useMemo(() => {
        const list: number[] = []
        for (let y = currentYear - 2; y <= currentYear + 1; y++) {
            list.push(y)
        }
        return list
    }, [currentYear])

    const filteredEntries = useMemo(() => {
        if (!salaryBook?.entries) return []
        if (typeFilter === "all") return salaryBook.entries
        return salaryBook.entries.filter((e) => e.type === typeFilter)
    }, [salaryBook?.entries, typeFilter])

    const applyPreset = (preset: "all" | "fy_2026" | "apr_nov_2026" | "last_6") => {
        if (preset === "all") {
            setPeriodMode("all")
            return
        }
        setPeriodMode("custom")
        if (preset === "apr_nov_2026") {
            setFromMonth(4)
            setFromYear(2026)
            setToMonth(11)
            setToYear(2026)
        } else if (preset === "fy_2026") {
            const fyStartYear = currentMonth >= 4 ? currentYear : currentYear - 1
            setFromMonth(4)
            setFromYear(fyStartYear)
            setToMonth(currentMonth)
            setToYear(currentYear)
        } else if (preset === "last_6") {
            const start = new Date(currentYear, currentMonth - 6, 1)
            setFromMonth(start.getMonth() + 1)
            setFromYear(start.getFullYear())
            setToMonth(currentMonth)
            setToYear(currentYear)
        }
    }

    const summary = salaryBook?.summary
    const isLoadingData = employeesLoading || (Boolean(selectedProfileId) && bookLoading)

    const dueBalance = summary?.closingBalance ?? 0
    const dueTheme = dueBalance > 0 ? "amber" : dueBalance < 0 ? "rose" : "emerald"

    const handleExportPdf = async () => {
        if (!salaryBook) return
        try {
            setIsExporting(true)
            const { default: jsPDF } = await import("jspdf")
            const { default: autoTable } = await import("jspdf-autotable")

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
                `Staff: ${salaryBook.employee.full_name} (${salaryBook.employee.designation_name || salaryBook.employee.role})`,
                14,
                24
            )
            doc.text(`Period: ${periodLabel}   |   Generated: ${format(new Date(), "dd MMM yyyy, hh:mm a")}`, 14, 30)

            const s = salaryBook.summary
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
                    `Rs. ${salaryBook.openingBalance.toFixed(2)}`,
                ])
            }

            for (const entry of filteredEntries) {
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

            const safeName = (salaryBook.employee.full_name || "staff").replace(/\s+/g, "_")
            doc.save(`Salary_Book_${safeName}.pdf`)
        } finally {
            setIsExporting(false)
        }
    }

    return (
        <div className="space-y-4">
            {/* Staff & Period Filter Controls */}
            <CardShell
                title="Staff & Period Selection"
                description="Select a staff member and period to view their complete bank-style salary & advance passbook"
                icon={Filter}
                headerActions={
                    <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                            type="button"
                            variant={periodMode === "all" ? "default" : "outline"}
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => applyPreset("all")}
                        >
                            All Periods
                        </Button>
                        <Button
                            type="button"
                            variant={
                                periodMode === "custom" && fromMonth === 4 && fromYear === 2026 && toMonth === 11 && toYear === 2026
                                    ? "default"
                                    : "outline"
                            }
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => applyPreset("apr_nov_2026")}
                        >
                            Apr–Nov 2026
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => applyPreset("last_6")}
                        >
                            Last 6 Months
                        </Button>
                        {typeFilter !== "all" && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 text-xs"
                                onClick={() => setTypeFilter("all")}
                            >
                                <RotateCcw className="w-3 h-3 mr-1" /> Reset Type
                            </Button>
                        )}
                    </div>
                }
            >
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    {/* Staff Selector */}
                    <div className="md:col-span-4 space-y-1.5">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                            <UserIcon className="w-3.5 h-3.5" /> Select Staff
                        </label>
                        <Select value={selectedProfileId} onValueChange={setSelectedProfileId}>
                            <SelectTrigger className="w-full">
                                <SelectValue placeholder={employeesLoading ? "Loading staff..." : "Select staff member"} />
                            </SelectTrigger>
                            <SelectContent>
                                {employees?.map((emp) => (
                                    <SelectItem key={emp.id} value={emp.id}>
                                        <div className="flex items-center gap-2">
                                            <span className="font-medium">{emp.full_name}</span>
                                            {emp.designation_name && (
                                                <span className="text-xs text-muted-foreground">({emp.designation_name})</span>
                                            )}
                                            {emp.status !== "active" && (
                                                <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                                                    {emp.status}
                                                </Badge>
                                            )}
                                        </div>
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    {/* Period Mode */}
                    <div className="md:col-span-2 space-y-1.5">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                            <CalendarIcon className="w-3.5 h-3.5" /> Period
                        </label>
                        <Select value={periodMode} onValueChange={(v) => setPeriodMode(v as "all" | "custom")}>
                            <SelectTrigger className="w-full">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All Time</SelectItem>
                                <SelectItem value="custom">Month Range</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    {/* Custom Range Selectors */}
                    {periodMode === "custom" && (
                        <>
                            <div className="md:col-span-2 space-y-1.5">
                                <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">From</label>
                                <div className="flex gap-1.5">
                                    <Select value={String(fromMonth)} onValueChange={(v) => setFromMonth(Number(v))}>
                                        <SelectTrigger className="w-full">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {MONTHS.map((m, i) => (
                                                <SelectItem key={m} value={String(i + 1)}>{m.slice(0, 3)}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    <Select value={String(fromYear)} onValueChange={(v) => setFromYear(Number(v))}>
                                        <SelectTrigger className="w-24">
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

                            <div className="md:col-span-2 space-y-1.5">
                                <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">To</label>
                                <div className="flex gap-1.5">
                                    <Select value={String(toMonth)} onValueChange={(v) => setToMonth(Number(v))}>
                                        <SelectTrigger className="w-full">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {MONTHS.map((m, i) => (
                                                <SelectItem key={m} value={String(i + 1)}>{m.slice(0, 3)}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    <Select value={String(toYear)} onValueChange={(v) => setToYear(Number(v))}>
                                        <SelectTrigger className="w-24">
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
                        </>
                    )}

                    {/* Entry Type Filter */}
                    <div className={cn("space-y-1.5", periodMode === "custom" ? "md:col-span-2" : "md:col-span-3")}>
                        <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Entry Filter</label>
                        <Select value={typeFilter} onValueChange={(v) => setTypeFilter(v as any)}>
                            <SelectTrigger className="w-full">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All Transactions</SelectItem>
                                <SelectItem value="salary">Salaries Only</SelectItem>
                                <SelectItem value="advance">Advances Only</SelectItem>
                                <SelectItem value="payment">Payments Only</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                </div>
            </CardShell>

            {/* Dynamic Summary KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <CompactMetricCard
                    label={
                        dueBalance > 0
                            ? "Total Amount Due (Payable)"
                            : dueBalance < 0
                            ? "Total Amount Due (Advance Recoverable)"
                            : "Total Amount Due (Settled)"
                    }
                    value={formatCurr(dueBalance)}
                    icon={Wallet}
                    theme={dueTheme}
                    loading={isLoadingData}
                    delay={0}
                />
                <CompactMetricCard
                    label="Total Net Earning"
                    value={formatCurr(summary?.totalNetEarning ?? 0)}
                    icon={TrendingUp}
                    theme="emerald"
                    loading={isLoadingData}
                    delay={0.05}
                />
                <CompactMetricCard
                    label="Total Paid"
                    value={formatCurr(summary?.totalPaid ?? 0)}
                    icon={CreditCard}
                    theme="blue"
                    loading={isLoadingData}
                    delay={0.1}
                />
                <CompactMetricCard
                    label="Advances Taken (Period)"
                    value={formatCurr(summary?.totalAdvancesTaken ?? 0)}
                    icon={HandCoins}
                    theme="indigo"
                    loading={isLoadingData}
                    delay={0.15}
                />
            </div>

            {/* Staff Breakdown Strip */}
            {salaryBook && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-primary/10 bg-background/50 backdrop-blur-md text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-foreground">{salaryBook.employee.full_name}</span>
                        {salaryBook.employee.designation_name && (
                            <Badge variant="outline" className="text-[10px]">
                                {salaryBook.employee.designation_name}
                            </Badge>
                        )}
                        <Badge variant={salaryBook.employee.status === "active" ? "secondary" : "destructive"} className="text-[10px] capitalize">
                            {salaryBook.employee.status}
                        </Badge>
                        {bookFetching && <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />}
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-muted-foreground">
                        <span>
                            Gross Earning: <strong className="text-foreground tabular-nums">{formatCurr(summary?.totalGrossEarning ?? 0)}</strong>
                        </span>
                        <span>
                            Absence/Other Ded.: <strong className="text-rose-600 tabular-nums">{formatCurr(summary?.totalDeductions ?? 0)}</strong>
                        </span>
                        <span>
                            Adv. Recovered in Slips: <strong className="text-amber-600 tabular-nums">{formatCurr(summary?.totalAdvanceRecovered ?? 0)}</strong>
                        </span>
                        <span>
                            Pending Adv. / CF: <strong className={cn("tabular-nums", (summary?.pendingAdvanceBalance ?? 0) > 0 ? "text-rose-600" : "text-emerald-600")}>
                                {formatCurr(summary?.pendingAdvanceBalance ?? 0)}
                            </strong>
                        </span>
                        {periodMode === "custom" && (
                            <span>
                                Overall Lifetime Due: <strong className="text-foreground tabular-nums">{formatCurr(summary?.overallAmountDue ?? 0)}</strong>
                            </span>
                        )}
                    </div>
                </div>
            )}

            {/* Bank-Passbook Style Ledger */}
            <CardShell
                title="Salary Passbook Ledger"
                description={
                    salaryBook
                        ? `${filteredEntries.length} transaction${filteredEntries.length === 1 ? "" : "s"} shown${periodMode === "custom" ? ` · Opening Balance: ${formatCurr(salaryBook.openingBalance)}` : ""}`
                        : "Chronological ledger of advances, monthly salary earnings, deductions, recoveries, and payments"
                }
                icon={BookOpen}
                headerActions={
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleExportPdf}
                        disabled={!salaryBook || isExporting || filteredEntries.length === 0}
                    >
                        {isExporting ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Download className="w-4 h-4 mr-1.5" />}
                        Export PDF
                    </Button>
                }
            >
                {isLoadingData ? (
                    <div className="flex items-center justify-center py-16 text-muted-foreground gap-2 text-sm">
                        <Loader2 className="w-5 h-5 animate-spin" />
                        Loading staff salary passbook...
                    </div>
                ) : !salaryBook || (filteredEntries.length === 0 && periodMode === "all") ? (
                    <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
                        <BookOpen className="w-10 h-10 mb-3 opacity-30" />
                        <p className="font-semibold text-foreground">No Passbook Entries Found</p>
                        <p className="text-xs mt-1 max-w-sm">
                            No generated payslips, advances, or salary payments match the selected staff and filters.
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto rounded-xl border border-border/60">
                        <table className="w-full min-w-[980px] text-left border-collapse text-xs">
                            <thead>
                                <tr className="bg-muted/60 text-[10px] font-bold uppercase tracking-wider text-muted-foreground border-b border-border/60">
                                    <th className="px-3 py-3 whitespace-nowrap">Date</th>
                                    <th className="px-3 py-3">Type & Particulars</th>
                                    <th className="px-3 py-3 text-right whitespace-nowrap">Gross Earning</th>
                                    <th className="px-3 py-3 text-right whitespace-nowrap">Deduction</th>
                                    <th className="px-3 py-3 text-right whitespace-nowrap">Net Salary</th>
                                    <th className="px-3 py-3 text-right whitespace-nowrap">CF Value</th>
                                    <th className="px-3 py-3 text-right whitespace-nowrap">Adv / Paid (Dr −)</th>
                                    <th className="px-3 py-3 text-right whitespace-nowrap">Balance</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border/50">
                                {periodMode === "custom" && (
                                    <tr className="bg-muted/25 font-semibold">
                                        <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                                            {MONTHS[fromMonth - 1].slice(0, 3)} 01, {fromYear}
                                        </td>
                                        <td className="px-3 py-2.5" colSpan={6}>
                                            <span className="uppercase tracking-wider text-[10px] text-muted-foreground">
                                                Opening Balance Brought Forward
                                            </span>
                                        </td>
                                        <td className={cn(
                                            "px-3 py-2.5 text-right font-bold tabular-nums whitespace-nowrap",
                                            salaryBook.openingBalance > 0
                                                ? "text-amber-600"
                                                : salaryBook.openingBalance < 0
                                                ? "text-rose-600"
                                                : "text-muted-foreground"
                                        )}>
                                            {formatCurr(salaryBook.openingBalance)}
                                        </td>
                                    </tr>
                                )}

                                {filteredEntries.length === 0 ? (
                                    <tr>
                                        <td colSpan={8} className="px-3 py-8 text-center text-muted-foreground">
                                            No entries in this period.
                                        </td>
                                    </tr>
                                ) : (
                                    filteredEntries.map((entry) => {
                                        const debitAmt = entry.type === "advance"
                                            ? entry.advanceTaken
                                            : entry.type === "payment"
                                            ? entry.paidAmount
                                            : 0

                                        return (
                                            <tr key={entry.id} className="hover:bg-muted/30 transition-colors">
                                                {/* Date */}
                                                <td className="px-3 py-3 whitespace-nowrap align-top">
                                                    <div className="font-semibold text-foreground">{formatDateLabel(entry.date)}</div>
                                                    {entry.type === "salary" && entry.secondaryDate && (
                                                        <div className="text-[10px] text-muted-foreground mt-0.5">
                                                            Gen: {formatDateLabel(entry.secondaryDate)}
                                                        </div>
                                                    )}
                                                </td>

                                                {/* Type & Particulars */}
                                                <td className="px-3 py-3 align-top max-w-[340px]">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        {entry.type === "salary" && (
                                                            <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/20 text-[10px] px-1.5 py-0 gap-1" variant="outline">
                                                                <ArrowDownLeft className="w-3 h-3" /> Salary
                                                            </Badge>
                                                        )}
                                                        {entry.type === "advance" && (
                                                            <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/20 text-[10px] px-1.5 py-0 gap-1" variant="outline">
                                                                <ArrowUpRight className="w-3 h-3" /> Advance
                                                            </Badge>
                                                        )}
                                                        {entry.type === "payment" && (
                                                            <Badge className="bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/20 text-[10px] px-1.5 py-0 gap-1" variant="outline">
                                                                <CheckCircle2 className="w-3 h-3" /> Paid
                                                            </Badge>
                                                        )}
                                                        <span className="font-semibold text-foreground">{entry.title}</span>
                                                        <Badge variant="secondary" className="text-[10px] px-1.5 py-0 font-medium">
                                                            {entry.statusLabel}
                                                        </Badge>
                                                    </div>
                                                    <div className="text-[11px] text-muted-foreground mt-1 break-words whitespace-pre-line">
                                                        {entry.particulars}
                                                    </div>
                                                </td>

                                                {/* Gross Earning */}
                                                <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap align-top font-medium text-foreground">
                                                    {entry.grossEarning > 0 ? formatCurr(entry.grossEarning) : "—"}
                                                </td>

                                                {/* Deduction (Absence/Other + Adv. Recovery) */}
                                                <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap align-top">
                                                    {entry.type === "salary" && (entry.deduction + entry.advanceRecovered) > 0 ? (
                                                        <div>
                                                            <div className="font-medium text-rose-600">
                                                                {formatCurr(entry.deduction + entry.advanceRecovered)}
                                                            </div>
                                                            {entry.advanceRecovered > 0 && (
                                                                <div className="text-[10px] text-muted-foreground">
                                                                    {entry.deduction > 0 ? `Ded: ${formatCurr(entry.deduction)} + ` : ""}
                                                                    {entry.carryForwardRecovered > 0 && entry.regularAdvanceRecovered > 0
                                                                        ? `CF: ${formatCurr(entry.carryForwardRecovered)} + Adv: ${formatCurr(entry.regularAdvanceRecovered)}`
                                                                        : entry.carryForwardRecovered > 0
                                                                        ? `CF: ${formatCurr(entry.carryForwardRecovered)}`
                                                                        : `Adv: ${formatCurr(entry.regularAdvanceRecovered)}`}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <span className="text-muted-foreground">—</span>
                                                    )}
                                                </td>

                                                {/* Net Salary (Matches Salary Slip Net Pay / Take-Home) */}
                                                <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap align-top">
                                                    {entry.type === "salary" ? (
                                                        <span className="font-bold text-emerald-600">
                                                            {formatCurr(entry.takeHome)}
                                                        </span>
                                                    ) : (
                                                        <span className="text-muted-foreground">—</span>
                                                    )}
                                                </td>

                                                {/* CF Value (Carry-Forward Deficit Generated) */}
                                                <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap align-top">
                                                    {entry.type === "salary" && entry.carryForwardGenerated > 0 ? (
                                                        <span className="font-semibold text-rose-600">
                                                            {formatCurr(entry.carryForwardGenerated)}
                                                        </span>
                                                    ) : (
                                                        <span className="text-muted-foreground">—</span>
                                                    )}
                                                </td>

                                                {/* Advance / Paid (Dr -) */}
                                                <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap align-top font-bold">
                                                    {debitAmt > 0 ? (
                                                        <span className={entry.type === "advance" ? "text-rose-600" : "text-blue-600"}>
                                                            -{formatCurr(debitAmt)}
                                                        </span>
                                                    ) : (
                                                        <span className="text-muted-foreground font-normal">—</span>
                                                    )}
                                                </td>

                                                {/* Running Balance */}
                                                <td className={cn(
                                                    "px-3 py-3 text-right tabular-nums whitespace-nowrap align-top font-bold",
                                                    entry.runningBalance > 0
                                                        ? "text-amber-600"
                                                        : entry.runningBalance < 0
                                                        ? "text-rose-600"
                                                        : "text-emerald-600"
                                                )}>
                                                    <div>{formatCurr(entry.runningBalance)}</div>
                                                    <div className="text-[9px] font-semibold uppercase tracking-wider opacity-80">
                                                        {entry.runningBalance > 0
                                                            ? "Due (Payable)"
                                                            : entry.runningBalance < 0
                                                            ? "Adv. Bal"
                                                            : "Settled"}
                                                    </div>
                                                </td>
                                            </tr>
                                        )
                                    })
                                )}
                            </tbody>
                            {summary && (
                                <tfoot>
                                    <tr className="bg-muted/60 border-t-2 border-border font-bold text-xs">
                                        <td className="px-3 py-3.5 uppercase tracking-wider text-[10px] text-muted-foreground" colSpan={2}>
                                            Period Totals {typeFilter !== "all" ? "(Full Period)" : ""}
                                        </td>
                                        <td className="px-3 py-3.5 text-right tabular-nums whitespace-nowrap align-top">
                                            {formatCurr(summary.totalGrossEarning)}
                                        </td>
                                        <td className="px-3 py-3.5 text-right tabular-nums whitespace-nowrap text-rose-600 align-top">
                                            <div>{formatCurr(summary.totalDeductions + summary.totalAdvanceRecovered)}</div>
                                            {summary.totalAdvanceRecovered > 0 && (
                                                <div className="text-[10px] font-normal text-muted-foreground">
                                                    Ded: {formatCurr(summary.totalDeductions)} + Adv: {formatCurr(summary.totalAdvanceRecovered)}
                                                </div>
                                            )}
                                        </td>
                                        <td className="px-3 py-3.5 text-right tabular-nums whitespace-nowrap text-emerald-600 align-top">
                                            {formatCurr(summary.totalTakeHome ?? 0)}
                                        </td>
                                        <td className="px-3 py-3.5 text-right tabular-nums whitespace-nowrap text-rose-600 align-top">
                                            {(summary.totalCarryForwardGenerated ?? 0) > 0
                                                ? formatCurr(summary.totalCarryForwardGenerated)
                                                : "—"}
                                        </td>
                                        <td className="px-3 py-3.5 text-right tabular-nums whitespace-nowrap text-rose-600 align-top">
                                            {summary.totalAdvancesTaken + summary.totalPaid > 0
                                                ? `-${formatCurr(summary.totalAdvancesTaken + summary.totalPaid)}`
                                                : formatCurr(0)}
                                        </td>
                                        <td className={cn(
                                            "px-3 py-3.5 text-right tabular-nums whitespace-nowrap",
                                            summary.closingBalance > 0
                                                ? "text-amber-600"
                                                : summary.closingBalance < 0
                                                ? "text-rose-600"
                                                : "text-emerald-600"
                                        )}>
                                            {formatCurr(summary.closingBalance)}
                                        </td>
                                    </tr>
                                </tfoot>
                            )}
                        </table>
                    </div>
                )}
            </CardShell>
        </div>
    )
}
