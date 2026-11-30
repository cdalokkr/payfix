"use client"

import React, { useState, useEffect, useMemo } from "react"
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
} from "@/components/ui/dialog"
import {
    Sheet,
    SheetContent,
    SheetTitle,
    SheetDescription,
} from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import {
    Clock,
    Calendar,
    FileText,
    CheckCircle2,
    UserCheck,
    UserX,
    MessageSquare,
    Save,
    CheckCheck,
    Check,
    LogIn,
    LogOut,
    AlertCircle,
    Info,
    CalendarDays,
    Loader2,
    PlusCircle,
    Plane,
    MapPin,
    ShieldAlert,
    XCircle,
    SlidersHorizontal,
} from "lucide-react"
import { format, isValid } from "date-fns"
import { motion, AnimatePresence } from "framer-motion"
import { cn } from "@/lib/utils"
import { ActionButton, EditButton } from "@/components/ui/action-button"
import { UserAvatarProfile } from "@/components/user-avatar-profile"
import { trpc } from "@/lib/trpc/client"
import { toast } from "sonner"
import { getRecordDayType } from "./attendance-columns"

export type UnifiedDrawerTab = "sessions" | "day"

interface AttendanceSessionsDrawerProps {
    isOpen: boolean
    onOpenChange: (open: boolean) => void
    record: any | null
    initialTab?: UnifiedDrawerTab
    onSessionUpdated?: () => void
}

const OUT_OF_AREA_PRESETS = [
    "Out-of-Area Field Work",
    "Client Site Visit",
    "Biometric Sync Miss",
    "Manager Approved Manual Entry",
]

const SESSION_EDIT_PRESETS = [
    "Duplicate punch",
    "Biometric time lag",
    "Manager sign-off",
    "Client meeting",
]

export function AttendanceSessionsDrawer({
    isOpen,
    onOpenChange,
    record,
    initialTab,
    onSessionUpdated,
}: AttendanceSessionsDrawerProps) {
    const utils = trpc.useUtils()

    // Active tab inside the single unified drawer
    const [activeTab, setActiveTab] = useState<UnifiedDrawerTab>("sessions")

    // Working local draft state of sessions
    const [draftSessions, setDraftSessions] = useState<any[]>([])
    const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null)

    // Out-of-Area / Manual Add Session state
    const [showAddSessionForm, setShowAddSessionForm] = useState(false)
    const [addSessionForm, setAddSessionForm] = useState({
        checkIn: "10:00",
        checkOut: "19:00",
        dayType: "Present" as "Present" | "Half Day" | "Extra Day" | "Extra Shift (Full)" | "Extra Shift (Half)",
        locationLabel: "Out-of-Area Field Work",
        remarks: "",
        verifyImmediately: true,
    })

    // Day Status / Duty / Edit / Urgent Leave / Absent controls
    const [dutyType, setDutyType] = useState<"regular" | "half_day" | "extra_full" | "extra_half">("regular")
    const [dayEditStatus, setDayEditStatus] = useState<"pending" | "verified" | "rejected" | "absent">("verified")
    const [dayEditType, setDayEditType] = useState<string>("Present")
    const [dayRemarks, setDayRemarks] = useState("")
    const [urgentLeaveType, setUrgentLeaveType] = useState("Casual")
    const [urgentLeaveHalfDay, setUrgentLeaveHalfDay] = useState(false)
    const [urgentLeaveReason, setUrgentLeaveReason] = useState("")

    // Confirmation modal state for open sessions without check-out
    const [confirmAutoOutModal, setConfirmAutoOutModal] = useState<{
        isOpen: boolean
        sessionNumbers: string
        currentTimeFormatted: string
        onConfirm: () => void
    }>({
        isOpen: false,
        sessionNumbers: "",
        currentTimeFormatted: "",
        onConfirm: () => {},
    })

    // Inline edit form state for an existing session
    const [inlineEditForm, setInlineEditForm] = useState<{
        checkInTime: string
        checkOutTime: string
        remarks: string
        status: string
    }>({
        checkInTime: "",
        checkOutTime: "",
        remarks: "",
        status: "completed",
    })

    const { data: leaveBalance, isLoading: isBalanceLoading, refetch: refetchBalance } =
        trpc.attendance.getEmployeeLeaveBalance.useQuery(
            {
                profileId: record?.profile_id,
                date: record?.date,
            },
            {
                enabled: Boolean(isOpen && record?.profile_id),
                staleTime: 0,
            }
        )

    const formatTimeForInput = (val: string | Date | null | undefined) => {
        if (!val) return ""
        const d = new Date(val)
        return isValid(d) ? format(d, "HH:mm:ss") : ""
    }

    const formatSafeTime = (val: string | Date | null | undefined) => {
        if (!val) return "--:--"
        const d = new Date(val)
        return isValid(d) ? format(d, "hh:mm:ss a") : "--:--"
    }

    const formatSafeDate = (val: string | Date | null | undefined) => {
        if (!val) return ""
        const clean = typeof val === "string" ? (val.includes("T") ? val : `${val}T00:00:00`) : val
        const d = new Date(clean)
        return isValid(d) ? format(d, "EEEE, MMMM dd, yyyy") : String(val)
    }

    useEffect(() => {
        if (record && isOpen) {
            const rawSessions: any[] = record.sessions || []
            const cloned = rawSessions.map((s, idx) => ({
                ...s,
                _original: { ...s },
                _isModified: false,
                session_number: s.session_number || idx + 1,
            }))
            setDraftSessions(cloned)
            setExpandedSessionId(null)

            const hasPunches = Boolean(record.check_in || record.check_out || cloned.length > 0)
            setActiveTab(initialTab || (hasPunches ? "sessions" : "day"))
            setShowAddSessionForm(!hasPunches)

            setDutyType(
                record.is_extra_shift
                    ? record.extra_shift_type === "half"
                        ? "extra_half"
                        : "extra_full"
                    : record.is_half_day
                        ? "half_day"
                        : "regular"
            )
            const resolvedDayType = getRecordDayType(record)
            setDayEditType(
                resolvedDayType === "Not marked"
                    ? "Absent"
                    : resolvedDayType === "Marked In" || resolvedDayType === "Marked Out"
                        ? "Present"
                        : resolvedDayType === "Applied Leave"
                            ? "On Leave"
                            : resolvedDayType
            )
            setDayEditStatus(
                record.status === "verified" || record.status === "rejected" || record.status === "absent"
                    ? record.status
                    : "pending"
            )
            setDayRemarks(record.remarks || "")
            setUrgentLeaveHalfDay(false)
            setUrgentLeaveReason("")
            setAddSessionForm({
                checkIn: "10:00",
                checkOut: "19:00",
                dayType: "Present",
                locationLabel: "Out-of-Area Field Work",
                remarks: "",
                verifyImmediately: true,
            })
        }
    }, [record, isOpen, initialTab])

    const hasUnsavedChanges = useMemo(() => draftSessions.some((s) => s._isModified), [draftSessions])

    const liveCreditedHours = useMemo(() => {
        const valid = draftSessions.filter((s) => s.status !== "rejected")
        if (valid.length === 0 && record?.working_hours) {
            return Number(record.working_hours).toFixed(2)
        }
        const totalSeconds = valid.reduce((acc, sess) => {
            if (sess.check_in && sess.check_out) {
                const inD = new Date(sess.check_in)
                const outD = new Date(sess.check_out)
                if (isValid(inD) && isValid(outD)) {
                    return acc + Math.max(0, (outD.getTime() - inD.getTime()) / 1000)
                }
            }
            return acc + (sess.working_hours ? Number(sess.working_hours) * 3600 : 0)
        }, 0)
        return (totalSeconds / 3600).toFixed(2)
    }, [draftSessions, record?.working_hours])

    const completedSessionsCount = useMemo(
        () => draftSessions.filter((s) => s.check_out && s.status !== "rejected").length,
        [draftSessions]
    )
    const openSessionsCount = useMemo(
        () => draftSessions.filter((s) => !s.check_out && s.status !== "rejected").length,
        [draftSessions]
    )

    const liveSessionDuration = useMemo(() => {
        if (!inlineEditForm.checkInTime) return null
        if (!inlineEditForm.checkOutTime) return "In Progress..."
        const dateStr = record?.date || format(new Date(), "yyyy-MM-dd")
        const inDate = new Date(`${dateStr}T${inlineEditForm.checkInTime}+05:30`)
        const outDate = new Date(`${dateStr}T${inlineEditForm.checkOutTime}+05:30`)
        if (!isValid(inDate) || !isValid(outDate)) return null
        if (outDate <= inDate) return "INVALID_TIME"
        const diffSecs = Math.max(0, (outDate.getTime() - inDate.getTime()) / 1000)
        return `${(diffSecs / 3600).toFixed(2)} hrs (${Math.floor(diffSecs / 60)}m ${Math.round(diffSecs % 60)}s)`
    }, [inlineEditForm.checkInTime, inlineEditForm.checkOutTime, record?.date])

    const refreshAndClose = (message?: string) => {
        if (message) toast.success(message)
        utils.attendance.getAttendance.invalidate()
        refetchBalance()
        onSessionUpdated?.()
        onOpenChange(false)
    }

    const batchUpdateMutation = trpc.attendance.batchUpdateSessions.useMutation({
        onSuccess: () => refreshAndClose("Attendance sessions saved and synchronized!"),
        onError: (err) => toast.error(err.message || "Failed to save sessions"),
    })

    const addManualSessionMutation = trpc.attendance.addManualSession.useMutation({
        onSuccess: () => refreshAndClose("Manual / Out-of-Area session recorded with audit remark!"),
        onError: (err) => toast.error(err.message || "Failed to add manual session"),
    })

    const markLeaveOrAbsentMutation = trpc.attendance.markLeaveOrAbsent.useMutation({
        onSuccess: (res) => {
            if (res.outcome === "paid_leave") {
                toast.success("Marked On Leave (Paid Leave deducted from balance).")
            } else if (res.outcome === "split_half_paid_half_lop") {
                toast.warning("0.5 Paid Leave used + 0.5 converted to Without Pay (LOP).")
            } else if (res.outcome === "absent_lop") {
                toast.warning("Leave balance exhausted: Automatically recorded as Absent (Without Pay / LOP).")
            } else {
                toast.success("Employee marked Absent for this date.")
            }
            refreshAndClose()
        },
        onError: (err) => toast.error(err.message || "Failed to update leave/absent status"),
    })

    const verifyDayMutation = trpc.attendance.verifyAttendance.useMutation({
        onSuccess: (res) => refreshAndClose(`Attendance day marked as ${res.status}`),
        onError: (err) => toast.error(err.message || "Failed to update day verification"),
    })

    const manualUpdateMutation = trpc.attendance.manualUpdate.useMutation({
        onSuccess: () => refreshAndClose("Attendance day classification updated!"),
        onError: (err) => toast.error(err.message || "Failed to update day classification"),
    })

    const isBusy =
        batchUpdateMutation.isPending ||
        addManualSessionMutation.isPending ||
        markLeaveOrAbsentMutation.isPending ||
        verifyDayMutation.isPending ||
        manualUpdateMutation.isPending

    const handleStartInlineEdit = (sess: any) => {
        setExpandedSessionId(sess.id)
        setInlineEditForm({
            checkInTime: formatTimeForInput(sess.check_in),
            checkOutTime: formatTimeForInput(sess.check_out),
            remarks: sess.remarks || "",
            status: sess.status || (sess.check_out ? "completed" : "active"),
        })
    }

    const handleDoneInlineEdit = (sessionId: string) => {
        if (!inlineEditForm.checkInTime) {
            toast.error("Check-in time is required")
            return
        }
        const dateStr = record?.date || format(new Date(), "yyyy-MM-dd")
        const inISO = new Date(`${dateStr}T${inlineEditForm.checkInTime}+05:30`).toISOString()
        const outISO = inlineEditForm.checkOutTime
            ? new Date(`${dateStr}T${inlineEditForm.checkOutTime}+05:30`).toISOString()
            : null

        let workingHours: string | null = null
        if (inISO && outISO) {
            const inDate = new Date(inISO)
            const outDate = new Date(outISO)
            if (outDate <= inDate) {
                toast.error("Check-out time must be after check-in time")
                return
            }
            workingHours = ((outDate.getTime() - inDate.getTime()) / (1000 * 3600)).toFixed(2)
        }

        setDraftSessions((prev) =>
            prev.map((s) =>
                s.id !== sessionId
                    ? s
                    : {
                          ...s,
                          check_in: inISO,
                          check_out: outISO,
                          working_hours: workingHours,
                          remarks: inlineEditForm.remarks || null,
                          status: s.status === "rejected" ? "rejected" : outISO ? "completed" : "active",
                          _isModified: true,
                      }
            )
        )
        setExpandedSessionId(null)
        toast.info("Session draft updated. Click 'Save Draft' or 'Verify All'.")
    }

    const handleToggleVerify = (sessionId: string) => {
        const targetSession = draftSessions.find((s) => s.id === sessionId)
        if (!targetSession) return

        if (targetSession.status === "verified") {
            setDraftSessions((prev) =>
                prev.map((s) =>
                    s.id !== sessionId ? s : { ...s, status: s.check_out ? "completed" : "active", _isModified: true }
                )
            )
            return
        }

        if (!targetSession.check_out) {
            const now = new Date()
            const timeFormatted = format(now, "hh:mm:ss a")
            setConfirmAutoOutModal({
                isOpen: true,
                sessionNumbers: `Session #${targetSession.session_number || ""}`,
                currentTimeFormatted: timeFormatted,
                onConfirm: () => {
                    const inDate = new Date(targetSession.check_in)
                    const workingHours = (Math.max(0, now.getTime() - inDate.getTime()) / (1000 * 3600)).toFixed(2)
                    const remarkText = targetSession.remarks
                        ? `${targetSession.remarks} | Auto punch-out at ${timeFormatted} (Admin Verified)`
                        : `Auto punch-out at ${timeFormatted} (Admin Verified)`

                    setDraftSessions((prev) =>
                        prev.map((s) =>
                            s.id !== sessionId
                                ? s
                                : {
                                      ...s,
                                      check_out: now.toISOString(),
                                      working_hours: workingHours,
                                      remarks: remarkText,
                                      status: "verified",
                                      _isModified: true,
                                  }
                        )
                    )
                },
            })
            return
        }

        setDraftSessions((prev) =>
            prev.map((s) => (s.id !== sessionId ? s : { ...s, status: "verified", _isModified: true }))
        )
    }

    const handleToggleReject = (sessionId: string) => {
        setDraftSessions((prev) =>
            prev.map((s) => {
                if (s.id !== sessionId) return s
                const isCurrentlyRejected = s.status === "rejected"
                return {
                    ...s,
                    status: isCurrentlyRejected ? (s.check_out ? "completed" : "active") : "rejected",
                    remarks: isCurrentlyRejected ? s.remarks : s.remarks || "Marked as rejected by admin",
                    _isModified: true,
                }
            })
        )
    }

    const handleVerifyAllAndSave = () => {
        if (!record?.id || draftSessions.length === 0) return

        const openSessions = draftSessions.filter((s) => !s.check_out && s.status !== "rejected")
        if (openSessions.length > 0) {
            const now = new Date()
            const timeFormatted = format(now, "hh:mm:ss a")
            const sessionNumbers = openSessions.map((s) => `#${s.session_number || ""}`).join(", ")
            setConfirmAutoOutModal({
                isOpen: true,
                sessionNumbers: `Session ${sessionNumbers}`,
                currentTimeFormatted: timeFormatted,
                onConfirm: () => {
                    const finalSessions = draftSessions.map((s) => {
                        if (s.status === "rejected") return s
                        if (!s.check_out) {
                            const inDate = new Date(s.check_in)
                            const workingHours = (Math.max(0, now.getTime() - inDate.getTime()) / (1000 * 3600)).toFixed(2)
                            const remarkText = s.remarks
                                ? `${s.remarks} | Auto punch-out at ${timeFormatted} (Admin Verified)`
                                : `Auto punch-out at ${timeFormatted} (Admin Verified)`
                            return { ...s, check_out: now.toISOString(), working_hours: workingHours, remarks: remarkText, status: "verified" }
                        }
                        return { ...s, status: "verified" }
                    })
                    setDraftSessions(finalSessions)
                    batchUpdateMutation.mutate({
                        attendanceId: record.id,
                        sessions: finalSessions.map((s) => ({
                            id: s.id,
                            check_in: s.check_in,
                            check_out: s.check_out,
                            status: s.status as any,
                            remarks: s.remarks,
                        })),
                    })
                },
            })
            return
        }

        const finalSessions = draftSessions.map((s) => (s.status === "rejected" ? s : { ...s, status: "verified" }))
        setDraftSessions(finalSessions)
        batchUpdateMutation.mutate({
            attendanceId: record.id,
            sessions: finalSessions.map((s) => ({
                id: s.id,
                check_in: s.check_in,
                check_out: s.check_out,
                status: s.status as any,
                remarks: s.remarks,
            })),
        })
    }

    const handleSaveDraft = () => {
        if (!record?.id) return
        batchUpdateMutation.mutate({
            attendanceId: record.id,
            sessions: draftSessions.map((s) => ({
                id: s.id,
                check_in: s.check_in,
                check_out: s.check_out,
                status: s.status as any,
                remarks: s.remarks,
            })),
        })
    }

    const handleCreateManualSession = () => {
        if (!record) return
        if (!addSessionForm.checkIn) {
            toast.error("Please select Check-In time")
            return
        }
        addManualSessionMutation.mutate({
            id: record.id,
            profileId: record.profile_id,
            date: record.date,
            checkIn: addSessionForm.checkIn,
            checkOut: addSessionForm.checkOut || null,
            dayType: addSessionForm.dayType,
            verifyImmediately: addSessionForm.verifyImmediately,
            locationLabel: addSessionForm.locationLabel,
            remarks: addSessionForm.remarks || addSessionForm.locationLabel,
        })
    }

    const handleApproveDay = () => {
        if (!record) return
        verifyDayMutation.mutate({
            id: record.id,
            status: "verified",
            remarks: dayRemarks || record.remarks || undefined,
            isHalfDay: dutyType === "half_day",
            isExtraShift: dutyType === "extra_full" || dutyType === "extra_half",
            extraShiftType: dutyType === "extra_full" ? "full" : dutyType === "extra_half" ? "half" : null,
        })
    }

    const handleRejectDay = () => {
        if (!record) return
        verifyDayMutation.mutate({
            id: record.id,
            status: "rejected",
            remarks: dayRemarks.trim() || "Attendance rejected by admin/moderator",
        })
    }

    const handleMarkAbsent = () => {
        if (!record) return
        markLeaveOrAbsentMutation.mutate({
            id: record.id,
            profileId: record.profile_id,
            date: record.date,
            mode: "absent",
            reason: dayRemarks.trim() || undefined,
        })
    }

    const handleUrgentLeaveSubmit = () => {
        if (!record) return
        markLeaveOrAbsentMutation.mutate({
            id: record.id,
            profileId: record.profile_id,
            date: record.date,
            mode: "leave",
            leaveType: urgentLeaveType,
            isHalfDay: urgentLeaveHalfDay,
            reason: urgentLeaveReason.trim() || undefined,
        })
    }

    const handleApplyDayClassification = () => {
        if (!record) return
        const isHalfDay = dayEditType === "Half Day"
        const isExtraDay = dayEditType === "Extra Day"
        const isExtraShift = dayEditType === "Extra Shift (Full)" || dayEditType === "Extra Shift (Half)"
        const extraShiftType: "full" | "half" | null =
            dayEditType === "Extra Shift (Full)" ? "full" : dayEditType === "Extra Shift (Half)" ? "half" : null

        if (dayEditType === "Absent") {
            handleMarkAbsent()
            return
        }
        if (dayEditType === "On Leave") {
            setUrgentLeaveReason(dayRemarks)
            markLeaveOrAbsentMutation.mutate({
                id: record.id,
                profileId: record.profile_id,
                date: record.date,
                mode: "leave",
                leaveType: urgentLeaveType,
                isHalfDay: urgentLeaveHalfDay,
                reason: dayRemarks.trim() || undefined,
            })
            return
        }

        manualUpdateMutation.mutate({
            id: record.id,
            status: dayEditStatus,
            dayType: dayEditType,
            isHalfDay,
            isExtraDay,
            isExtraShift,
            extraShiftType,
            remarks: dayRemarks.trim() || undefined,
        })
    }

    if (!record) return null

    const employee = record.profile
    const isCurrentlyCheckedIn = record.current_session_status === "checked_in"
    const hasRejected = draftSessions.some((s) => s.status === "rejected")
    const unverifiedCount = draftSessions.filter((s) => s.status !== "verified" && s.status !== "rejected").length
    const allValidSessionsAlreadyVerified =
        draftSessions.length > 0 && draftSessions.every((s) => s.status === "verified" || s.status === "rejected")
    const hasOpenSession = draftSessions.some((s) => !s.check_out && s.status !== "rejected")
    const requestedLeaveUnits = urgentLeaveHalfDay ? 0.5 : 1.0
    const remainingPaid = leaveBalance?.remainingPaid ?? 0

    return (
        <>
            <Sheet
                open={isOpen}
                onOpenChange={(open) => {
                    if (!open && hasUnsavedChanges && !isBusy) {
                        if (confirm("You have unsaved changes in this session. Discard them?")) {
                            onOpenChange(false)
                        }
                        return
                    }
                    onOpenChange(open)
                }}
            >
                <SheetContent
                    side="right"
                    closeClassName="top-4 right-5"
                    className="w-full sm:max-w-[590px] md:max-w-[650px] p-0 flex flex-col h-full bg-white dark:bg-slate-950 border-l border-slate-200/90 dark:border-slate-800/90 shadow-2xl z-50 overflow-hidden"
                >
                    {/* Header Area */}
                    <div className="shrink-0 px-6 pt-5 pb-3.5 border-b border-slate-100 dark:border-slate-800/80 bg-white dark:bg-slate-950">
                        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800/60 pr-10">
                            <div className="flex items-center gap-3">
                                <div className="p-2.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 ring-1 ring-indigo-500/10">
                                    <SlidersHorizontal className="w-5 h-5" />
                                </div>
                                <div>
                                    <SheetTitle className="text-base font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                                        Manage Attendance & Verification
                                    </SheetTitle>
                                    <SheetDescription className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5 mt-0.5">
                                        <Calendar className="w-3.5 h-3.5 text-muted-foreground/70" />
                                        {formatSafeDate(record.date)}
                                    </SheetDescription>
                                </div>
                            </div>
                        </div>

                        {employee && (
                            <div className="flex items-center justify-between pt-3">
                                <div className="flex items-center gap-3">
                                    <UserAvatarProfile
                                        user={employee}
                                        className="h-10 w-10 border border-background shadow-xs shrink-0 rounded-full"
                                    />
                                    <div className="flex flex-col min-w-0">
                                        <span className="font-semibold text-sm text-foreground leading-tight">{employee.full_name}</span>
                                        <div className="flex items-center gap-1.5 mt-0.5">
                                            {employee.designation?.name && (
                                                <Badge
                                                    variant="secondary"
                                                    className="text-[9px] h-4 px-1.5 font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border-none"
                                                >
                                                    {employee.designation.name}
                                                </Badge>
                                            )}
                                            <span className="text-[11px] text-muted-foreground font-medium capitalize">{employee.role || "Employee"}</span>
                                        </div>
                                        <span className="text-[11px] text-muted-foreground font-medium select-all">{employee.email}</span>
                                    </div>
                                </div>

                                <div className="flex flex-col items-end gap-1 shrink-0">
                                    {isCurrentlyCheckedIn ? (
                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-400">
                                            <span className="h-2 w-2 rounded-full bg-emerald-500 inline-block animate-pulse" />
                                            In Office
                                        </span>
                                    ) : (
                                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/80">
                                            {getRecordDayType(record)}
                                        </span>
                                    )}
                                    <span className="text-[11px] font-semibold text-muted-foreground">
                                        {isBalanceLoading ? (
                                            "Checking leave balance..."
                                        ) : leaveBalance ? (
                                            <span className={remainingPaid > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}>
                                                Leave Left: {leaveBalance.remainingPaid} / {leaveBalance.allottedTotal}
                                            </span>
                                        ) : null}
                                    </span>
                                </div>
                            </div>
                        )}

                        {/* 4 KPI Strip */}
                        <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
                            <div className="p-2 rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900/60 flex items-center gap-2">
                                <Clock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <div className="min-w-0">
                                    <span className="text-[9px] uppercase font-semibold text-muted-foreground block">WORKED</span>
                                    <span className="text-xs font-bold tabular-nums">{liveCreditedHours}h</span>
                                </div>
                            </div>
                            <div className="p-2 rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900/60 flex items-center gap-2">
                                <CheckCheck className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                                <div className="min-w-0">
                                    <span className="text-[9px] uppercase font-semibold text-muted-foreground block">DONE</span>
                                    <span className="text-xs font-bold text-purple-700 dark:text-purple-400">{completedSessionsCount} Done</span>
                                </div>
                            </div>
                            <div className="p-2 rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900/60 flex items-center gap-2">
                                <LogIn className={cn("w-3.5 h-3.5 shrink-0", openSessionsCount > 0 ? "text-sky-600" : "text-slate-400")} />
                                <div className="min-w-0">
                                    <span className="text-[9px] uppercase font-semibold text-muted-foreground block">OPEN</span>
                                    <span className="text-xs font-bold">{openSessionsCount > 0 ? `${openSessionsCount} Active` : "0 Open"}</span>
                                </div>
                            </div>
                            <div className="p-2 rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900/60 flex items-center gap-2">
                                <FileText className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                <div className="min-w-0">
                                    <span className="text-[9px] uppercase font-semibold text-muted-foreground block">STATUS</span>
                                    <span className="text-xs font-bold capitalize truncate block">
                                        {hasUnsavedChanges ? "Pending Save" : record.status || "Pending"}
                                    </span>
                                </div>
                            </div>
                        </div>

                        {/* Unified Drawer Tab Switcher */}
                        <div className="mt-3 grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                            <button
                                type="button"
                                onClick={() => setActiveTab("sessions")}
                                className={cn(
                                    "py-1.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer",
                                    activeTab === "sessions"
                                        ? "bg-white dark:bg-slate-950 text-foreground shadow-xs"
                                        : "text-muted-foreground hover:text-foreground"
                                )}
                            >
                                <CalendarDays className="w-3.5 h-3.5" />
                                Sessions & Add Field Work ({draftSessions.length})
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveTab("day")}
                                className={cn(
                                    "py-1.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer",
                                    activeTab === "day"
                                        ? "bg-white dark:bg-slate-950 text-foreground shadow-xs"
                                        : "text-muted-foreground hover:text-foreground"
                                )}
                            >
                                <Plane className="w-3.5 h-3.5" />
                                Day Status, Urgent Leave & Absent
                            </button>
                        </div>

                        {hasRejected && activeTab === "sessions" && (
                            <div className="mt-2 p-2 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-800 dark:text-rose-300 text-[11px] flex items-center gap-2 font-medium">
                                <Info className="w-3.5 h-3.5 shrink-0 text-rose-600" />
                                <span>Rejected sessions are excluded (<strong>0.00 hrs</strong>) from credited hours.</span>
                            </div>
                        )}
                    </div>

                    {/* Scrollable Body */}
                    <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-4 custom-scrollbar">
                        {activeTab === "sessions" ? (
                            <>
                                {/* Top Action Strip inside Sessions tab */}
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                                        Recorded Sessions ({draftSessions.length})
                                    </span>
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant={showAddSessionForm ? "secondary" : "outline"}
                                        onClick={() => setShowAddSessionForm((prev) => !prev)}
                                        className="h-8 rounded-xl text-xs font-bold gap-1.5 border-indigo-500/30 text-indigo-700 dark:text-indigo-300"
                                    >
                                        <PlusCircle className="w-3.5 h-3.5" />
                                        {showAddSessionForm ? "Hide Add Form" : "Add Out-of-Area / Manual Session"}
                                    </Button>
                                </div>

                                {/* Out-of-Area / Manual Attendance Add Form */}
                                {showAddSessionForm && (
                                    <div className="p-4 rounded-2xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-3">
                                        <div className="flex items-center justify-between">
                                            <span className="text-xs font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                                                <MapPin className="w-3.5 h-3.5 text-indigo-600" />
                                                Add Manual / Out-of-Area Attendance
                                            </span>
                                            <Badge variant="outline" className="text-[10px] border-indigo-400/40 text-indigo-700 dark:text-indigo-300">
                                                System Audit Remark Auto-Added
                                            </Badge>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                            <div className="space-y-1">
                                                <Label className="text-[11px] font-bold uppercase text-muted-foreground">Check In</Label>
                                                <Input
                                                    type="time"
                                                    value={addSessionForm.checkIn}
                                                    onChange={(e) => setAddSessionForm((p) => ({ ...p, checkIn: e.target.value }))}
                                                    className="h-8 text-xs font-semibold bg-white dark:bg-slate-950"
                                                />
                                            </div>
                                            <div className="space-y-1">
                                                <Label className="text-[11px] font-bold uppercase text-muted-foreground">Check Out (Opt.)</Label>
                                                <Input
                                                    type="time"
                                                    value={addSessionForm.checkOut}
                                                    onChange={(e) => setAddSessionForm((p) => ({ ...p, checkOut: e.target.value }))}
                                                    className="h-8 text-xs font-semibold bg-white dark:bg-slate-950"
                                                />
                                            </div>
                                            <div className="space-y-1">
                                                <Label className="text-[11px] font-bold uppercase text-muted-foreground">Classification</Label>
                                                <Select
                                                    value={addSessionForm.dayType}
                                                    onValueChange={(val: any) => setAddSessionForm((p) => ({ ...p, dayType: val }))}
                                                >
                                                    <SelectTrigger className="h-8 text-xs bg-white dark:bg-slate-950">
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem value="Present">Present (Full)</SelectItem>
                                                        <SelectItem value="Half Day">Half Day</SelectItem>
                                                        <SelectItem value="Extra Day">Extra Day</SelectItem>
                                                        <SelectItem value="Extra Shift (Full)">Extra Shift (Full 1.0x)</SelectItem>
                                                        <SelectItem value="Extra Shift (Half)">Extra Shift (Half 0.5x)</SelectItem>
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                        </div>

                                        <div className="space-y-1.5">
                                            <Label className="text-[11px] font-bold uppercase text-muted-foreground">Field / Reason Presets</Label>
                                            <div className="flex flex-wrap gap-1">
                                                {OUT_OF_AREA_PRESETS.map((preset) => (
                                                    <button
                                                        key={preset}
                                                        type="button"
                                                        onClick={() =>
                                                            setAddSessionForm((p) => ({ ...p, locationLabel: preset, remarks: preset }))
                                                        }
                                                        className={cn(
                                                            "text-[10px] px-2 py-0.5 rounded-md border cursor-pointer transition-all",
                                                            addSessionForm.locationLabel === preset
                                                                ? "bg-indigo-600 text-white border-indigo-600 font-bold"
                                                                : "bg-white dark:bg-slate-900 text-muted-foreground border-slate-200 dark:border-slate-700"
                                                        )}
                                                    >
                                                        {preset}
                                                    </button>
                                                ))}
                                            </div>
                                            <Input
                                                placeholder="Optional extra note (e.g. Client site visit at Noida)..."
                                                value={addSessionForm.remarks}
                                                onChange={(e) => setAddSessionForm((p) => ({ ...p, remarks: e.target.value }))}
                                                className="h-8 text-xs bg-white dark:bg-slate-950"
                                            />
                                        </div>

                                        <div className="flex items-center justify-between pt-1">
                                            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={addSessionForm.verifyImmediately}
                                                    onChange={(e) => setAddSessionForm((p) => ({ ...p, verifyImmediately: e.target.checked }))}
                                                    className="rounded border-slate-300"
                                                />
                                                Approve & Verify Immediately
                                            </label>
                                            <Button
                                                type="button"
                                                size="sm"
                                                disabled={isBusy}
                                                onClick={handleCreateManualSession}
                                                className="h-8 px-3.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white gap-1.5"
                                            >
                                                {addManualSessionMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                                                Save Field Work Entry
                                            </Button>
                                        </div>
                                    </div>
                                )}

                                {/* Existing Sessions Cards */}
                                {draftSessions.length > 0 ? (
                                    draftSessions.map((sess, idx) => {
                                        const isEditing = expandedSessionId === sess.id
                                        const isRejected = sess.status === "rejected"
                                        const isVerified = sess.status === "verified"
                                        const isActive = sess.status === "active" || (!sess.check_out && isCurrentlyCheckedIn && idx === draftSessions.length - 1)
                                        const sIn = formatSafeTime(sess.check_in)
                                        const sOut = sess.check_out ? formatSafeTime(sess.check_out) : isActive ? "In Office" : "--:--"
                                        const sDuration = sess.working_hours ? `${Number(sess.working_hours).toFixed(2)}h` : isActive ? "In Progress" : "--"

                                        return (
                                            <div
                                                key={sess.id || idx}
                                                className={cn(
                                                    "rounded-2xl border transition-all duration-200 overflow-hidden shadow-xs p-3.5",
                                                    isRejected
                                                        ? "bg-rose-500/[0.03] border-rose-300/80 dark:border-rose-900/60"
                                                        : isVerified
                                                            ? "bg-emerald-500/[0.03] border-emerald-300/80 dark:border-emerald-900/60"
                                                            : isActive
                                                                ? "bg-sky-500/[0.03] border-sky-300/80 dark:border-sky-900/60"
                                                                : "bg-slate-50/70 dark:bg-slate-900/40 border-slate-200/80 dark:border-slate-800/80",
                                                    isEditing && "ring-2 ring-primary/40 border-primary shadow-sm"
                                                )}
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <div className="flex items-center gap-3 min-w-0">
                                                        <span className={cn(
                                                            "font-bold text-xs px-2 py-0.5 rounded-lg shrink-0",
                                                            isActive
                                                                ? "bg-sky-100 text-sky-900 dark:bg-sky-950/80 dark:text-sky-300"
                                                                : isRejected
                                                                    ? "bg-rose-100 text-rose-900 dark:bg-rose-950/80 dark:text-rose-300"
                                                                    : "bg-emerald-100/70 text-emerald-900 dark:bg-emerald-950/80 dark:text-emerald-300"
                                                        )}>
                                                            #{sess.session_number || idx + 1}
                                                        </span>
                                                        <div className="flex items-center gap-1.5 text-xs font-semibold">
                                                            <span className="text-emerald-700 dark:text-emerald-400">{sIn}</span>
                                                            <span className="text-muted-foreground/60 text-[11px]">→</span>
                                                            <span className={isActive ? "text-sky-600 dark:text-sky-400" : "text-amber-700 dark:text-amber-400"}>{sOut}</span>
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center gap-2 shrink-0">
                                                        <span className={cn("text-xs font-semibold tabular-nums", isRejected && "line-through text-muted-foreground")}>
                                                            {sDuration}
                                                        </span>
                                                        {!isEditing ? (
                                                            <TooltipProvider>
                                                                <div className="flex items-center gap-1">
                                                                    <Tooltip>
                                                                        <TooltipTrigger asChild>
                                                                            <ActionButton
                                                                                action={isVerified ? "deactivate" : "activate"}
                                                                                icon={isVerified ? UserX : UserCheck}
                                                                                variant="icon-only"
                                                                                size="sm"
                                                                                className="h-7 w-7"
                                                                                onClick={() => handleToggleVerify(sess.id)}
                                                                            />
                                                                        </TooltipTrigger>
                                                                        <TooltipContent>{isVerified ? "Mark Unverified" : "Approve & Verify"}</TooltipContent>
                                                                    </Tooltip>
                                                                    <Tooltip>
                                                                        <TooltipTrigger asChild>
                                                                            <ActionButton
                                                                                action="reject"
                                                                                variant="icon-only"
                                                                                size="sm"
                                                                                className="h-7 w-7"
                                                                                onClick={() => handleToggleReject(sess.id)}
                                                                            />
                                                                        </TooltipTrigger>
                                                                        <TooltipContent>{isRejected ? "Restore Session" : "Reject Session"}</TooltipContent>
                                                                    </Tooltip>
                                                                    <Tooltip>
                                                                        <TooltipTrigger asChild>
                                                                            <EditButton
                                                                                variant="icon-only"
                                                                                size="sm"
                                                                                className="h-7 w-7"
                                                                                onClick={() => handleStartInlineEdit(sess)}
                                                                            />
                                                                        </TooltipTrigger>
                                                                        <TooltipContent>Edit Time & Reason</TooltipContent>
                                                                    </Tooltip>
                                                                </div>
                                                            </TooltipProvider>
                                                        ) : (
                                                            <span className="text-[10px] font-bold text-primary uppercase">Editing...</span>
                                                        )}
                                                    </div>
                                                </div>

                                                {sess.remarks && !isEditing && (
                                                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground italic leading-tight mt-1.5 ml-9">
                                                        <MessageSquare className="w-3.5 h-3.5 text-muted-foreground/60 shrink-0" />
                                                        <span className="break-words">{sess.remarks}</span>
                                                    </div>
                                                )}

                                                <AnimatePresence>
                                                    {isEditing && (
                                                        <motion.div
                                                            initial={{ opacity: 0, height: 0 }}
                                                            animate={{ opacity: 1, height: "auto" }}
                                                            exit={{ opacity: 0, height: 0 }}
                                                            className="border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-3 space-y-2.5 mt-2.5 rounded-xl"
                                                        >
                                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                                                                <div className="space-y-1">
                                                                    <Label className="text-[11px] font-bold uppercase text-muted-foreground">Check-In</Label>
                                                                    <Input
                                                                        type="time"
                                                                        step="1"
                                                                        value={inlineEditForm.checkInTime}
                                                                        onChange={(e) => setInlineEditForm((p) => ({ ...p, checkInTime: e.target.value }))}
                                                                        className="h-8 text-xs font-bold"
                                                                    />
                                                                </div>
                                                                <div className="space-y-1">
                                                                    <Label className="text-[11px] font-bold uppercase text-muted-foreground">Check-Out</Label>
                                                                    <Input
                                                                        type="time"
                                                                        step="1"
                                                                        value={inlineEditForm.checkOutTime}
                                                                        onChange={(e) => setInlineEditForm((p) => ({ ...p, checkOutTime: e.target.value }))}
                                                                        className="h-8 text-xs font-bold"
                                                                    />
                                                                </div>
                                                                <div className="space-y-1">
                                                                    <Label className="text-[11px] font-bold uppercase text-muted-foreground">Duration</Label>
                                                                    <div className={cn(
                                                                        "h-8 px-2 rounded-lg border flex items-center justify-center text-xs font-semibold",
                                                                        liveSessionDuration === "INVALID_TIME" ? "bg-rose-500/10 border-rose-500/30 text-rose-600" : "bg-primary/5 border-primary/20 text-primary"
                                                                    )}>
                                                                        {liveSessionDuration === "INVALID_TIME" ? "Out < In" : liveSessionDuration || "--"}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                            <div className="flex flex-wrap gap-1">
                                                                {SESSION_EDIT_PRESETS.map((preset) => (
                                                                    <button
                                                                        key={preset}
                                                                        type="button"
                                                                        onClick={() => setInlineEditForm((p) => ({ ...p, remarks: preset }))}
                                                                        className="text-[10px] px-2 py-0.5 rounded-md border bg-slate-100 dark:bg-slate-800 text-muted-foreground cursor-pointer"
                                                                    >
                                                                        {preset}
                                                                    </button>
                                                                ))}
                                                            </div>
                                                            <Input
                                                                placeholder="Reason / audit remark..."
                                                                value={inlineEditForm.remarks}
                                                                onChange={(e) => setInlineEditForm((p) => ({ ...p, remarks: e.target.value }))}
                                                                className="h-8 text-xs"
                                                            />
                                                            <div className="flex justify-end gap-1.5">
                                                                <Button size="sm" variant="outline" className="h-7 px-3 text-xs" onClick={() => setExpandedSessionId(null)}>
                                                                    Cancel
                                                                </Button>
                                                                <Button
                                                                    size="sm"
                                                                    className="h-7 px-3 text-xs font-bold"
                                                                    disabled={liveSessionDuration === "INVALID_TIME"}
                                                                    onClick={() => handleDoneInlineEdit(sess.id)}
                                                                >
                                                                    Done
                                                                </Button>
                                                            </div>
                                                        </motion.div>
                                                    )}
                                                </AnimatePresence>
                                            </div>
                                        )
                                    })
                                ) : (
                                    <div className="py-6 text-center text-muted-foreground border border-dashed rounded-2xl">
                                        <AlertCircle className="w-7 h-7 mx-auto mb-1.5 text-muted-foreground/40" />
                                        <p className="text-xs font-medium">No punch sessions recorded for this date.</p>
                                        <p className="text-[11px] text-muted-foreground/80 mt-0.5">
                                            Use the form above to add Out-of-Area attendance, or switch to &ldquo;Day Status, Urgent Leave &amp; Absent&rdquo;.
                                        </p>
                                    </div>
                                )}
                            </>
                        ) : (
                            /* TAB 2: UNIFIED DAY STATUS, URGENT LEAVE & MARK ABSENT */
                            <div className="space-y-4">
                                {/* Quick Day Decision Strip (replaces standalone Verify / Reject / Absent popups) */}
                                <div className="p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-900/30 space-y-3">
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                        <span className="text-xs font-bold text-foreground">Quick Day Decision</span>
                                        <div className="w-48">
                                            <Select value={dutyType} onValueChange={(v: any) => setDutyType(v)}>
                                                <SelectTrigger className="h-8 text-xs bg-white dark:bg-slate-950">
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="regular">Regular Duty</SelectItem>
                                                    <SelectItem value="half_day">Half Day Duty</SelectItem>
                                                    <SelectItem value="extra_full">Extra Shift (Full 1.0x)</SelectItem>
                                                    <SelectItem value="extra_half">Extra Shift (Half 0.5x)</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </div>
                                    </div>
                                    <Input
                                        placeholder="Optional reason / remark for approval, rejection, or absent..."
                                        value={dayRemarks}
                                        onChange={(e) => setDayRemarks(e.target.value)}
                                        className="h-8 text-xs bg-white dark:bg-slate-950"
                                    />
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                        <Button
                                            type="button"
                                            size="sm"
                                            disabled={isBusy}
                                            onClick={handleApproveDay}
                                            className="h-9 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
                                        >
                                            <CheckCircle2 className="w-3.5 h-3.5" />
                                            Approve & Verify Day
                                        </Button>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="destructive"
                                            disabled={isBusy}
                                            onClick={handleRejectDay}
                                            className="h-9 rounded-xl text-xs font-bold gap-1.5"
                                        >
                                            <XCircle className="w-3.5 h-3.5" />
                                            Reject Day
                                        </Button>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            disabled={isBusy}
                                            onClick={handleMarkAbsent}
                                            className="h-9 rounded-xl text-xs font-bold border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/30 dark:border-rose-800 dark:text-rose-300 gap-1.5"
                                        >
                                            <UserX className="w-3.5 h-3.5" />
                                            Mark Absent (LOP)
                                        </Button>
                                    </div>
                                </div>

                                {/* Urgent Leave Placement (No prior employee application required) */}
                                <div className="p-4 rounded-2xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 space-y-3">
                                    <div className="flex items-center justify-between flex-wrap gap-2">
                                        <span className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                                            <Plane className="w-3.5 h-3.5 text-amber-600" />
                                            Urgent &ldquo;Mark On Leave&rdquo; (Balance-Aware)
                                        </span>
                                        {leaveBalance && (
                                            <Badge variant="outline" className="text-[10px] border-amber-400/50 text-amber-800 dark:text-amber-300">
                                                Cycle: {leaveBalance.periodLabel}
                                            </Badge>
                                        )}
                                    </div>

                                    {leaveBalance && (
                                        <div className="grid grid-cols-3 gap-2 text-center bg-white/80 dark:bg-slate-950/70 p-2.5 rounded-xl border border-amber-200/60 dark:border-amber-900/40">
                                            <div>
                                                <span className="text-[9px] uppercase font-bold text-muted-foreground block">Allotted</span>
                                                <span className="text-xs font-black">{leaveBalance.allottedTotal}</span>
                                            </div>
                                            <div>
                                                <span className="text-[9px] uppercase font-bold text-muted-foreground block">Used Paid</span>
                                                <span className="text-xs font-black text-amber-600">{leaveBalance.usedPaid}</span>
                                            </div>
                                            <div>
                                                <span className="text-[9px] uppercase font-bold text-muted-foreground block">Remaining</span>
                                                <span className={cn("text-xs font-black", remainingPaid > 0 ? "text-emerald-600" : "text-rose-600")}>
                                                    {leaveBalance.remainingPaid}
                                                </span>
                                            </div>
                                        </div>
                                    )}

                                    <div className="grid grid-cols-2 gap-2.5">
                                        <div className="space-y-1">
                                            <Label className="text-[11px] font-bold uppercase text-muted-foreground">Leave Type</Label>
                                            <Select value={urgentLeaveType} onValueChange={setUrgentLeaveType}>
                                                <SelectTrigger className="h-8 text-xs bg-white dark:bg-slate-950">
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {Object.keys(leaveBalance?.types || { Casual: 6, Sick: 6, Earned: 6 }).map((t) => (
                                                        <SelectItem key={t} value={t}>
                                                            {t} ({leaveBalance?.usedByType?.[t] || 0}/{leaveBalance?.types?.[t] ?? 0} used)
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                        <div className="space-y-1">
                                            <Label className="text-[11px] font-bold uppercase text-muted-foreground">Duration</Label>
                                            <Select
                                                value={urgentLeaveHalfDay ? "half" : "full"}
                                                onValueChange={(v) => setUrgentLeaveHalfDay(v === "half")}
                                            >
                                                <SelectTrigger className="h-8 text-xs bg-white dark:bg-slate-950">
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="full">Full Day (1.0)</SelectItem>
                                                    <SelectItem value="half">Half Day (0.5)</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </div>
                                    </div>

                                    {/* Live Balance & Beyond-Balance LOP Preview */}
                                    {leaveBalance && (
                                        <div
                                            className={cn(
                                                "p-2.5 rounded-xl border text-[11px] font-semibold flex items-start gap-2",
                                                remainingPaid >= requestedLeaveUnits
                                                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300"
                                                    : remainingPaid === 0.5 && requestedLeaveUnits === 1.0
                                                        ? "bg-amber-500/15 border-amber-500/40 text-amber-900 dark:text-amber-200"
                                                        : "bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-300"
                                            )}
                                        >
                                            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                                            <span>
                                                {remainingPaid >= requestedLeaveUnits
                                                    ? `Covered by Paid Balance: ${requestedLeaveUnits} Paid Leave will be debited (${(remainingPaid - requestedLeaveUnits).toFixed(1)} left).`
                                                    : remainingPaid === 0.5 && requestedLeaveUnits === 1.0
                                                        ? "Partial Balance (0.5 left): Uses 0.5 Paid Half-Day Leave + automatically converts remaining 0.5 into Absent Without Pay (LOP)."
                                                        : `Leave Balance Exhausted (${remainingPaid} remaining): Beyond-balance day automatically converts to Absent (Without Pay / LOP).`}
                                            </span>
                                        </div>
                                    )}

                                    <div className="flex items-center gap-2">
                                        <Input
                                            placeholder="Urgent leave reason (e.g. Medical emergency, family work)..."
                                            value={urgentLeaveReason}
                                            onChange={(e) => setUrgentLeaveReason(e.target.value)}
                                            className="h-8 text-xs bg-white dark:bg-slate-950 flex-1"
                                        />
                                        <Button
                                            type="button"
                                            size="sm"
                                            disabled={isBusy}
                                            onClick={handleUrgentLeaveSubmit}
                                            className="h-8 px-3.5 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white shrink-0"
                                        >
                                            {markLeaveOrAbsentMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Mark On Leave"}
                                        </Button>
                                    </div>
                                </div>

                                {/* Day Classification Override (replaces Edit Attendance Record dialog) */}
                                <div className="p-4 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-950 space-y-3">
                                    <span className="text-xs font-bold text-foreground block">Day Classification & Status Override</span>
                                    <div className="grid grid-cols-2 gap-2.5">
                                        <div className="space-y-1">
                                            <Label className="text-[11px] font-bold uppercase text-muted-foreground">Verification Status</Label>
                                            <Select value={dayEditStatus} onValueChange={(v: any) => setDayEditStatus(v)}>
                                                <SelectTrigger className="h-8 text-xs">
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="pending">Pending</SelectItem>
                                                    <SelectItem value="verified">Verified</SelectItem>
                                                    <SelectItem value="rejected">Rejected</SelectItem>
                                                    <SelectItem value="absent">Absent</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </div>
                                        <div className="space-y-1">
                                            <Label className="text-[11px] font-bold uppercase text-muted-foreground">Day Type</Label>
                                            <Select value={dayEditType} onValueChange={setDayEditType}>
                                                <SelectTrigger className="h-8 text-xs">
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="Present">Present</SelectItem>
                                                    <SelectItem value="Half Day">Half Day</SelectItem>
                                                    <SelectItem value="Extra Day">Extra Day</SelectItem>
                                                    <SelectItem value="Extra Shift (Full)">Extra Shift (Full - 1.0x)</SelectItem>
                                                    <SelectItem value="Extra Shift (Half)">Extra Shift (Half - 0.5x)</SelectItem>
                                                    <SelectItem value="On Leave">On Leave</SelectItem>
                                                    <SelectItem value="Weekly Off">Weekly Off</SelectItem>
                                                    <SelectItem value="Holiday">Holiday</SelectItem>
                                                    <SelectItem value="Absent">Absent</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </div>
                                    </div>
                                    <div className="flex justify-end">
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="secondary"
                                            disabled={isBusy}
                                            onClick={handleApplyDayClassification}
                                            className="h-8 px-4 rounded-xl text-xs font-bold gap-1.5"
                                        >
                                            <Save className="w-3.5 h-3.5" />
                                            Apply Classification Update
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Footer Action Bar */}
                    <div className="shrink-0 px-6 py-3.5 border-t border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-950 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                            <span className={cn("w-2 h-2 rounded-full inline-block", hasUnsavedChanges || unverifiedCount > 0 ? "bg-amber-500 animate-pulse" : "bg-emerald-500")} />
                            {hasUnsavedChanges ? (
                                <span className="text-amber-600 font-semibold">Pending Save</span>
                            ) : unverifiedCount > 0 ? (
                                <span>{unverifiedCount} session(s) pending</span>
                            ) : (
                                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">Up to date</span>
                            )}
                        </div>

                        <div className="flex items-center gap-2">
                            <Button
                                size="sm"
                                variant="secondary"
                                className="h-9 px-4 rounded-xl text-xs font-bold"
                                onClick={() => onOpenChange(false)}
                                disabled={isBusy}
                            >
                                Close
                            </Button>

                            {activeTab === "sessions" && hasUnsavedChanges && unverifiedCount > 0 && (
                                <Button size="sm" variant="outline" className="h-9 px-3.5 rounded-xl text-xs font-semibold" onClick={handleSaveDraft} disabled={isBusy}>
                                    <Save className="w-3.5 h-3.5 mr-1" />
                                    Save Draft
                                </Button>
                            )}

                            {activeTab === "sessions" && draftSessions.length > 0 && (
                                <Button
                                    size="sm"
                                    className={cn(
                                        "h-9 px-5 rounded-xl font-bold text-xs shadow-md flex items-center gap-1.5",
                                        allValidSessionsAlreadyVerified && !hasUnsavedChanges && !hasOpenSession
                                            ? "bg-slate-100 dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 shadow-none"
                                            : "bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white"
                                    )}
                                    onClick={handleVerifyAllAndSave}
                                    disabled={isBusy || (allValidSessionsAlreadyVerified && !hasUnsavedChanges && !hasOpenSession)}
                                >
                                    {batchUpdateMutation.isPending ? (
                                        <>
                                            <Loader2 className="w-4 h-4 animate-spin" />
                                            Verifying...
                                        </>
                                    ) : allValidSessionsAlreadyVerified && !hasUnsavedChanges && !hasOpenSession ? (
                                        <>
                                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                            All Verified
                                        </>
                                    ) : (
                                        <>
                                            <CheckCheck className="w-4 h-4" />
                                            Verify All {unverifiedCount > 0 ? `(${unverifiedCount})` : ""}
                                        </>
                                    )}
                                </Button>
                            )}
                        </div>
                    </div>
                </SheetContent>
            </Sheet>

            {/* Safety Confirmation Modal for Auto Punch-Out of Active Open Session */}
            <Dialog
                open={confirmAutoOutModal.isOpen}
                onOpenChange={(open) => !open && setConfirmAutoOutModal((prev) => ({ ...prev, isOpen: false }))}
            >
                <DialogContent className="max-w-[440px] w-[95vw] p-0 overflow-hidden rounded-2xl shadow-2xl bg-white dark:bg-slate-950">
                    <DialogHeader className="px-6 pt-5 pb-3 border-b bg-slate-50/50 dark:bg-slate-900/30">
                        <div className="flex items-center gap-3">
                            <div className="p-2.5 rounded-2xl bg-amber-500/10 text-amber-600">
                                <LogOut className="w-5 h-5" />
                            </div>
                            <div>
                                <DialogTitle className="text-base font-bold">Auto Punch-Out Confirmation</DialogTitle>
                                <DialogDescription className="text-xs">Session has no recorded checkout time</DialogDescription>
                            </div>
                        </div>
                    </DialogHeader>
                    <div className="px-6 py-4 space-y-3 text-xs">
                        <p>
                            <strong>{confirmAutoOutModal.sessionNumbers}</strong> is currently active (<span className="text-sky-600 font-semibold">In Office</span>). Close it at{" "}
                            <strong className="font-mono">{confirmAutoOutModal.currentTimeFormatted}</strong> and mark verified?
                        </p>
                    </div>
                    <DialogFooter className="px-6 py-3 bg-slate-50/80 dark:bg-slate-900/50 border-t flex justify-end gap-2">
                        <Button size="sm" variant="secondary" onClick={() => setConfirmAutoOutModal((p) => ({ ...p, isOpen: false }))}>
                            Cancel
                        </Button>
                        <Button
                            size="sm"
                            className="bg-emerald-600 hover:bg-emerald-700 text-white"
                            onClick={() => {
                                const cb = confirmAutoOutModal.onConfirm
                                setConfirmAutoOutModal((p) => ({ ...p, isOpen: false }))
                                cb()
                            }}
                        >
                            Confirm & Auto Punch-Out
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    )
}
