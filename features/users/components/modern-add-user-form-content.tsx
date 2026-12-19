"use client"

import { memo, useState, useEffect } from "react"
import { UseFormReturn, Controller } from "react-hook-form"
import { Input } from "@/components/ui/input"
import { PasswordInput } from "@/components/ui/password-input"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"
import {
    Field,
    FieldLabel,
    FieldError,
} from "@/components/ui/field"
import { Card, CardContent } from "@/components/ui/card"
import {
    Accordion,
    AccordionItem,
    AccordionTrigger,
    AccordionContent,
} from "@/components/ui/accordion"
import { User, Mail, Shield, Lock, Trash2, Briefcase, Building2 } from "lucide-react"
import { CancelButton } from "@/components/ui/action-button"
import CreateUserButton from "@/components/ui/create-user-button"
import { Calendar28 } from "@/components/ui/calendar-28"
import { cn } from "@/lib/utils"
import { motion, AnimatePresence } from "framer-motion"
import { trpc } from "@/lib/trpc/client"

import { DEFAULT_USER_PASSWORD } from "@/lib/auth/constants"
import { EMPLOYEE_MODULES, DEFAULT_EMPLOYEE_MODULES } from "@/lib/auth/modules"

export type UserFormValues = {
    firstName: string
    middleName?: string | null
    lastName: string
    email?: string | null
    mobileNo?: string | null
    dateOfBirth: string
    joiningDate?: string | null
    sex: "male" | "female" | ""
    role: "admin" | "moderator" | "employee" | ""
    departmentId?: string | null
    designationId?: string | null
    biometricDeviceId?: string | null
    allowedModules?: string[]
    password?: string
    confirmPassword?: string
}

interface FormContentProps {
    form: UseFormReturn<UserFormValues>
    isEditMode: boolean
    isSubmitting: boolean
    isSuccess: boolean
    submitError: string | null
    onCancel: () => void
    onSubmit: () => void
    buttonText: string
    className?: string
    useSheet?: boolean
    isDeleteMode?: boolean
    isProfileMode?: boolean
    isPasswordResetMode?: boolean
}

// Helper component for read-only fields
const ReadOnlyField = ({ label, value, className }: { label: string, value: string | null | undefined, className?: string }) => (
    <div className={cn("flex flex-col space-y-1.5", className)}>
        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{label}</span>
        <span className="text-sm font-medium text-foreground min-h-[20px]">{value || "-"}</span>
    </div>
)

export const FormContent = memo(function FormContent({
    form,
    isEditMode,
    isSubmitting,
    isSuccess,
    submitError,
    onCancel,
    onSubmit,
    buttonText,
    className,
    useSheet,
    isDeleteMode = false,
    isProfileMode = false,
    isPasswordResetMode = false
}: FormContentProps) {

    const { control, formState: { isValid, isSubmitting: formIsSubmitting }, getValues } = form
    const values = getValues()

    // Fetch designations for the dropdown
    const { data: designations } = trpc.admin.designation.getDesignations.useQuery(undefined, {
        staleTime: 5 * 60 * 1000, // 5 minutes
    })

    // Fetch departments for dropdown
    const { data: departments } = trpc.departments.getAll.useQuery(undefined, {
        staleTime: 5 * 60 * 1000,
    })

    const selectedDepartmentId = form.watch('departmentId') || values.departmentId
    const selectedDepartmentName = departments?.find(d => d.id === selectedDepartmentId)?.name || "-"
    const selectedDesignationName = designations?.find(d => d.id === values.designationId)?.name || "-"

    // Filter designations by role AND relative to department if assigned
    const filteredDesignations = designations?.filter(d => {
        const roleMatch = !values.role || d.role === values.role
        // If department is chosen, show designations matching that department or generic (no department assigned)
        const deptMatch = !selectedDepartmentId || !d.department_id || d.department_id === selectedDepartmentId
        return roleMatch && deptMatch
    }) || []

    // Use a stable date reference to avoid hydration issues with Next.js 16
    // Initialize with undefined and set on client side only
    const [currentDate, setCurrentDate] = useState<Date | undefined>(undefined)

    useEffect(() => {
        setCurrentDate(new Date())
    }, [])

    // If in delete mode, render the read-only view
    if (isDeleteMode) {
        return (
            <div className={cn("px-4 sm:px-6 lg:px-6", useSheet ? "pb-4" : "py-4", "space-y-6")}>
                <Card className={cn(
                    "w-full max-w-2xl mx-auto text-card-foreground",
                    useSheet
                        ? "border-0 shadow-none bg-transparent dark:bg-transparent"
                        : "bg-card dark:bg-zinc-900/90 shadow-lg border-2 border-destructive/20 rounded-lg",
                    className
                )}>
                    <CardContent className={useSheet ? "p-0" : "p-4"}>
                        {/* General Error Display */}
                        <AnimatePresence>
                            {submitError && (
                                <motion.div
                                    initial={{ opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: "auto" }}
                                    exit={{ opacity: 0, height: 0 }}
                                    className="mt-0 mb-6 p-4 rounded-lg bg-destructive/10 border border-destructive/20 overflow-hidden"
                                >
                                    <p className="text-sm text-destructive font-medium">{submitError}</p>
                                </motion.div>
                            )}
                        </AnimatePresence>

                        <div className="space-y-6">
                            <div className="bg-destructive/5 border border-destructive/10 rounded-lg p-4 flex items-start gap-3">
                                <Trash2 className="h-5 w-5 text-destructive mt-0.5 shrink-0" />
                                <div className="space-y-1">
                                    <p className="text-sm font-medium text-destructive">Warning: Irreversible Action</p>
                                    <p className="text-xs text-muted-foreground">
                                        You are about to permanently delete this user. Please verify the information below before proceeding.
                                    </p>
                                </div>
                            </div>

                            {/* Personal Information Section */}
                            <Accordion type="multiple" defaultValue={["personal-info", "account-credentials", "access-permissions"]} className="space-y-4">
                                <AccordionItem value="personal-info" className="border border-destructive/60 rounded-lg overflow-hidden bg-white dark:bg-zinc-950/40 last:border-b">
                                    <AccordionTrigger className="px-4 py-3 bg-destructive/5 dark:bg-destructive/10 hover:bg-destructive/10 dark:hover:bg-destructive/20 hover:no-underline">
                                        <div className="flex items-center gap-3">
                                            <User className="h-5 w-5 text-destructive/80 dark:text-red-400" />
                                            <span className="text-destructive/90 dark:text-red-400 font-medium">Personal Information</span>
                                        </div>
                                    </AccordionTrigger>
                                    <AccordionContent className="px-4 pb-4 pt-4">
                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                            <ReadOnlyField label="First Name" value={values.firstName} />
                                            <ReadOnlyField label="Middle Name" value={values.middleName} />
                                            <ReadOnlyField label="Last Name" value={values.lastName} />
                                            <ReadOnlyField label="Mobile Number" value={values.mobileNo} />
                                            <ReadOnlyField label="Sex" value={values.sex} />
                                            <ReadOnlyField
                                                label="Date of Birth"
                                                value={values.dateOfBirth ? (() => {
                                                    try {
                                                        const [year, month, day] = values.dateOfBirth.split('-')
                                                        return `${day}/${month}/${year}`
                                                    } catch (e) {
                                                        return values.dateOfBirth
                                                    }
                                                })() : "-"}
                                            />
                                        </div>
                                    </AccordionContent>
                                </AccordionItem>

                                <AccordionItem value="account-credentials" className="border border-destructive/60 rounded-lg overflow-hidden bg-white dark:bg-zinc-950/40 last:border-b">
                                    <AccordionTrigger className="px-4 py-3 bg-destructive/5 dark:bg-destructive/10 hover:bg-destructive/10 dark:hover:bg-destructive/20 hover:no-underline">
                                        <div className="flex items-center gap-3">
                                            <Mail className="h-5 w-5 text-destructive/80 dark:text-red-400" />
                                            <span className="text-destructive/90 dark:text-red-400 font-medium">Account Credentials</span>
                                        </div>
                                    </AccordionTrigger>
                                    <AccordionContent className="px-4 pb-4 pt-4">
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                            <ReadOnlyField label="Email Address" value={values.email} />
                                            <ReadOnlyField
                                                label="Joining Date"
                                                value={values.joiningDate ? (() => {
                                                    const [year, month, day] = values.joiningDate.split('-')
                                                    return year && month && day ? `${day}/${month}/${year}` : values.joiningDate
                                                })() : "-"}
                                            />
                                        </div>
                                    </AccordionContent>
                                </AccordionItem>

                                <AccordionItem value="access-permissions" className="border border-destructive/60 rounded-lg overflow-hidden bg-white dark:bg-zinc-950/40 last:border-b">
                                    <AccordionTrigger className="px-4 py-3 bg-destructive/5 dark:bg-destructive/10 hover:bg-destructive/10 dark:hover:bg-destructive/20 hover:no-underline">
                                        <div className="flex items-center gap-3">
                                            <Shield className="h-5 w-5 text-destructive/80 dark:text-red-400" />
                                            <span className="text-destructive/90 dark:text-red-400 font-medium">Access & Permissions</span>
                                        </div>
                                    </AccordionTrigger>
                                    <AccordionContent className="px-4 pb-4 pt-4">
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                            <ReadOnlyField
                                                label="Department"
                                                value={selectedDepartmentName}
                                            />
                                            <ReadOnlyField
                                                label="Designation"
                                                value={selectedDesignationName}
                                            />
                                            <ReadOnlyField
                                                label="User Role"
                                                value={values.role === 'admin' ? 'Administrator' : values.role === 'moderator' ? 'Moderator' : 'Employee'}
                                                className={values.role === 'admin' ? 'text-primary' : ''}
                                            />
                                            <ReadOnlyField
                                                label="Biometric Machine ID"
                                                value={values.biometricDeviceId}
                                            />
                                        </div>
                                    </AccordionContent>
                                </AccordionItem>
                            </Accordion>

                            {/* Submit and Cancel Buttons */}
                            <div className="flex gap-4 pt-2 mt-8">
                                <CancelButton
                                    onClick={onCancel}
                                    disabled={formIsSubmitting || isSubmitting}
                                    size="lg"
                                    className="flex-1"
                                >
                                    Cancel
                                </CancelButton>
                                <CreateUserButton
                                    onClick={onSubmit}
                                    disabled={formIsSubmitting || isSubmitting || isSuccess}
                                    size="lg"
                                    className="flex-1"
                                    asyncState={isSubmitting ? 'loading' : isSuccess ? 'success' : submitError ? 'error' : 'idle'}
                                    errorText={submitError || "Failed to delete user - Please try again"}
                                    mode="delete"
                                >
                                    {buttonText}
                                </CreateUserButton>
                            </div>
                        </div>
                    </CardContent>
                </Card>
            </div>
        )
    }

    // If in password reset mode, render read-only user info + editable password fields
    if (isPasswordResetMode) {
        return (
            <div className={cn("px-4 sm:px-6 lg:px-6", useSheet ? "pb-4" : "py-4", "space-y-6")}>
                <Card className={cn(
                    "w-full max-w-2xl mx-auto text-card-foreground",
                    useSheet
                        ? "border-0 shadow-none bg-transparent dark:bg-transparent"
                        : "bg-card dark:bg-zinc-900/90 shadow-lg border-2 border-amber-500/20 rounded-lg",
                    className
                )}>
                    <CardContent className={useSheet ? "p-0" : "p-4"}>
                        {/* General Error Display */}
                        <AnimatePresence>
                            {submitError && (
                                <motion.div
                                    initial={{ opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: "auto" }}
                                    exit={{ opacity: 0, height: 0 }}
                                    className="mt-0 mb-6 p-4 rounded-lg bg-destructive/10 border border-destructive/20 overflow-hidden"
                                >
                                    <p className="text-sm text-destructive font-medium">{submitError}</p>
                                </motion.div>
                            )}
                        </AnimatePresence>

                        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6" noValidate>
                            {/* User details summary */}
                            <div className="bg-amber-50 dark:bg-amber-950/10 border border-amber-100 dark:border-amber-900/20 rounded-lg p-4 flex items-start gap-3">
                                <User className="h-5 w-5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                                <div className="space-y-3 w-full">
                                    <div className="space-y-1">
                                        <p className="text-sm font-medium text-amber-900 dark:text-amber-200">Resetting Password For</p>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                                            <ReadOnlyField label="User" value={`${values.firstName} ${values.lastName}`} />
                                            <ReadOnlyField label="Email" value={values.email} />
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Password Fields */}
                            <Accordion type="multiple" defaultValue={["new-password"]} className="bg-white/80 dark:bg-zinc-950/40 backdrop-blur-sm rounded-lg border dark:border-zinc-800">
                                <AccordionItem value="new-password" className="border-b-0">
                                    <AccordionTrigger className={cn(
                                        "px-4 py-3 rounded-t-lg hover:no-underline transition-colors bg-amber-50 dark:bg-amber-950/20 hover:bg-amber-100 dark:hover:bg-amber-950/40"
                                    )}>
                                        <div className="flex items-center gap-3">
                                            <Lock className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                                            <span className="font-medium text-amber-900 dark:text-amber-200">New Credentials</span>
                                        </div>
                                    </AccordionTrigger>
                                    <AccordionContent className="px-4 pb-4 pt-4 space-y-4">
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <Controller
                                                name="password"
                                                control={control}
                                                render={({ field, fieldState }) => (
                                                    <Field data-invalid={fieldState.invalid}>
                                                        <FieldLabel htmlFor="password">New Password *</FieldLabel>
                                                        <div className="relative">
                                                            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4 z-10" />
                                                            <PasswordInput
                                                                id="password"
                                                                placeholder="Enter new password"
                                                                className={cn("pl-10", fieldState.invalid && "border-destructive")}
                                                                autoComplete="new-password"
                                                                data-form-type="other"
                                                                {...field}
                                                            />
                                                        </div>
                                                        {fieldState.invalid && fieldState.error && (
                                                            <FieldError errors={[fieldState.error]} className="mt-1" />
                                                        )}
                                                    </Field>
                                                )}
                                            />

                                            <Controller
                                                name="confirmPassword"
                                                control={control}
                                                render={({ field, fieldState }) => (
                                                    <Field data-invalid={fieldState.invalid}>
                                                        <FieldLabel htmlFor="confirmPassword">Confirm Password *</FieldLabel>
                                                        <div className="relative">
                                                            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4 z-10" />
                                                            <PasswordInput
                                                                id="confirmPassword"
                                                                placeholder="Confirm new password"
                                                                className={cn("pl-10", fieldState.invalid && "border-destructive")}
                                                                autoComplete="new-password"
                                                                data-form-type="other"
                                                                {...field}
                                                            />
                                                        </div>
                                                        {fieldState.invalid && fieldState.error && (
                                                            <FieldError errors={[fieldState.error]} className="mt-1" />
                                                        )}
                                                    </Field>
                                                )}
                                            />
                                        </div>
                                    </AccordionContent>
                                </AccordionItem>
                            </Accordion>

                            {/* Submit and Cancel Buttons */}
                            <div className="flex gap-4 pt-2 mt-8">
                                <CancelButton
                                    onClick={onCancel}
                                    disabled={formIsSubmitting || isSubmitting}
                                    size="lg"
                                    className="flex-1"
                                >
                                    Cancel
                                </CancelButton>
                                <CreateUserButton
                                    type="submit"
                                    disabled={formIsSubmitting || isSubmitting || isSuccess}
                                    size="lg"
                                    className="flex-1 text-white"
                                    asyncState={isSubmitting ? 'loading' : isSuccess ? 'success' : submitError ? 'error' : 'idle'}
                                    errorText={submitError || "Failed to reset password - Please try again"}
                                    mode="reset"
                                >
                                    {buttonText}
                                </CreateUserButton>
                            </div>
                        </form>
                    </CardContent>
                </Card>
            </div>
        )
    }

    return (
        <div className={cn("px-4 sm:px-6 lg:px-6", useSheet ? "pb-4" : "py-4", "space-y-6")}>
            <Card className={cn(
                "w-full max-w-2xl mx-auto text-card-foreground",
                useSheet
                    ? "border-0 shadow-none bg-transparent dark:bg-transparent"
                    : "bg-card dark:bg-zinc-900/90 shadow-lg border-2 border-border/60 dark:border-zinc-800 rounded-lg",
                className
            )}>
                <CardContent className={useSheet ? "p-0" : "p-4"}>
                    {/* General Error Display */}
                    <AnimatePresence>
                        {submitError && (
                            <motion.div
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: "auto" }}
                                exit={{ opacity: 0, height: 0 }}
                                className="mt-0 mb-6 p-4 rounded-lg bg-destructive/10 border border-destructive/20 overflow-hidden"
                            >
                                <p className="text-sm text-destructive font-medium">{submitError}</p>
                            </motion.div>
                        )}
                    </AnimatePresence>

                    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6" noValidate>
                        {/* Personal Information Section */}
                        <Accordion type="multiple" defaultValue={["personal-info"]} className="bg-white/80 dark:bg-zinc-950/40 backdrop-blur-sm rounded-lg border dark:border-zinc-800">
                            <AccordionItem value="personal-info" className="border-b-0">
                                <AccordionTrigger className={cn(
                                    "px-4 py-3 rounded-t-lg hover:no-underline transition-colors",
                                    isEditMode
                                        ? "bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/20 dark:hover:bg-purple-950/40"
                                        : "bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/20 dark:hover:bg-blue-950/40"
                                )}>
                                    <div className="flex items-center gap-3">
                                        <User className={cn(
                                            "h-5 w-5",
                                            isEditMode ? "text-purple-600 dark:text-purple-400" : "text-blue-600 dark:text-blue-400"
                                        )} />
                                        <span className={cn(
                                            "font-medium",
                                            isEditMode ? "text-purple-900 dark:text-purple-200" : "text-blue-900 dark:text-blue-200"
                                        )}>Personal Information</span>
                                    </div>
                                </AccordionTrigger>
                                <AccordionContent className="px-4 pb-4 pt-4 space-y-4">
                                    {/* First Name, Middle Name, and Last Name in same row */}
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 lg:gap-6">
                                        <Controller
                                            name="firstName"
                                            control={control}
                                            render={({ field, fieldState }) => (
                                                <Field data-invalid={fieldState.invalid}>
                                                    <FieldLabel htmlFor="firstName">First Name *</FieldLabel>
                                                    <Input
                                                        id="firstName"
                                                        type="text"
                                                        placeholder="John"
                                                        autoComplete="given-name"
                                                        {...field}
                                                        className={fieldState.invalid ? "border-destructive" : ""}
                                                        onChange={(e) => {
                                                            const value = e.target.value
                                                            if (/^[a-zA-Z. ]*$/.test(value)) {
                                                                field.onChange(value)
                                                            }
                                                        }}
                                                    />
                                                    {fieldState.invalid && fieldState.error && (
                                                        <FieldError errors={[fieldState.error]} className="mt-1" />
                                                    )}
                                                </Field>
                                            )}
                                        />

                                        <Controller
                                            name="middleName"
                                            control={control}
                                            render={({ field, fieldState }) => (
                                                <Field data-invalid={fieldState.invalid}>
                                                    <FieldLabel htmlFor="middleName">Middle Name</FieldLabel>
                                                    <Input
                                                        id="middleName"
                                                        type="text"
                                                        placeholder="Michael"
                                                        autoComplete="additional-name"
                                                        {...field}
                                                        value={field.value || ""}
                                                        className={fieldState.invalid ? "border-destructive" : ""}
                                                        onChange={(e) => {
                                                            const value = e.target.value
                                                            if (/^[a-zA-Z. ]*$/.test(value)) {
                                                                field.onChange(value)
                                                            }
                                                        }}
                                                    />
                                                    {fieldState.invalid && fieldState.error && (
                                                        <FieldError errors={[fieldState.error]} className="mt-1" />
                                                    )}
                                                </Field>
                                            )}
                                        />

                                        <Controller
                                            name="lastName"
                                            control={control}
                                            render={({ field, fieldState }) => (
                                                <Field data-invalid={fieldState.invalid}>
                                                    <FieldLabel htmlFor="lastName">Last Name *</FieldLabel>
                                                    <Input
                                                        id="lastName"
                                                        type="text"
                                                        placeholder="Doe"
                                                        autoComplete="family-name"
                                                        {...field}
                                                        className={fieldState.invalid ? "border-destructive" : ""}
                                                        onChange={(e) => {
                                                            const value = e.target.value
                                                            if (/^[a-zA-Z. ]*$/.test(value)) {
                                                                field.onChange(value)
                                                            }
                                                        }}
                                                    />
                                                    {fieldState.invalid && fieldState.error && (
                                                        <FieldError errors={[fieldState.error]} className="mt-1" />
                                                    )}
                                                </Field>
                                            )}
                                        />
                                    </div>

                                    {/* Mobile, Sex, and Date of Birth in same row */}
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 lg:gap-6">
                                        <Controller
                                            name="mobileNo"
                                            control={control}
                                            render={({ field, fieldState }) => (
                                                <Field data-invalid={fieldState.invalid}>
                                                    <FieldLabel htmlFor="mobileNo">Mobile Number *</FieldLabel>
                                                    <Input
                                                        id="mobileNo"
                                                        type="tel"
                                                        inputMode="tel"
                                                        placeholder="1234567890"
                                                        autoComplete="tel"
                                                        {...field}
                                                        value={field.value || ""}
                                                        className={fieldState.invalid ? "border-destructive" : ""}
                                                        onChange={(e) => {
                                                            const value = e.target.value
                                                            if (/^\d*$/.test(value) && value.length <= 10) {
                                                                field.onChange(value)
                                                            }
                                                        }}
                                                    />
                                                    {fieldState.invalid && fieldState.error && (
                                                        // Only show error if length is 10 (full length but invalid?) or form is submitted
                                                        // Suppress error while typing (length < 10) unless submitted
                                                        (field.value?.length === 10 || form.formState.isSubmitted) && (
                                                            <FieldError errors={[fieldState.error]} className="mt-1" />
                                                        )
                                                    )}
                                                </Field>
                                            )}
                                        />

                                        <Controller
                                            name="sex"
                                            control={control}
                                            render={({ field, fieldState }) => (
                                                <Field data-invalid={fieldState.invalid}>
                                                    <FieldLabel htmlFor="sex">Sex *</FieldLabel>
                                                    <Select value={field.value || ""} onValueChange={field.onChange}>
                                                        <SelectTrigger className={fieldState.invalid ? "border-destructive" : ""}>
                                                            <SelectValue placeholder="Select Gender" />
                                                        </SelectTrigger>
                                                        <SelectContent>
                                                            <SelectItem value="male">Male</SelectItem>
                                                            <SelectItem value="female">Female</SelectItem>
                                                        </SelectContent>
                                                    </Select>
                                                    {fieldState.invalid && fieldState.error && (
                                                        <FieldError errors={[fieldState.error]} className="mt-1" />
                                                    )}
                                                </Field>
                                            )}
                                        />

                                        <Controller
                                            name="dateOfBirth"
                                            control={control}
                                            render={({ field, fieldState }) => {
                                                // Convert YYYY-MM-DD to dd/mm/yyyy for Calendar28 display
                                                const displayValue = field.value && field.value.includes('-')
                                                    ? (() => {
                                                        const [year, month, day] = field.value.split('-')
                                                        return `${day}/${month}/${year}`
                                                    })()
                                                    : field.value || ""

                                                return (
                                                    <Field data-invalid={fieldState.invalid}>
                                                        <FieldLabel htmlFor="dateOfBirth">Date of Birth *</FieldLabel>
                                                        <div className="relative">
                                                            <Calendar28
                                                                id="dateOfBirth"
                                                                value={displayValue}
                                                                onChange={(value) => {
                                                                    // Convert dd/mm/yyyy to YYYY-MM-DD for form
                                                                    if (value) {
                                                                        const [day, month, year] = value.split('/')
                                                                        if (day && month && year) {
                                                                            field.onChange(`${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`)
                                                                        }
                                                                    } else {
                                                                        field.onChange("")
                                                                    }
                                                                }}
                                                                label=""
                                                                className={fieldState.invalid ? "border-destructive" : ""}
                                                                removeSpacing={true}
                                                                minAge={13}
                                                                maxAge={120}
                                                                asOnDate={currentDate}
                                                                defaultAge={18}
                                                            />
                                                        </div>
                                                        {fieldState.invalid && fieldState.error && (
                                                            <FieldError errors={[fieldState.error]} className="mt-1" />
                                                        )}
                                                    </Field>
                                                )
                                            }}
                                        />
                                    </div>
                                </AccordionContent>
                            </AccordionItem>
                        </Accordion>

                        {/* Account Credentials Section - Only show in create mode */}
                        {!isEditMode && (
                            <Accordion type="multiple" defaultValue={["account-credentials"]} className="bg-white/80 dark:bg-zinc-950/40 backdrop-blur-sm rounded-lg border dark:border-zinc-800">
                                <AccordionItem value="account-credentials" className="border-b-0">
                                    <AccordionTrigger className={cn(
                                        "px-4 py-3 rounded-t-lg hover:no-underline transition-colors",
                                        isEditMode
                                            ? "bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/20 dark:hover:bg-purple-950/40"
                                            : "bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/20 dark:hover:bg-blue-950/40"
                                    )}>
                                        <div className="flex items-center gap-3">
                                            <Mail className={cn(
                                                "h-5 w-5",
                                                isEditMode ? "text-purple-600 dark:text-purple-400" : "text-blue-600 dark:text-blue-400"
                                            )} />
                                            <span className={cn(
                                                "font-medium",
                                                isEditMode ? "text-purple-900 dark:text-purple-200" : "text-blue-900 dark:text-blue-200"
                                            )}>Account Credentials</span>
                                        </div>
                                    </AccordionTrigger>
                                    <AccordionContent className="px-4 pb-4 pt-4 space-y-4">
                                        {/* Email Address and Joining Date in same row */}
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-6">
                                            <Controller
                                                name="email"
                                                control={control}
                                                render={({ field, fieldState }) => (
                                                    <Field data-invalid={fieldState.invalid}>
                                                        <FieldLabel htmlFor="email">Email Address (Optional)</FieldLabel>
                                                        <div className="relative">
                                                            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4" />
                                                            <Input
                                                                id="email"
                                                                type="email"
                                                                inputMode="email"
                                                                placeholder="user@example.com"
                                                                className={cn("pl-10", fieldState.invalid && "border-destructive")}
                                                                autoComplete="new-email"
                                                                data-form-type="other"
                                                                {...field}
                                                                value={field.value || ""}
                                                            />
                                                        </div>
                                                        {fieldState.invalid && fieldState.error && (
                                                            <FieldError errors={[fieldState.error]} className="mt-1" />
                                                        )}
                                                    </Field>
                                                )}
                                            />

                                            <Controller
                                                name="joiningDate"
                                                control={control}
                                                render={({ field, fieldState }) => {
                                                    const displayValue = field.value && field.value.includes('-')
                                                        ? (() => {
                                                            const [year, month, day] = field.value.split('-')
                                                            return `${day}/${month}/${year}`
                                                        })()
                                                        : field.value || ""

                                                    return (
                                                        <Field data-invalid={fieldState.invalid}>
                                                            <FieldLabel htmlFor="joiningDate">Joining Date (Optional)</FieldLabel>
                                                            <div className="relative">
                                                                <Calendar28
                                                                    id="joiningDate"
                                                                    value={displayValue}
                                                                    onChange={(value) => {
                                                                        if (value) {
                                                                            const [day, month, year] = value.split('/')
                                                                            if (day && month && year) {
                                                                                field.onChange(`${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`)
                                                                            }
                                                                        } else {
                                                                            field.onChange("")
                                                                        }
                                                                    }}
                                                                    label=""
                                                                    className={fieldState.invalid ? "border-destructive" : ""}
                                                                    removeSpacing={true}
                                                                    asOnDate={currentDate}
                                                                    defaultAge={0}
                                                                    endMonth={currentDate ? new Date(currentDate.getFullYear() + 1, 11) : undefined}
                                                                />
                                                            </div>
                                                            <p className="text-[11px] text-muted-foreground mt-1">
                                                                Pre-joining days (incl. holidays &amp; offs) are excluded from salary.
                                                            </p>
                                                            {fieldState.invalid && fieldState.error && (
                                                                <FieldError errors={[fieldState.error]} className="mt-1" />
                                                            )}
                                                        </Field>
                                                    )
                                                }}
                                            />
                                        </div>

                                        <div className="rounded-lg border border-blue-200/70 dark:border-blue-900/40 bg-blue-50/70 dark:bg-blue-950/20 px-3.5 py-2.5 flex items-start gap-2.5">
                                            <Lock className="h-4 w-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
                                            <p className="text-xs text-blue-900 dark:text-blue-200 leading-relaxed">
                                                Default temporary password <span className="font-mono font-semibold">{DEFAULT_USER_PASSWORD}</span> will be assigned. The user must set a new personal password on first login before accessing their dashboard.
                                            </p>
                                        </div>
                                    </AccordionContent>
                                </AccordionItem>
                            </Accordion>
                        )}

                        {/* Email & Joining Date section for edit mode */}
                        {isEditMode && (
                            <Accordion type="multiple" defaultValue={["account-credentials"]} className="bg-white/80 dark:bg-zinc-950/40 backdrop-blur-sm rounded-lg border dark:border-zinc-800">
                                <AccordionItem value="account-credentials" className="border-b-0">
                                    <AccordionTrigger className={cn(
                                        "px-4 py-3 rounded-t-lg hover:no-underline transition-colors",
                                        isEditMode
                                            ? "bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/20 dark:hover:bg-purple-950/40"
                                            : "bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/20 dark:hover:bg-blue-950/40"
                                    )}>
                                        <div className="flex items-center gap-3">
                                            <Mail className={cn(
                                                "h-5 w-5",
                                                isEditMode ? "text-purple-600 dark:text-purple-400" : "text-blue-600 dark:text-blue-400"
                                            )} />
                                            <span className={cn(
                                                "font-medium",
                                                isEditMode ? "text-purple-900 dark:text-purple-200" : "text-blue-900 dark:text-blue-200"
                                            )}>Email Address</span>
                                        </div>
                                    </AccordionTrigger>
                                    <AccordionContent className="px-4 pb-4 pt-4 space-y-4">
                                        <div className={cn("grid grid-cols-1 gap-4 lg:gap-6", !isProfileMode && "md:grid-cols-2")}>
                                            <Controller
                                                name="email"
                                                control={control}
                                                render={({ field, fieldState }) => (
                                                    <Field data-invalid={fieldState.invalid}>
                                                        <FieldLabel htmlFor="email">Email Address (Optional)</FieldLabel>
                                                        <div className="relative">
                                                            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground h-4 w-4" />
                                                            <Input
                                                                id="email"
                                                                type="email"
                                                                inputMode="email"
                                                                placeholder="user@example.com"
                                                                className={cn("pl-10", fieldState.invalid && "border-destructive")}
                                                                autoComplete="email"
                                                                data-form-type="other"
                                                                {...field}
                                                                value={field.value || ""}
                                                            />
                                                        </div>
                                                        {fieldState.invalid && fieldState.error && (
                                                            <FieldError errors={[fieldState.error]} className="mt-1" />
                                                        )}
                                                    </Field>
                                                )}
                                            />

                                            {!isProfileMode && (
                                                <Controller
                                                    name="joiningDate"
                                                    control={control}
                                                    render={({ field, fieldState }) => {
                                                        const displayValue = field.value && field.value.includes('-')
                                                            ? (() => {
                                                                const [year, month, day] = field.value.split('-')
                                                                return `${day}/${month}/${year}`
                                                            })()
                                                            : field.value || ""

                                                        return (
                                                            <Field data-invalid={fieldState.invalid}>
                                                                <FieldLabel htmlFor="joiningDate">Joining Date (Optional)</FieldLabel>
                                                                <div className="relative">
                                                                    <Calendar28
                                                                        id="joiningDate"
                                                                        value={displayValue}
                                                                        onChange={(value) => {
                                                                            if (value) {
                                                                                const [day, month, year] = value.split('/')
                                                                                if (day && month && year) {
                                                                                    field.onChange(`${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`)
                                                                                }
                                                                            } else {
                                                                                field.onChange("")
                                                                            }
                                                                        }}
                                                                        label=""
                                                                        className={fieldState.invalid ? "border-destructive" : ""}
                                                                        removeSpacing={true}
                                                                        asOnDate={currentDate}
                                                                        defaultAge={0}
                                                                        endMonth={currentDate ? new Date(currentDate.getFullYear() + 1, 11) : undefined}
                                                                    />
                                                                </div>
                                                                <p className="text-[11px] text-muted-foreground mt-1">
                                                                    Pre-joining days (incl. holidays &amp; offs) are excluded from salary.
                                                                </p>
                                                                {fieldState.invalid && fieldState.error && (
                                                                    <FieldError errors={[fieldState.error]} className="mt-1" />
                                                                )}
                                                            </Field>
                                                        )
                                                    }}
                                                />
                                            )}
                                        </div>
                                    </AccordionContent>
                                </AccordionItem>
                            </Accordion>
                        )}

                        {/* Access & Permissions Section - Hide in Profile Mode */}
                        {!isProfileMode && (
                            <Accordion type="multiple" defaultValue={["access-permissions"]} className="bg-white/80 dark:bg-zinc-950/40 backdrop-blur-sm rounded-lg border dark:border-zinc-800">
                                <AccordionItem value="access-permissions" className="border-b-0">
                                    <AccordionTrigger className={cn(
                                        "px-4 py-3 rounded-t-lg hover:no-underline transition-colors",
                                        isEditMode
                                            ? "bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/20 dark:hover:bg-purple-950/40"
                                            : "bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/20 dark:hover:bg-blue-950/40"
                                    )}>
                                        <div className="flex items-center gap-3">
                                            <Shield className={cn(
                                                "h-5 w-5",
                                                isEditMode ? "text-purple-600 dark:text-purple-400" : "text-blue-600 dark:text-blue-400"
                                            )} />
                                            <span className={cn(
                                                "font-medium",
                                                isEditMode ? "text-purple-900 dark:text-purple-200" : "text-blue-900 dark:text-blue-200"
                                            )}>Access & Permissions</span>
                                        </div>
                                    </AccordionTrigger>
                                    <AccordionContent className="px-4 pb-4 pt-4 space-y-4">
                                        {/* Row 1: Department and Designation */}
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-6">
                                            <Controller
                                                name="departmentId"
                                                control={control}
                                                render={({ field, fieldState }) => (
                                                    <Field data-invalid={fieldState.invalid}>
                                                        <FieldLabel htmlFor="departmentId">Department</FieldLabel>
                                                        <Select
                                                            value={field.value || "none"}
                                                            onValueChange={(val) => {
                                                                const actualVal = val === "none" ? null : val
                                                                field.onChange(actualVal)
                                                                // Clear designation if it doesn't belong to the newly selected department
                                                                if (actualVal && values.designationId) {
                                                                    const currentDesig = designations?.find(d => d.id === values.designationId)
                                                                    if (currentDesig && currentDesig.department_id && currentDesig.department_id !== actualVal) {
                                                                        form.setValue('designationId', null)
                                                                    }
                                                                }
                                                            }}
                                                        >
                                                            <SelectTrigger className={fieldState.invalid ? "border-destructive" : ""}>
                                                                <SelectValue placeholder="Select Department" />
                                                            </SelectTrigger>
                                                            <SelectContent>
                                                                <SelectItem value="none">General / No Department</SelectItem>
                                                                {departments?.map((dept) => (
                                                                    <SelectItem key={dept.id} value={dept.id}>
                                                                        {dept.name}
                                                                    </SelectItem>
                                                                ))}
                                                            </SelectContent>
                                                        </Select>
                                                        {fieldState.invalid && fieldState.error && (
                                                            <FieldError errors={[fieldState.error]} className="mt-1" />
                                                        )}
                                                    </Field>
                                                )}
                                            />

                                            <Controller
                                                name="designationId"
                                                control={control}
                                                render={({ field, fieldState }) => (
                                                    <Field data-invalid={fieldState.invalid}>
                                                        <FieldLabel htmlFor="designationId">Designation</FieldLabel>
                                                        <Select
                                                            value={field.value || ""}
                                                            onValueChange={field.onChange}
                                                            disabled={!values.role}
                                                        >
                                                            <SelectTrigger className={fieldState.invalid ? "border-destructive" : ""}>
                                                                <SelectValue placeholder={!values.role ? "Select Role first" : "Select Designation"} />
                                                            </SelectTrigger>
                                                            <SelectContent>
                                                                {filteredDesignations.map((designation) => (
                                                                    <SelectItem key={designation.id} value={designation.id}>
                                                                        {designation.name}
                                                                    </SelectItem>
                                                                ))}
                                                            </SelectContent>
                                                        </Select>
                                                        <div className="flex gap-2">
                                                            {fieldState.invalid && fieldState.error && (
                                                                <FieldError errors={[fieldState.error]} className="mt-1" />
                                                            )}
                                                            {/* Show message if no designations found for role */}
                                                            {values.role && filteredDesignations.length === 0 && !fieldState.invalid && (
                                                                <p className="text-[0.8rem] text-muted-foreground mt-1">
                                                                    No designations found for {values.role}
                                                                </p>
                                                            )}
                                                        </div>
                                                    </Field>
                                                )}
                                            />
                                        </div>

                                        {/* Row 2: User Role and Biometric Machine ID */}
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-6">
                                            <Controller
                                                name="role"
                                                control={control}
                                                render={({ field, fieldState }) => (
                                                    <Field data-invalid={fieldState.invalid}>
                                                        <FieldLabel htmlFor="role">User Role *</FieldLabel>
                                                        <Select
                                                            value={field.value || ""}
                                                            onValueChange={(val) => {
                                                                field.onChange(val)
                                                                // Clear designation when role changes
                                                                form.setValue('designationId', null)
                                                                // Pre-select all employee modules by default when switching to employee in create mode
                                                                if (val === 'employee' && !isEditMode) {
                                                                    const currentModules = form.getValues('allowedModules')
                                                                    if (!currentModules || currentModules.length === 0) {
                                                                        form.setValue('allowedModules', [...DEFAULT_EMPLOYEE_MODULES])
                                                                    }
                                                                }
                                                            }}
                                                        >
                                                            <SelectTrigger className={fieldState.invalid ? "border-destructive" : ""}>
                                                                <SelectValue placeholder="Select a role" />
                                                            </SelectTrigger>
                                                            <SelectContent>
                                                                <SelectItem value="admin">Admin (Full Control)</SelectItem>
                                                                <SelectItem value="moderator">Moderator (Backoffice Access)</SelectItem>
                                                                <SelectItem value="employee">Employee (Restricted Access)</SelectItem>
                                                            </SelectContent>
                                                        </Select>
                                                        {fieldState.invalid && fieldState.error && (
                                                            <FieldError errors={[fieldState.error]} className="mt-1" />
                                                        )}
                                                    </Field>
                                                )}
                                            />

                                            <Controller
                                                name="biometricDeviceId"
                                                control={control}
                                                render={({ field, fieldState }) => (
                                                    <Field data-invalid={fieldState.invalid}>
                                                        <FieldLabel htmlFor="biometricDeviceId">Biometric Machine ID (Enrollment No.)</FieldLabel>
                                                        <Input
                                                            {...field}
                                                            value={field.value || ""}
                                                            id="biometricDeviceId"
                                                            placeholder="e.g. 1, 2, 80"
                                                            className={`font-mono text-xs ${fieldState.invalid ? "border-destructive" : ""}`}
                                                        />
                                                        <p className="text-[11px] text-muted-foreground mt-1">
                                                            Auto-syncs hardware attendance. Numeric ID configured on the physical biometric machine.
                                                        </p>
                                                        {fieldState.invalid && fieldState.error && (
                                                            <FieldError errors={[fieldState.error]} className="mt-1" />
                                                        )}
                                                    </Field>
                                                )}
                                            />
                                        </div>

                                    </AccordionContent>
                                </AccordionItem>

                                {/* Allowed Modules Section - Only show when role is employee */}
                                {form.watch('role') === 'employee' && (
                                    <AccordionItem value="allowed-modules" className="border-b-0">
                                        <AccordionTrigger className={cn(
                                            "px-4 py-3 rounded-t-lg hover:no-underline transition-colors",
                                            isEditMode
                                                ? "bg-purple-50 hover:bg-purple-100 dark:bg-purple-950/20 dark:hover:bg-purple-950/40"
                                                : "bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/20 dark:hover:bg-blue-950/40"
                                        )}>
                                            <div className="flex items-center gap-3">
                                                <Shield className={cn(
                                                    "h-5 w-5",
                                                    isEditMode ? "text-purple-600 dark:text-purple-400" : "text-blue-600 dark:text-blue-400"
                                                )} />
                                                <span className={cn(
                                                    "font-medium",
                                                    isEditMode ? "text-purple-900 dark:text-purple-200" : "text-blue-900 dark:text-blue-200"
                                                )}>Allowed Modules</span>
                                            </div>
                                        </AccordionTrigger>
                                        <AccordionContent className="px-4 pb-4 pt-4 space-y-4">
                                            <Controller
                                                name="allowedModules"
                                                control={control}
                                                render={({ field }) => {
                                                    const current = field.value || []
                                                    const allSelected = EMPLOYEE_MODULES.every((m) => current.includes(m.id))
                                                    return (
                                                        <div className="space-y-3">
                                                            <div className="flex items-center justify-between">
                                                                <p className="text-xs text-muted-foreground">
                                                                    All modules are enabled by default. Uncheck modules to restrict this employee&apos;s access.
                                                                </p>
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        field.onChange(allSelected ? [] : [...DEFAULT_EMPLOYEE_MODULES])
                                                                    }
                                                                    className="text-xs font-medium text-primary hover:underline shrink-0 ml-3"
                                                                >
                                                                    {allSelected ? "Clear All" : "Select All"}
                                                                </button>
                                                            </div>
                                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                                {EMPLOYEE_MODULES.map((module) => (
                                                                    <div
                                                                        key={module.id}
                                                                        className="flex items-start space-x-2.5 rounded-lg border border-border/60 p-2.5 hover:bg-muted/40 transition-colors"
                                                                    >
                                                                        <Checkbox
                                                                            id={`module-${module.id}`}
                                                                            checked={current.includes(module.id)}
                                                                            className="mt-0.5"
                                                                            onCheckedChange={(checked) => {
                                                                                const isChecked = checked === true
                                                                                const updated = isChecked
                                                                                    ? [...new Set([...current, module.id])]
                                                                                    : current.filter((value) => value !== module.id)
                                                                                field.onChange(updated)
                                                                            }}
                                                                        />
                                                                        <Label
                                                                            htmlFor={`module-${module.id}`}
                                                                            className="flex flex-col gap-0.5 cursor-pointer font-normal"
                                                                        >
                                                                            <span className="text-sm font-medium leading-none">{module.label}</span>
                                                                            <span className="text-[11px] text-muted-foreground leading-snug">{module.description}</span>
                                                                        </Label>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )
                                                }}
                                            />
                                        </AccordionContent>
                                    </AccordionItem>
                                )}
                            </Accordion>
                        )}

                        {/* Submit and Cancel Buttons */}
                        <div className="flex gap-4 pt-6 mt-6 border-t border-border/20">
                            <CancelButton
                                onClick={onCancel}
                                disabled={formIsSubmitting || isSubmitting}
                                size="lg"
                                className="flex-1"
                            >
                                Cancel
                            </CancelButton>
                            <CreateUserButton
                                // onClick={onSubmit} // Removed to prevent double submission (handled by form onSubmit)
                                type="submit"
                                disabled={formIsSubmitting || isSubmitting || isSuccess}
                                size="lg"
                                className="flex-1"
                                asyncState={isSubmitting ? 'loading' : isSuccess ? 'success' : submitError ? 'error' : 'idle'}
                                errorText={submitError || `Failed to ${isDeleteMode ? 'delete' : isEditMode ? 'update' : 'create'} user - Please try again`}
                                mode={isDeleteMode ? 'delete' : isEditMode ? 'edit' : 'create'}
                            >
                                {buttonText}
                            </CreateUserButton>
                        </div>
                    </form>
                </CardContent>
            </Card>
        </div >
    )
})
