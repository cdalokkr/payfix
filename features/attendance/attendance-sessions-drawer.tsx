"use client"

import React, { useState, useEffect, useMemo, useRef } from "react"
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
    AlertTriangle,
    Info,
    Loader2,
    PlusCircle,
    X,
    Plane,
    MapPin,
    ShieldAlert,
    SlidersHorizontal,
} from "lucide-react"
import { format, isValid } from "date-fns"
import { motion, AnimatePresence } from "framer-motion"
import { cn } from "@/lib/utils"
import { ActionButton, EditButton } from "@/components/ui/action-button"
import { CompactMetricCard } from "@/components/dashboard/compact-metric-card"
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
    officeSettings?: any
    onSessionUpdated?: () => void
}

const DEFAULT_SCHEDULE_DRAFT_ID = "__default_schedule_session__"

const DAY_OPTIONS = [
    "Present",
    "Half Day",
    "Extra Day",
    "On Leave",
    "Absent",
    "Weekly Off",
    "Holiday",
] as const

const WORKING_DAY_OPTIONS: readonly DaySelection[] = [
    "Present",
    "Half Day",
    "Extra Day",
]

type ExtraShiftSelection = "none" | "full" | "half"

function resolveInitialExtraShift(record: any): ExtraShiftSelection {
    if (record?.is_extra_shift || record?.extra_shift_type) {
        return record.extra_shift_type === "half" ? "half" : "full"
    }
    return "none"
}

function normalizeTimeToHMS(raw?: string | null, fallback = "10:00:00"): string {
    if (!raw || typeof raw !== "string") return fallback
    const parts = raw.trim().split(":")
    if (parts.length < 2) return fallback
    const h = parts[0].padStart(2, "0")
    const m = (parts[1] || "00").padStart(2, "0")
    const s = (parts[2] || "00").slice(0, 2).padStart(2, "0")
    if (Number.isNaN(Number(h)) || Number.isNaN(Number(m)) || Number.isNaN(Number(s))) {
        return fallback
    }
    return `${h}:${m}:${s}`
}

export function buildDefaultOfficeScheduleSession({
    record,
    officeSettings,
    sessionNumber,
    status,
}: {
    record: any
    officeSettings?: any
    sessionNumber: number
    status: "verified" | "pending"
}) {
    const dateStr = record?.date || format(new Date(), "yyyy-MM-dd")
    const noonDate = new Date(`${dateStr}T12:00:00+05:30`)
    const weekday = isValid(noonDate) ? noonDate.getDay() : new Date().getDay()

    const dailyOverride = officeSettings?.daily_working_hours?.[String(weekday)]
    const empShiftStart = record?.shift?.start_time || record?.employee?.shift?.start_time
    const empShiftEnd = record?.shift?.end_time || record?.employee?.shift?.end_time

    const rawIn = empShiftStart || dailyOverride?.checkIn || officeSettings?.default_check_in || "10:00"
    const rawOut = empShiftEnd || dailyOverride?.checkOut || officeSettings?.default_check_out || "19:00"

    const inHMS = normalizeTimeToHMS(rawIn, "10:00:00")
    const outHMS = normalizeTimeToHMS(rawOut, "19:00:00")

    const inDate = new Date(`${dateStr}T${inHMS}+05:30`)
    const outDate = new Date(`${dateStr}T${outHMS}+05:30`)
    if (isValid(inDate) && isValid(outDate) && outDate <= inDate) {
        outDate.setDate(outDate.getDate() + 1)
    }

    const workingHours =
        isValid(inDate) && isValid(outDate)
            ? ((outDate.getTime() - inDate.getTime()) / (1000 * 3600)).toFixed(2)
            : "9.00"

    return {
        id: DEFAULT_SCHEDULE_DRAFT_ID,
        session_number: sessionNumber,
        check_in: isValid(inDate) ? inDate.toISOString() : new Date(`${dateStr}T10:00:00+05:30`).toISOString(),
        check_out: isValid(outDate) ? outDate.toISOString() : new Date(`${dateStr}T19:00:00+05:30`).toISOString(),
        working_hours: workingHours,
        status,
        remarks: `Default office schedule session (${inHMS.slice(0, 5)} – ${outHMS.slice(0, 5)})`,
        is_manual: true,
        _isDefaultScheduleDraft: true,
        _isModified: true,
    }
}

export type DaySelection = (typeof DAY_OPTIONS)[number]
export type StatusSelection = "verified" | "pending" | "rejected" | "absent"

/**
 * Resolve the target day status when the admin clicks the primary drawer action.
 * Pending records auto-verify on "Approve & Verify Day" unless the admin explicitly
 * chose "Pending" from the Status dropdown.
 */
export function resolveEffectiveDayStatus({
    selectedDay,
    selectedStatus,
    explicitPendingSelected,
}: {
    selectedDay: DaySelection
    selectedStatus: StatusSelection
    explicitPendingSelected: boolean
}): StatusSelection {
    if (selectedDay === "Absent" || selectedStatus === "absent") return "absent"
    if (selectedDay === "On Leave") return "verified"
    if (selectedStatus === "rejected") return "rejected"
    if (selectedStatus === "pending" && explicitPendingSelected) return "pending"
    return "verified"
}

/**
 * Keep the header Status dropdown aligned when individual session verification toggles.
 */
export function resolveStatusFromSessions({
    sessions,
    currentDay,
    currentStatus,
}: {
    sessions: Array<{ status?: string | null }>
    currentDay: DaySelection
    currentStatus: StatusSelection
}): StatusSelection {
    if (currentDay === "Absent" || currentDay === "On Leave" || currentStatus === "rejected" || currentStatus === "absent") {
        return currentStatus
    }
    const nonRejected = sessions.filter((s) => s.status !== "rejected")
    if (nonRejected.length > 0 && nonRejected.every((s) => s.status === "verified")) {
        return "verified"
    }
    if (currentStatus === "verified") {
        return "pending"
    }
    return currentStatus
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

function resolveInitialDaySelection(record: any): DaySelection {
    const dayType = getRecordDayType(record)
    if (dayType === "Marked In" || dayType === "Marked Out") return "Present"
    if (dayType === "Applied Leave" || dayType === "On Leave") return "On Leave"
    if (dayType === "Not marked") return "Absent"
    if ((DAY_OPTIONS as readonly string[]).includes(dayType)) {
        return dayType as DaySelection
    }
    return "Present"
}

function resolveInitialStatusSelection(record: any): StatusSelection {
    if (record.status === "verified" || record.status === "rejected" || record.status === "absent") {
        return record.status
    }
    return "pending"
}

export function AttendanceSessionsDrawer({
    isOpen,
    onOpenChange,
    record,
    officeSettings: propOfficeSettings,
    onSessionUpdated,
}: AttendanceSessionsDrawerProps) {
    const utils = trpc.useUtils()

    const { data: fetchedOfficeSettings } = trpc.attendance.getOfficeSettings.useQuery(undefined, {
        enabled: Boolean(isOpen && !propOfficeSettings),
        staleTime: 60_000,
    })
    const activeOfficeSettings = propOfficeSettings || fetchedOfficeSettings

    // Live record ID (materializes when a virtual_ record receives its first manual session)
    const [activeRecordId, setActiveRecordId] = useState<string>("")
    const [draftSessions, setDraftSessions] = useState<any[]>([])
    const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null)

    // Header Day, Status & separate Extra Shift add-on selections
    const [selectedDay, setSelectedDay] = useState<DaySelection>("Present")
    const [selectedStatus, setSelectedStatus] = useState<StatusSelection>("pending")
    const [explicitPendingSelected, setExplicitPendingSelected] = useState(false)
    const [selectedExtraShift, setSelectedExtraShift] = useState<ExtraShiftSelection>("none")
    const [dayRemarks, setDayRemarks] = useState("")

    // Add Manual Session collapsible panel (STRICTLY hidden by default until user clicks "+ Add Manual Session")
    const [showAddSessionForm, setShowAddSessionForm] = useState(false)
    const [addSessionForm, setAddSessionForm] = useState({
        checkIn: "",
        checkOut: "",
        locationLabel: "Out-of-Area Field Work",
        remarks: "",
        verifyImmediately: true,
    })

    // Leave panel fields (rendered cleanly ONLY when selectedDay === 'On Leave')
    const [urgentLeaveType, setUrgentLeaveType] = useState("Casual")
    const [urgentLeaveHalfDay, setUrgentLeaveHalfDay] = useState(false)
    const [urgentLeaveReason, setUrgentLeaveReason] = useState("")

    // Warning confirmation modal when converting existing Present punches -> Leave / Absent / Rejected
    const [overrideWarningModal, setOverrideWarningModal] = useState<{
        isOpen: boolean
        targetLabel: string
        sessionCount: number
        workedHours: string
        reason: string
        onConfirm: (finalReason: string) => void
    }>({
        isOpen: false,
        targetLabel: "",
        sessionCount: 0,
        workedHours: "0.00",
        reason: "",
        onConfirm: () => {},
    })

    // Auto Punch-Out safety confirmation modal for active "In Office" sessions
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

    // Inline session time editor state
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

    const recordRef = useRef(record)
    recordRef.current = record
    const recordIdentityKey = record ? `${record.profile_id || record.id}::${record.date || ""}` : ""

    // Initialize state only when opening a different employee/date record
    useEffect(() => {
        const currentRecord = recordRef.current
        if (currentRecord && isOpen && recordIdentityKey) {
            const rawSessions: any[] = currentRecord.sessions || []
            const cloned = rawSessions.map((s, idx) => ({
                ...s,
                _original: { ...s },
                _isModified: false,
                session_number: s.session_number || idx + 1,
            }))
            setActiveRecordId(currentRecord.id)
            setDraftSessions(cloned)
            setExpandedSessionId(null)

            setSelectedDay(resolveInitialDaySelection(currentRecord))
            setSelectedStatus(resolveInitialStatusSelection(currentRecord))
            setExplicitPendingSelected(false)
            setSelectedExtraShift(resolveInitialExtraShift(currentRecord))
            setDayRemarks(currentRecord.remarks || "")

            // Never pre-fill or auto-expand manual session box on Absent / unmarked screen
            setShowAddSessionForm(false)
            setAddSessionForm({
                checkIn: "",
                checkOut: "",
                locationLabel: "Out-of-Area Field Work",
                remarks: "",
                verifyImmediately: true,
            })

            setUrgentLeaveHalfDay(Boolean(currentRecord.is_half_day))
            setUrgentLeaveReason("")
        }
    }, [recordIdentityKey, isOpen])

    // Sync refreshed sessions seamlessly if parent list refetches while drawer stays open
    useEffect(() => {
        if (record && isOpen && Array.isArray(record.sessions)) {
            setDraftSessions((prev) => {
                if (prev.some((s) => s._isModified)) return prev
                return record.sessions.map((s: any, idx: number) => ({
                    ...s,
                    _original: { ...s },
                    _isModified: false,
                    session_number: s.session_number || idx + 1,
                }))
            })
            if (record.id && !record.id.startsWith("virtual_")) {
                setActiveRecordId(record.id)
            }
        }
    }, [record, isOpen])

    const hasUnsavedSessionChanges = useMemo(() => draftSessions.some((s) => s._isModified), [draftSessions])

    const initialDay = useMemo(() => (record ? resolveInitialDaySelection(record) : "Present"), [record])
    const initialStatus = useMemo(() => (record ? resolveInitialStatusSelection(record) : "pending"), [record])
    const initialExtraShift = useMemo(() => (record ? resolveInitialExtraShift(record) : "none"), [record])
    const hasHeaderSelectionChanges =
        selectedDay !== initialDay ||
        selectedStatus !== initialStatus ||
        selectedExtraShift !== initialExtraShift ||
        (dayRemarks || "") !== (record?.remarks || "")

    const liveCreditedHours = useMemo(() => {
        const valid = draftSessions.filter((s) => s.status !== "rejected")
        if (valid.length === 0 && record?.working_hours && selectedDay !== "Absent" && selectedDay !== "On Leave") {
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
    }, [draftSessions, record?.working_hours, selectedDay])

    const completedSessionsCount = useMemo(
        () => draftSessions.filter((s) => s.check_out && s.status !== "rejected").length,
        [draftSessions]
    )
    const openSessionsCount = useMemo(
        () => draftSessions.filter((s) => !s.check_out && s.status !== "rejected").length,
        [draftSessions]
    )

    // True whenever employee already has persisted/present punch data on this date (ignore unsaved default schedule drafts)
    const existingPresentSessions = useMemo(
        () => draftSessions.filter((s) => s.status !== "rejected" && !s._isDefaultScheduleDraft),
        [draftSessions]
    )
    const hasExistingPresentData = useMemo(
        () =>
            existingPresentSessions.length > 0 ||
            Boolean(record?.check_in) ||
            Number(record?.working_hours || 0) > 0,
        [existingPresentSessions.length, record?.check_in, record?.working_hours]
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

    const batchUpdateMutation = trpc.attendance.batchUpdateSessions.useMutation()
    const verifyDayMutation = trpc.attendance.verifyAttendance.useMutation()
    const manualUpdateMutation = trpc.attendance.manualUpdate.useMutation()
    const markLeaveOrAbsentMutation = trpc.attendance.markLeaveOrAbsent.useMutation()
    const addManualSessionMutation = trpc.attendance.addManualSession.useMutation()

    const isBusy =
        batchUpdateMutation.isPending ||
        verifyDayMutation.isPending ||
        manualUpdateMutation.isPending ||
        markLeaveOrAbsentMutation.isPending ||
        addManualSessionMutation.isPending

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
        toast.info("Session draft updated. Click footer button to save.")
    }

    const syncHeaderStatusWithSessions = (updatedSessions: any[]) => {
        const synced = resolveStatusFromSessions({
            sessions: updatedSessions,
            currentDay: selectedDay,
            currentStatus: selectedStatus,
        })
        if (synced !== selectedStatus) {
            setSelectedStatus(synced)
            setExplicitPendingSelected(false)
        }
    }

    const handleToggleVerify = (sessionId: string) => {
        const targetSession = draftSessions.find((s) => s.id === sessionId)
        if (!targetSession) return

        if (targetSession.status === "verified") {
            const nextSessions = draftSessions.map((s) =>
                s.id !== sessionId ? s : { ...s, status: s.check_out ? "completed" : "active", _isModified: true }
            )
            setDraftSessions(nextSessions)
            syncHeaderStatusWithSessions(nextSessions)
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

                    const nextSessions = draftSessions.map((s) =>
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
                    setDraftSessions(nextSessions)
                    syncHeaderStatusWithSessions(nextSessions)
                },
            })
            return
        }

        const nextSessions = draftSessions.map((s) =>
            s.id !== sessionId ? s : { ...s, status: "verified", _isModified: true }
        )
        setDraftSessions(nextSessions)
        syncHeaderStatusWithSessions(nextSessions)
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

    // Persist both existing DB sessions and any unsaved default office schedule draft session(s)
    const persistSessionsAndDefaultDrafts = async ({
        sessionsToPersist,
        initialTargetId,
        verifyNewDrafts,
        noteForNewDrafts,
    }: {
        sessionsToPersist: any[]
        initialTargetId: string
        verifyNewDrafts: boolean
        noteForNewDrafts?: string
    }): Promise<string> => {
        if (!record) return initialTargetId
        let resolvedId = initialTargetId

        const existingDbSessions = sessionsToPersist.filter((s) => !s._isDefaultScheduleDraft)
        const unsavedDefaultDrafts = sessionsToPersist.filter(
            (s) => s._isDefaultScheduleDraft && s.status !== "rejected"
        )

        if (existingDbSessions.length > 0 && !resolvedId.startsWith("virtual_")) {
            await batchUpdateMutation.mutateAsync({
                attendanceId: resolvedId,
                sessions: existingDbSessions.map((s) => ({
                    id: s.id,
                    check_in: s.check_in,
                    check_out: s.check_out,
                    status: s.status as any,
                    remarks: s.remarks,
                })),
            })
        }

        const isHalfDay = selectedDay === "Half Day"
        const isExtraDay = selectedDay === "Extra Day"
        const isExtraShift = WORKING_DAY_OPTIONS.includes(selectedDay) && selectedExtraShift !== "none"
        const extraShiftType: "full" | "half" | null = isExtraShift ? (selectedExtraShift === "half" ? "half" : "full") : null
        const normalizedDayType: "Present" | "Half Day" | "Extra Day" =
            selectedDay === "Half Day" || selectedDay === "Extra Day"
                ? selectedDay
                : "Present"

        for (const ds of unsavedDefaultDrafts) {
            const res: any = await addManualSessionMutation.mutateAsync({
                id: resolvedId,
                profileId: record.profile_id,
                date: record.date,
                checkIn: ds.check_in,
                checkOut: ds.check_out || null,
                dayType: normalizedDayType,
                verifyImmediately: verifyNewDrafts || ds.status === "verified",
                isHalfDay,
                isExtraDay: isExtraDay ? true : undefined,
                isExtraShift,
                extraShiftType,
                locationLabel: "Office Schedule Default",
                remarks: noteForNewDrafts || ds.remarks || "Default office schedule session",
            })
            if (res?.attendance?.id) {
                resolvedId = res.attendance.id
                setActiveRecordId(resolvedId)
            }
        }

        return resolvedId
    }

    // Add Manual Session (inherits top Day & Extra Shift settings; supports sequential sessions)
    const handleCreateManualSession = async (keepOpenForAnother = false) => {
        if (!record) return
        if (!addSessionForm.checkIn) {
            toast.error("Please enter Check-In time")
            return
        }
        try {
            const effectiveDayType: "Present" | "Half Day" | "Extra Day" =
                selectedDay === "Half Day" || selectedDay === "Extra Day" ? selectedDay : "Present"
            const isExtraShift = selectedExtraShift !== "none"
            const extraShiftType: "full" | "half" | null = isExtraShift ? (selectedExtraShift === "half" ? "half" : "full") : null

            const resolvedId = await persistSessionsAndDefaultDrafts({
                sessionsToPersist: draftSessions.filter((s) => s._isDefaultScheduleDraft),
                initialTargetId: activeRecordId || record.id,
                verifyNewDrafts: addSessionForm.verifyImmediately,
            })

            const res: any = await addManualSessionMutation.mutateAsync({
                id: resolvedId,
                profileId: record.profile_id,
                date: record.date,
                checkIn: addSessionForm.checkIn,
                checkOut: addSessionForm.checkOut || null,
                dayType: effectiveDayType,
                isHalfDay: effectiveDayType === "Half Day",
                isExtraDay: effectiveDayType === "Extra Day" ? true : undefined,
                isExtraShift,
                extraShiftType,
                verifyImmediately: addSessionForm.verifyImmediately,
                locationLabel: addSessionForm.locationLabel,
                remarks: addSessionForm.remarks || addSessionForm.locationLabel,
            })

            if (res?.attendance?.id) {
                setActiveRecordId(res.attendance.id)
            }
            if (Array.isArray(res?.sessions)) {
                setDraftSessions(
                    res.sessions.map((s: any, idx: number) => ({
                        ...s,
                        _original: { ...s },
                        _isModified: false,
                        session_number: s.session_number || idx + 1,
                    }))
                )
            }
            setSelectedDay(res?.attendance?.is_extra_day ? "Extra Day" : effectiveDayType)
            setSelectedStatus(addSessionForm.verifyImmediately ? "verified" : "pending")
            setExplicitPendingSelected(false)

            utils.attendance.getAttendance.invalidate()
            onSessionUpdated?.()
            toast.success(`Manual Session #${res?.session?.session_number || draftSessions.length + 1} added with system audit remark.`)

            // Reset inputs for clean sequential multi-session entry
            setAddSessionForm((p) => ({
                ...p,
                checkIn: "",
                checkOut: "",
                remarks: "",
            }))
            if (!keepOpenForAnother) {
                setShowAddSessionForm(false)
            }
        } catch (err: any) {
            toast.error(err?.message || "Failed to add manual session")
        }
    }

    const handleSaveDraft = async () => {
        const targetId = activeRecordId || record?.id
        if (!targetId) return
        try {
            await persistSessionsAndDefaultDrafts({
                sessionsToPersist: draftSessions,
                initialTargetId: targetId,
                verifyNewDrafts: false,
                noteForNewDrafts: dayRemarks.trim() || undefined,
            })
            refreshAndClose("Draft session edits saved!")
        } catch (err: any) {
            toast.error(err?.message || "Failed to save draft sessions")
        }
    }

    // Core executor after any safety checks pass
    const executeApproveAndSaveDay = async (overrideReason?: string) => {
        if (!record) return
        const targetId = activeRecordId || record.id
        const finalNote = overrideReason?.trim() || dayRemarks.trim() || undefined

        try {
            // 1. Urgent Leave flow (with automatic balance check + Option A LOP)
            if (selectedDay === "On Leave") {
                const res = await markLeaveOrAbsentMutation.mutateAsync({
                    id: targetId,
                    profileId: record.profile_id,
                    date: record.date,
                    mode: "leave",
                    leaveType: urgentLeaveType,
                    isHalfDay: urgentLeaveHalfDay,
                    reason: urgentLeaveReason.trim() || finalNote,
                })
                if (res.outcome === "paid_leave") {
                    refreshAndClose("Marked On Leave (Paid Leave deducted from balance).")
                } else if (res.outcome === "split_half_paid_half_lop") {
                    toast.warning("0.5 Paid Leave used + 0.5 converted to Absent Without Pay (LOP).")
                    refreshAndClose()
                } else {
                    toast.warning("Leave balance exhausted: Automatically recorded as Absent (Without Pay / LOP).")
                    refreshAndClose()
                }
                return
            }

            // 2. Explicit Absent flow
            if (selectedDay === "Absent" || selectedStatus === "absent") {
                await markLeaveOrAbsentMutation.mutateAsync({
                    id: targetId,
                    profileId: record.profile_id,
                    date: record.date,
                    mode: "absent",
                    reason: finalNote,
                })
                refreshAndClose("Attendance updated to Absent with system audit remark.")
                return
            }

            // 3. Explicit Rejected Day flow
            if (selectedStatus === "rejected") {
                await verifyDayMutation.mutateAsync({
                    id: targetId,
                    status: "rejected",
                    remarks: finalNote || `[System] Attendance rejected by admin/moderator${hasExistingPresentData ? " [Prior present session(s) excluded]" : ""}`,
                })
                refreshAndClose("Attendance day marked as Rejected.")
                return
            }

            // 4. Present / Half Day / Extra Day / Weekly Off / Holiday flow (plus independent Extra Shift add-on)
            const effectiveStatus = resolveEffectiveDayStatus({
                selectedDay,
                selectedStatus,
                explicitPendingSelected,
            })

            const commitPresentSessionsAndVerify = async (sessionsToCommit: any[]) => {
                const resolvedId = await persistSessionsAndDefaultDrafts({
                    sessionsToPersist: sessionsToCommit,
                    initialTargetId: targetId,
                    verifyNewDrafts: effectiveStatus === "verified",
                    noteForNewDrafts: finalNote,
                })

                const isHalfDay = selectedDay === "Half Day"
                const isExtraDay = selectedDay === "Extra Day"
                const isExtraShift = WORKING_DAY_OPTIONS.includes(selectedDay) && selectedExtraShift !== "none"
                const extraShiftType: "full" | "half" | null = isExtraShift
                    ? (selectedExtraShift === "half" ? "half" : "full")
                    : null

                if (selectedDay === "Weekly Off" || selectedDay === "Holiday" || effectiveStatus === "pending") {
                    await manualUpdateMutation.mutateAsync({
                        id: resolvedId,
                        status: effectiveStatus === "pending" ? "pending" : "verified",
                        dayType: selectedDay,
                        isHalfDay,
                        isExtraDay: isExtraDay ? true : false,
                        isExtraShift,
                        extraShiftType,
                        remarks: finalNote,
                    })
                    refreshAndClose(
                        effectiveStatus === "pending"
                            ? `Attendance saved as ${selectedDay} (pending).`
                            : `Day attendance verified as ${selectedDay}!`
                    )
                    return
                }

                await verifyDayMutation.mutateAsync({
                    id: resolvedId,
                    status: "verified",
                    remarks: finalNote,
                    isHalfDay,
                    isExtraDay: isExtraDay ? true : undefined,
                    isExtraShift,
                    extraShiftType,
                })
                refreshAndClose("Day attendance verified & saved!")
            }

            // Auto punch-out guard if approving while an "In Office" session lacks checkout
            const openSessions = draftSessions.filter((s) => !s.check_out && s.status !== "rejected")
            if (effectiveStatus === "verified" && openSessions.length > 0) {
                const now = new Date()
                const timeFormatted = format(now, "hh:mm:ss a")
                const sessionNumbers = openSessions.map((s) => `#${s.session_number || ""}`).join(", ")
                setConfirmAutoOutModal({
                    isOpen: true,
                    sessionNumbers: `Session ${sessionNumbers}`,
                    currentTimeFormatted: timeFormatted,
                    onConfirm: async () => {
                        const closedDraft = draftSessions.map((s) => {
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
                        setDraftSessions(closedDraft)
                        await commitPresentSessionsAndVerify(closedDraft)
                    },
                })
                return
            }

            const preparedSessions =
                effectiveStatus === "verified"
                    ? draftSessions.map((s) => (s.status === "rejected" ? s : { ...s, status: "verified" }))
                    : draftSessions

            await commitPresentSessionsAndVerify(preparedSessions)
        } catch (err: any) {
            toast.error(err?.message || "Failed to update attendance")
        }
    }

    // Unified Footer Button Click (Enforces Point 4: Warning confirmation when overwriting Present punches -> Leave/Absent/Rejected)
    const handleFooterApproveClick = () => {
        const isDestructiveConversion =
            selectedDay === "On Leave" ||
            selectedDay === "Absent" ||
            selectedStatus === "absent" ||
            selectedStatus === "rejected"

        if (isDestructiveConversion && hasExistingPresentData) {
            const targetLabel =
                selectedDay === "On Leave"
                    ? `On Leave (${urgentLeaveType}${urgentLeaveHalfDay ? " - Half Day" : ""})`
                    : selectedStatus === "rejected"
                        ? "Rejected Day (0.00 hrs)"
                        : "Absent (Without Pay / LOP)"

            setOverrideWarningModal({
                isOpen: true,
                targetLabel,
                sessionCount: existingPresentSessions.length || (record?.check_in ? 1 : 0),
                workedHours: liveCreditedHours,
                reason: urgentLeaveReason || dayRemarks || "",
                onConfirm: (finalReason) => {
                    executeApproveAndSaveDay(finalReason)
                },
            })
            return
        }

        executeApproveAndSaveDay()
    }

    if (!record) return null

    const employee = record.profile
    const isCurrentlyCheckedIn = record.current_session_status === "checked_in"
    const hasRejected = draftSessions.some((s) => s.status === "rejected")
    const unverifiedCount = draftSessions.filter((s) => s.status !== "verified" && s.status !== "rejected").length
    const requestedLeaveUnits = urgentLeaveHalfDay ? 0.5 : 1.0
    const remainingPaid = leaveBalance?.remainingPaid ?? 0

    const effectiveFooterStatus = resolveEffectiveDayStatus({
        selectedDay,
        selectedStatus,
        explicitPendingSelected,
    })

    const footerPrimaryLabel =
        selectedDay === "On Leave"
            ? "Approve & Apply Leave"
            : selectedDay === "Absent" || effectiveFooterStatus === "absent"
                ? "Confirm & Mark Absent"
                : effectiveFooterStatus === "rejected"
                    ? "Confirm & Reject Day"
                    : effectiveFooterStatus === "pending"
                        ? "Save as Pending"
                        : "Approve & Verify Day"

    const footerPrimaryClass =
        selectedDay === "On Leave"
            ? "bg-amber-600 hover:bg-amber-700 text-white"
            : selectedDay === "Absent" || effectiveFooterStatus === "absent" || effectiveFooterStatus === "rejected"
                ? "bg-rose-600 hover:bg-rose-700 text-white"
                : effectiveFooterStatus === "pending"
                    ? "bg-amber-600 hover:bg-amber-700 text-white"
                    : "bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white"

    return (
        <>
            <Sheet
                open={isOpen}
                onOpenChange={(open) => {
                    if (!open && hasUnsavedSessionChanges && !isBusy) {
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
                    closeClassName="top-3.5 right-4"
                    className="w-full sm:max-w-[620px] md:max-w-[680px] p-0 flex flex-col h-full bg-white dark:bg-slate-950 border-l border-slate-200/90 dark:border-slate-800/90 shadow-2xl z-50 overflow-hidden"
                >
                    {/* Header Area */}
                    <div className="shrink-0 px-3.5 sm:px-4 pt-3 pb-2 border-b border-slate-100 dark:border-slate-800/80 bg-white dark:bg-slate-950">
                        <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800/60 pr-9">
                            <div className="flex items-center gap-2.5">
                                <div className="p-2 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 ring-1 ring-indigo-500/10">
                                    <SlidersHorizontal className="w-4 h-4" />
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

                        {/* Row 1: Compact Outer Card for Employee Avatar (minimal padding, same height) + KPI Cards */}
                        <div className="mt-2 flex flex-col sm:flex-row sm:items-stretch justify-between gap-2">
                            {employee && (
                                <div className="flex-1 min-w-0 rounded-xl border border-slate-200/90 dark:border-slate-800/90 bg-slate-50/50 dark:bg-slate-900/50 px-2 py-1 flex items-center gap-2 shadow-2xs">
                                    <UserAvatarProfile
                                        user={employee}
                                        className="h-[52px] w-[52px] border border-background shadow-xs shrink-0 rounded-full"
                                    />
                                    <div className="flex flex-col min-w-0 gap-0.5">
                                        <span className="font-semibold text-[13px] text-foreground leading-none truncate">
                                            {employee.full_name}
                                        </span>
                                        <div className="flex items-center gap-1 flex-wrap">
                                            {employee.designation?.name && (
                                                <Badge
                                                    variant="secondary"
                                                    className="text-[9px] h-3.5 px-1.5 font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border-none leading-none"
                                                >
                                                    {employee.designation.name}
                                                </Badge>
                                            )}
                                            {(employee.department?.name || employee.designation?.department?.name) && (
                                                <Badge
                                                    variant="outline"
                                                    className="text-[9px] h-3.5 px-1.5 font-semibold uppercase tracking-wider bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 leading-none"
                                                >
                                                    {employee.department?.name || employee.designation?.department?.name}
                                                </Badge>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className="text-[10px] text-muted-foreground font-semibold capitalize leading-none">
                                                {employee.role || "Employee"}
                                            </span>
                                            {isCurrentlyCheckedIn && (
                                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 leading-none">
                                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                                    In Office
                                                </span>
                                            )}
                                        </div>
                                        <span className="text-[10px] text-muted-foreground font-medium select-all truncate leading-none">
                                            {employee.email}
                                        </span>
                                    </div>
                                </div>
                            )}

                            {/* KPI Cards on Right of Employee Card (reusing CompactMetricCard for project-wide symmetry) */}
                            <div className="grid grid-cols-3 gap-1.5 shrink-0">
                                {selectedDay === "On Leave" ? (
                                    <>
                                        <CompactMetricCard
                                            compact
                                            label="ALLOTTED"
                                            value={leaveBalance?.allottedTotal ?? "—"}
                                            icon={Plane}
                                            theme="indigo"
                                            loading={isBalanceLoading}
                                            className="min-w-[84px] sm:min-w-[92px]"
                                        />
                                        <CompactMetricCard
                                            compact
                                            label="USED"
                                            value={leaveBalance?.usedPaid ?? "—"}
                                            icon={Clock}
                                            theme="amber"
                                            loading={isBalanceLoading}
                                            className="min-w-[84px] sm:min-w-[92px]"
                                        />
                                        <CompactMetricCard
                                            compact
                                            label="BALANCE"
                                            value={leaveBalance?.remainingPaid ?? "—"}
                                            icon={CheckCircle2}
                                            theme={remainingPaid > 0 ? "emerald" : "rose"}
                                            loading={isBalanceLoading}
                                            className="min-w-[84px] sm:min-w-[92px]"
                                        />
                                    </>
                                ) : (
                                    <>
                                        <CompactMetricCard
                                            compact
                                            label="WORKED"
                                            value={`${liveCreditedHours}h`}
                                            icon={Clock}
                                            theme="emerald"
                                            className="min-w-[88px] sm:min-w-[96px]"
                                        />
                                        <CompactMetricCard
                                            compact
                                            label="DONE"
                                            value={completedSessionsCount}
                                            icon={CheckCheck}
                                            theme="purple"
                                            className="min-w-[84px] sm:min-w-[92px]"
                                        />
                                        <CompactMetricCard
                                            compact
                                            label="OPEN"
                                            value={openSessionsCount}
                                            icon={LogIn}
                                            theme={openSessionsCount > 0 ? "blue" : "amber"}
                                            className="min-w-[84px] sm:min-w-[92px]"
                                        />
                                    </>
                                )}
                            </div>
                        </div>

                        {/* Row 2: Separate Outer Card ONLY for DAY, STATUS & EXTRA SHIFT Dropdowns (equal width distribution) */}
                        <div
                            className={cn(
                                "mt-1.5 rounded-xl border border-slate-200/90 dark:border-slate-800/90 bg-slate-50/50 dark:bg-slate-900/50 px-3 py-1.5 grid grid-cols-1 gap-2 shadow-2xs",
                                WORKING_DAY_OPTIONS.includes(selectedDay) ? "sm:grid-cols-3" : "sm:grid-cols-2"
                            )}
                        >
                            <div className="flex items-center gap-2 min-w-0">
                                <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground shrink-0">Day:</span>
                                <Select
                                    value={selectedDay}
                                    onValueChange={(val: DaySelection) => {
                                        const prevDay = selectedDay
                                        setSelectedDay(val)
                                        const nextStatus: StatusSelection =
                                            val === "Absent"
                                                ? "absent"
                                                : val === "On Leave"
                                                    ? "verified"
                                                    : prevDay === "Absent" || selectedStatus === "absent"
                                                        ? (explicitPendingSelected ? "pending" : "verified")
                                                        : selectedStatus
                                        setSelectedStatus(nextStatus)
                                        if (val === "Absent" || val === "On Leave") {
                                            setExplicitPendingSelected(false)
                                        }

                                        if (!WORKING_DAY_OPTIONS.includes(val)) {
                                            setSelectedExtraShift("none")
                                        }

                                        // Clear stale absent auto-remark when converting to a working/leave day
                                        if (
                                            val !== "Absent" &&
                                            (dayRemarks.trim() === "System Generated (Absent)" ||
                                                dayRemarks.startsWith("[System] Marked Absent"))
                                        ) {
                                            setDayRemarks("")
                                        }

                                        // Auto-populate 1 editable default session per office schedule when marking Present with no active sessions
                                        if (WORKING_DAY_OPTIONS.includes(val)) {
                                            const activeSessions = draftSessions.filter((s) => s.status !== "rejected")
                                            if (activeSessions.length === 0 && record) {
                                                const defaultSess = buildDefaultOfficeScheduleSession({
                                                    record,
                                                    officeSettings: activeOfficeSettings,
                                                    sessionNumber: draftSessions.length + 1,
                                                    status: nextStatus === "pending" && explicitPendingSelected ? "pending" : "verified",
                                                })
                                                setDraftSessions((prev) => [...prev, defaultSess])
                                            }
                                        } else {
                                            // Drop unsaved default schedule draft if user switches away to Absent / On Leave / Weekly Off / Holiday
                                            setDraftSessions((prev) => prev.filter((s) => !s._isDefaultScheduleDraft))
                                        }
                                    }}
                                >
                                    <SelectTrigger className="flex-1 min-w-0 w-full h-7 text-[11px] font-bold rounded-lg bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 px-2">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {DAY_OPTIONS.map((opt) => (
                                            <SelectItem key={opt} value={opt} className="text-xs font-medium">
                                                {opt}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>

                            <div className="flex items-center gap-2 min-w-0">
                                <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground shrink-0">Status:</span>
                                <Select
                                    value={selectedStatus}
                                    onValueChange={(val: StatusSelection) => {
                                        setSelectedStatus(val)
                                        setExplicitPendingSelected(val === "pending")
                                        if (val === "absent") {
                                            setSelectedDay("Absent")
                                            setSelectedExtraShift("none")
                                        }
                                    }}
                                >
                                    <SelectTrigger
                                        className={cn(
                                            "flex-1 min-w-0 w-full h-7 text-[11px] font-bold rounded-lg px-2 capitalize",
                                            selectedStatus === "verified"
                                                ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300"
                                                : selectedStatus === "rejected" || selectedStatus === "absent"
                                                    ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300"
                                                    : "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300"
                                        )}
                                    >
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="verified" className="text-xs font-semibold text-emerald-700">Verified</SelectItem>
                                        <SelectItem value="pending" className="text-xs font-semibold text-amber-700">Pending</SelectItem>
                                        <SelectItem value="rejected" className="text-xs font-semibold text-rose-700">Rejected</SelectItem>
                                        <SelectItem value="absent" className="text-xs font-semibold text-rose-700">Absent</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>

                            {WORKING_DAY_OPTIONS.includes(selectedDay) && (
                                <div className="flex items-center gap-2 min-w-0">
                                    <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground shrink-0">Extra Shift:</span>
                                    <Select
                                        value={selectedExtraShift}
                                        onValueChange={(val: ExtraShiftSelection) => setSelectedExtraShift(val)}
                                    >
                                        <SelectTrigger
                                            className={cn(
                                                "flex-1 min-w-0 w-full h-7 text-[11px] font-bold rounded-lg px-2",
                                                selectedExtraShift !== "none"
                                                    ? "bg-violet-50 text-violet-700 border-violet-300 dark:bg-violet-950/40 dark:text-violet-300"
                                                    : "bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700"
                                            )}
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="none" className="text-xs font-medium">Regular</SelectItem>
                                            <SelectItem value="full" className="text-xs font-semibold text-violet-700">Full (+1.0x)</SelectItem>
                                            <SelectItem value="half" className="text-xs font-semibold text-purple-700">Half (+0.5x)</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                            )}
                        </div>

                        {hasRejected && selectedDay !== "On Leave" && (
                            <div className="mt-2 p-2 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-800 dark:text-rose-300 text-[11px] flex items-center gap-2 font-medium">
                                <Info className="w-3.5 h-3.5 shrink-0 text-rose-600" />
                                <span>Rejected sessions are excluded (<strong>0.00 hrs</strong>) from credited hours.</span>
                            </div>
                        )}
                    </div>

                    {/* Dynamic Body: ONLY Leave Details when Day === 'On Leave'; otherwise Sessions & Add Manual Session */}
                    <div className="flex-1 min-h-0 overflow-y-auto px-3.5 sm:px-4 py-2 space-y-2.5 custom-scrollbar">
                        {selectedDay === "On Leave" ? (
                            /* POINT 3: Leave Details View ONLY when Day = On Leave */
                            <div className="space-y-2.5">
                                <div className="p-3 rounded-2xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 space-y-2.5">
                                    <div className="flex items-center justify-between flex-wrap gap-2">
                                        <span className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                                            <Plane className="w-4 h-4 text-amber-600" />
                                            Leave Allotment & Details
                                        </span>
                                        {leaveBalance && (
                                            <Badge variant="outline" className="text-[10px] border-amber-400/50 text-amber-800 dark:text-amber-300">
                                                Cycle: {leaveBalance.periodLabel}
                                            </Badge>
                                        )}
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div className="flex items-center gap-2 min-w-0">
                                            <Label className="text-xs font-bold uppercase tracking-wide text-muted-foreground shrink-0">Leave Type:</Label>
                                            <Select value={urgentLeaveType} onValueChange={setUrgentLeaveType}>
                                                <SelectTrigger className="flex-1 min-w-0 w-full h-8 text-xs font-semibold bg-white dark:bg-slate-950">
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

                                        <div className="flex items-center gap-2 min-w-0">
                                            <Label className="text-xs font-bold uppercase tracking-wide text-muted-foreground shrink-0">Leave Duration:</Label>
                                            <Select
                                                value={urgentLeaveHalfDay ? "half" : "full"}
                                                onValueChange={(v) => setUrgentLeaveHalfDay(v === "half")}
                                            >
                                                <SelectTrigger className="flex-1 min-w-0 w-full h-8 text-xs font-semibold bg-white dark:bg-slate-950">
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="full">Full Day (1.0)</SelectItem>
                                                    <SelectItem value="half">Half Day (0.5)</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </div>
                                    </div>

                                    <div className="space-y-1">
                                        <Label className="text-[11px] font-bold uppercase text-muted-foreground">Leave Reason / Remark</Label>
                                        <Input
                                            placeholder="Urgent leave reason (e.g. Medical emergency, family work)..."
                                            value={urgentLeaveReason}
                                            onChange={(e) => setUrgentLeaveReason(e.target.value)}
                                            className="h-9 text-xs bg-white dark:bg-slate-950"
                                        />
                                    </div>

                                    {leaveBalance && (
                                        <div
                                            className={cn(
                                                "p-3 rounded-xl border text-xs font-semibold flex items-start gap-2",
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
                                                        ? "Partial Balance (0.5 left): Consumes 0.5 Paid Half-Day Leave + converts remaining 0.5 to Absent Without Pay (LOP)."
                                                        : `Leave Balance Exhausted (${remainingPaid} left): Beyond-balance day automatically converts to Absent (Without Pay / LOP).`}
                                            </span>
                                        </div>
                                    )}
                                </div>
                            </div>
                        ) : (
                            /* SESSIONS & ADD MANUAL SESSION VIEW */
                            <>
                                {/* Top Action Header inside Sessions view */}
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                                        Recorded Sessions ({draftSessions.length})
                                    </span>
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        onClick={() => setShowAddSessionForm((prev) => !prev)}
                                        className={cn(
                                            "h-8 rounded-xl text-xs font-bold gap-1.5 transition-colors",
                                            showAddSessionForm
                                                ? "border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                                                : "border-indigo-500/35 bg-indigo-50/60 text-indigo-700 hover:bg-indigo-100/80 dark:border-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300"
                                        )}
                                    >
                                        {showAddSessionForm ? (
                                            <>
                                                <X className="w-3.5 h-3.5" />
                                                Close Manual Form
                                            </>
                                        ) : (
                                            <>
                                                <PlusCircle className="w-3.5 h-3.5" />
                                                Add Manual Session
                                            </>
                                        )}
                                    </Button>
                                </div>

                                {/* Add Manual Session Form (ONLY visible after user explicitly clicks "+ Add Manual Session") */}
                                {showAddSessionForm && (
                                    <div className="p-4 rounded-2xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-3">
                                        <div className="flex items-center justify-between flex-wrap gap-2">
                                            <span className="text-xs font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                                                <MapPin className="w-3.5 h-3.5 text-indigo-600" />
                                                Add Manual / Out-of-Area Session #{draftSessions.length + 1}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => setAddSessionForm((p) => ({ ...p, checkIn: "10:00", checkOut: "19:00" }))}
                                                className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 cursor-pointer"
                                            >
                                                Fill 10:00 AM – 07:00 PM
                                            </button>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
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
                                                <Label className="text-[11px] font-bold uppercase text-muted-foreground">Reason Preset</Label>
                                                <Select
                                                    value={addSessionForm.locationLabel}
                                                    onValueChange={(preset) =>
                                                        setAddSessionForm((p) => ({ ...p, locationLabel: preset, remarks: preset }))
                                                    }
                                                >
                                                    <SelectTrigger className="h-8 text-xs bg-white dark:bg-slate-950">
                                                        <SelectValue />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        {OUT_OF_AREA_PRESETS.map((preset) => (
                                                            <SelectItem key={preset} value={preset} className="text-xs">
                                                                {preset}
                                                            </SelectItem>
                                                        ))}
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                        </div>

                                        <div className="space-y-1">
                                            <Input
                                                placeholder="Optional extra note / reason (e.g. Client site visit at Noida)..."
                                                value={addSessionForm.remarks}
                                                onChange={(e) => setAddSessionForm((p) => ({ ...p, remarks: e.target.value }))}
                                                className="h-8 text-xs bg-white dark:bg-slate-950"
                                            />
                                        </div>

                                        <div className="flex items-center justify-between flex-wrap gap-2 pt-1">
                                            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={addSessionForm.verifyImmediately}
                                                    onChange={(e) => setAddSessionForm((p) => ({ ...p, verifyImmediately: e.target.checked }))}
                                                    className="rounded border-slate-300"
                                                />
                                                Approve & Verify Session
                                            </label>
                                            <div className="flex items-center gap-2">
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant="outline"
                                                    disabled={isBusy}
                                                    onClick={() => handleCreateManualSession(true)}
                                                    className="h-8 px-3 rounded-xl text-xs font-semibold border-indigo-300 text-indigo-700 dark:text-indigo-300"
                                                >
                                                    Save & Add Another
                                                </Button>
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    disabled={isBusy}
                                                    onClick={() => handleCreateManualSession(false)}
                                                    className="h-8 px-3.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white gap-1.5"
                                                >
                                                    {addManualSessionMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                                                    Save Session
                                                </Button>
                                            </div>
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
                                                    "rounded-2xl border transition-all duration-200 overflow-hidden shadow-xs px-3 py-1.5",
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
                                                        {sess._isDefaultScheduleDraft && (
                                                            <Badge variant="outline" className="text-[9px] h-4 px-1.5 bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 shrink-0">
                                                                Office Schedule
                                                            </Badge>
                                                        )}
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
                                ) : !showAddSessionForm ? (
                                    <div className="py-10 text-center text-muted-foreground border border-dashed rounded-2xl">
                                        <AlertCircle className="w-7 h-7 mx-auto mb-1.5 text-muted-foreground/40" />
                                        <p className="text-xs font-medium">No punch sessions recorded for this date.</p>
                                        <p className="text-[11px] text-muted-foreground/80 mt-0.5">
                                            Click <strong>+ Add Manual Session</strong> above to log Out-of-Area work, or switch <strong>Day</strong> dropdown to <strong>On Leave</strong> / <strong>Absent</strong>.
                                        </p>
                                    </div>
                                ) : null}

                                {/* Optional Day Audit Remark Input (shown compactly for Present/Absent changes) */}
                                <div className="space-y-1 pt-1">
                                    <Label className="text-[11px] font-bold uppercase text-muted-foreground">Day Audit Remark (Optional)</Label>
                                    <Input
                                        placeholder="Add note or system remark reason..."
                                        value={dayRemarks}
                                        onChange={(e) => setDayRemarks(e.target.value)}
                                        className="h-8 text-xs bg-white dark:bg-slate-950"
                                    />
                                </div>
                            </>
                        )}
                    </div>

                    {/* Footer Bar (Point 2): Close + Save Draft + Approve & Verify Day */}
                    <div className="shrink-0 px-3.5 sm:px-4 py-2.5 border-t border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-950 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                            <span
                                className={cn(
                                    "w-2 h-2 rounded-full inline-block",
                                    hasUnsavedSessionChanges || hasHeaderSelectionChanges || unverifiedCount > 0
                                        ? "bg-amber-500 animate-pulse"
                                        : "bg-emerald-500"
                                )}
                            />
                            {hasUnsavedSessionChanges || hasHeaderSelectionChanges ? (
                                <span className="text-amber-600 font-semibold">Pending Save</span>
                            ) : unverifiedCount > 0 ? (
                                <span>{unverifiedCount} session(s) pending verify</span>
                            ) : (
                                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">Up to date</span>
                            )}
                        </div>

                        <div className="flex items-center gap-2 flex-wrap justify-end">
                            <Button
                                size="sm"
                                variant="secondary"
                                className="h-9 px-4 rounded-xl text-xs font-bold hover:bg-[#EA580C] hover:text-white transition-colors"
                                onClick={() => onOpenChange(false)}
                                disabled={isBusy}
                            >
                                Close
                            </Button>

                            {selectedDay !== "On Leave" && hasUnsavedSessionChanges && unverifiedCount > 0 && (
                                <Button size="sm" variant="outline" className="h-9 px-3.5 rounded-xl text-xs font-semibold" onClick={handleSaveDraft} disabled={isBusy}>
                                    <Save className="w-3.5 h-3.5 mr-1" />
                                    Save Draft
                                </Button>
                            )}

                            <Button
                                size="sm"
                                className={cn("h-9 px-4 rounded-xl font-bold text-xs shadow-md flex items-center gap-1.5", footerPrimaryClass)}
                                onClick={handleFooterApproveClick}
                                disabled={isBusy}
                            >
                                {isBusy ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                        Saving...
                                    </>
                                ) : (
                                    <>
                                        <CheckCircle2 className="w-4 h-4" />
                                        {footerPrimaryLabel}
                                    </>
                                )}
                            </Button>
                        </div>
                    </div>
                </SheetContent>
            </Sheet>

            {/* Point 4: Warning Confirmation Dialog when Present Punches will be overwritten by Leave / Absent / Rejected */}
            <Dialog
                open={overrideWarningModal.isOpen}
                onOpenChange={(open) => !open && setOverrideWarningModal((p) => ({ ...p, isOpen: false }))}
            >
                <DialogContent className="max-w-[460px] w-[95vw] p-0 overflow-hidden rounded-2xl shadow-2xl bg-white dark:bg-slate-950">
                    <DialogHeader className="px-6 pt-5 pb-3 border-b bg-rose-50/70 dark:bg-rose-950/30">
                        <div className="flex items-center gap-3">
                            <div className="p-2.5 rounded-2xl bg-rose-500/15 text-rose-600 dark:text-rose-400">
                                <AlertTriangle className="w-5 h-5" />
                            </div>
                            <div>
                                <DialogTitle className="text-base font-bold text-rose-900 dark:text-rose-200">
                                    Warning: Existing Present Attendance Found
                                </DialogTitle>
                                <DialogDescription className="text-xs text-rose-700/80 dark:text-rose-300/80">
                                    Converting Present punch data requires confirmation
                                </DialogDescription>
                            </div>
                        </div>
                    </DialogHeader>
                    <div className="px-6 py-4 space-y-3 text-xs">
                        <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                            This employee currently has <strong>{overrideWarningModal.sessionCount} recorded punch session(s)</strong> ({overrideWarningModal.workedHours} hrs). Changing this day to{" "}
                            <strong className="text-rose-600 dark:text-rose-400">{overrideWarningModal.targetLabel}</strong> will exclude existing session hours (0.00h) and log a <strong>[System]</strong> audit remark.
                        </p>
                        <div className="space-y-1">
                            <Label className="text-[11px] font-bold uppercase text-muted-foreground">Audit Remark / Reason</Label>
                            <Input
                                value={overrideWarningModal.reason}
                                onChange={(e) => setOverrideWarningModal((p) => ({ ...p, reason: e.target.value }))}
                                placeholder="e.g. Accidental punch, approved leave override..."
                                className="h-8 text-xs"
                            />
                        </div>
                    </div>
                    <DialogFooter className="px-6 py-3 bg-slate-50/80 dark:bg-slate-900/50 border-t flex justify-end gap-2">
                        <Button size="sm" variant="secondary" onClick={() => setOverrideWarningModal((p) => ({ ...p, isOpen: false }))}>
                            Cancel
                        </Button>
                        <Button
                            size="sm"
                            variant="destructive"
                            className="font-bold"
                            onClick={() => {
                                const cb = overrideWarningModal.onConfirm
                                const reasonVal = overrideWarningModal.reason
                                setOverrideWarningModal((p) => ({ ...p, isOpen: false }))
                                cb(reasonVal)
                            }}
                        >
                            Confirm Override & Save
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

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
