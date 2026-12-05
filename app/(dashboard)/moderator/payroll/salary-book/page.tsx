import { DashboardPageLayout } from "@/components/dashboard/dashboard-page-layout"
import { ErrorBoundary } from "@/components/ui/error-boundary"
import { SalaryBookManagement } from "@/features/attendance/SalaryBookManagement"

export default function ModeratorSalaryBookPage() {
    return (
        <div className="min-h-screen bg-background">
            <DashboardPageLayout
                heading="Salary Book"
                description="Staff-wise bank passbook ledger for advances, monthly salaries, deductions, recoveries, and due balance"
            >
                <ErrorBoundary level="section">
                    <SalaryBookManagement />
                </ErrorBoundary>
            </DashboardPageLayout>
        </div>
    )
}
