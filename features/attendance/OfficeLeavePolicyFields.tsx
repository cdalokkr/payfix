"use client"

import React from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

export interface OfficeLeavePolicyFieldsProps {
    absentDeductionMultiplier: number
    onAbsentMultiplierChange: (val: number) => void
    annualPaidLeaves: number
    onAnnualPaidLeavesChange: (val: number) => void
    leaveResetCycle: 'calendar_year' | 'financial_year'
    onLeaveResetCycleChange: (val: 'calendar_year' | 'financial_year') => void
    leaveTypes: Record<string, number>
    onLeaveTypesChange: (next: Record<string, number>) => void
}

/**
 * Shared Leave Allotment, Reset Cycle (Jan-Dec vs Apr-Mar), and Absent Multiplier configuration block
 * reused by both AdminOfficeSettings and ModeratorOfficeSettings.
 */
export function OfficeLeavePolicyFields({
    absentDeductionMultiplier,
    onAbsentMultiplierChange,
    annualPaidLeaves,
    onAnnualPaidLeavesChange,
    leaveResetCycle,
    onLeaveResetCycleChange,
    leaveTypes,
    onLeaveTypesChange,
}: OfficeLeavePolicyFieldsProps) {
    return (
        <div className="p-6 border-t border-muted/20 bg-muted/5 grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="flex flex-col gap-1.5">
                <Label className="font-bold text-xs uppercase tracking-wider text-muted-foreground">
                    Absent Deduction Rule
                </Label>
                <Select
                    value={absentDeductionMultiplier.toString()}
                    onValueChange={(val) => onAbsentMultiplierChange(parseInt(val, 10))}
                >
                    <SelectTrigger className="w-[280px] bg-background">
                        <SelectValue placeholder="Select absent rule" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="1">1 Absent = 1 Day Deduction</SelectItem>
                        <SelectItem value="2">1 Absent = 2 Days Deduction</SelectItem>
                        <SelectItem value="3">1 Absent = 3 Days Deduction</SelectItem>
                    </SelectContent>
                </Select>
                <span className="text-[10px] text-muted-foreground">
                    Specify the multiplier of per-day rate deducted for every unexcused absent / LOP day.
                </span>
            </div>

            <div className="flex flex-col gap-3">
                <div className="flex flex-wrap gap-3 items-end">
                    <div className="flex flex-col gap-1.5">
                        <Label className="font-bold text-xs uppercase tracking-wider text-muted-foreground">
                            Paid Leave Allotment (Per Cycle)
                        </Label>
                        <Input
                            type="number"
                            min={0}
                            max={365}
                            step="0.5"
                            value={annualPaidLeaves}
                            onChange={(e) => onAnnualPaidLeavesChange(Math.max(0, Number(e.target.value) || 0))}
                            className="w-[160px] bg-background font-bold"
                        />
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <Label className="font-bold text-xs uppercase tracking-wider text-muted-foreground">
                            Leave Allotment Reset Cycle
                        </Label>
                        <Select
                            value={leaveResetCycle}
                            onValueChange={(v: 'calendar_year' | 'financial_year') => onLeaveResetCycleChange(v)}
                        >
                            <SelectTrigger className="w-[240px] bg-background">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="calendar_year">Calendar Year (Jan – Dec)</SelectItem>
                                <SelectItem value="financial_year">Financial Year (Apr – Mar)</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                </div>

                <div className="flex flex-wrap gap-2 items-center">
                    {(['Casual', 'Sick', 'Earned'] as const).map((typeName) => (
                        <div key={typeName} className="flex items-center gap-1.5 bg-background px-2.5 py-1 rounded-lg border border-border">
                            <span className="text-[11px] font-semibold text-muted-foreground">{typeName}:</span>
                            <Input
                                type="number"
                                min={0}
                                max={365}
                                value={leaveTypes[typeName] ?? 0}
                                onChange={(e) => {
                                    const next = { ...leaveTypes, [typeName]: Math.max(0, Number(e.target.value) || 0) }
                                    onLeaveTypesChange(next)
                                    onAnnualPaidLeavesChange(Object.values(next).reduce((a, b) => a + b, 0))
                                }}
                                className="w-14 h-6 px-1.5 text-xs font-bold border-none bg-muted/40"
                            />
                        </div>
                    ))}
                </div>

                <span className="text-[10px] text-muted-foreground">
                    Beyond this paid leave balance, urgent leaves automatically convert to <strong>Absent (Without Pay / LOP)</strong>.
                </span>
            </div>
        </div>
    )
}
