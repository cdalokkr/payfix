import { NextRequest, NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { and, asc, eq, inArray, isNull, ne, or } from 'drizzle-orm';
import { db } from '@/lib/db';
import { profiles } from '@/lib/db/schema';
import { tenantStorage } from '@/lib/tenant/store';
import { requireBiometricStaffContext } from '@/lib/services/biometric-tenant.service';

/**
 * GET /api/biometric/users/export
 * Generates an Excel workbook for uploading mapped employees into TimeWatch / Realand / eSSL devices,
 * reading strictly from the authenticated tenant's schema.
 */
export async function GET(req: NextRequest) {
    try {
        const auth = await requireBiometricStaffContext(req);
        if (!auth.ok) {
            return NextResponse.json({ error: auth.error }, { status: auth.status });
        }

        const userIdFilter = req.nextUrl.searchParams.get('userId')?.trim() || null;
        const newOnly = req.nextUrl.searchParams.get('newOnly') === 'true';

        const staffRows = await tenantStorage.run(auth.context, async () => {
            const whereClause = userIdFilter
                ? eq(profiles.id, userIdFilter)
                : and(
                    inArray(profiles.role, ['employee', 'moderator']),
                    or(isNull(profiles.status), ne(profiles.status, 'deleted'))
                );

            const found = await db.query.profiles.findMany({
                where: whereClause,
                with: {
                    department: { columns: { name: true } },
                    designation: { columns: { name: true } },
                    settings: { columns: { biometric_device_user_id: true } },
                },
                orderBy: [asc(profiles.full_name)],
            });

            return (found as any[])
                .map((p) => ({
                    id: p.id,
                    machineId: p.settings?.biometric_device_user_id?.trim() || '',
                    fullName: (p.full_name || p.email || 'Employee').trim(),
                    email: p.email || '',
                    role: p.role || 'employee',
                    department: p.department?.name || 'General',
                    designation: p.designation?.name || 'Staff',
                }))
                .filter((row) => {
                    if (!row.machineId) return false;
                    if (newOnly) {
                        // Export entries when specifically requested for new uploads
                        return true;
                    }
                    return true;
                })
                .sort((a, b) => Number(a.machineId) - Number(b.machineId) || a.machineId.localeCompare(b.machineId));
        });

        if (staffRows.length === 0) {
            return NextResponse.json(
                { error: 'No staff members with assigned Machine IDs found to export.' },
                { status: 400 }
            );
        }

        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'NIYAMO Biometric Export';
        workbook.created = new Date();

        // Sheet 1: Generic Biometric Machine Upload Format
        const machineSheet = workbook.addWorksheet('Machine_Upload_Format');
        machineSheet.columns = [
            { header: 'User ID', key: 'userId', width: 14 },
            { header: 'Name', key: 'name', width: 28 },
            { header: 'Privilege', key: 'privilege', width: 14 },
            { header: 'Department', key: 'department', width: 22 },
            { header: 'Designation', key: 'designation', width: 22 },
            { header: 'Email', key: 'email', width: 28 },
            { header: 'Enabled', key: 'enabled', width: 10 },
        ];

        machineSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
        machineSheet.getRow(1).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF0F766E' },
        };

        for (const row of staffRows) {
            machineSheet.addRow({
                userId: row.machineId,
                name: row.fullName.slice(0, 24),
                privilege: row.role === 'moderator' || row.role === 'admin' ? 'Admin' : 'User',
                department: row.department,
                designation: row.designation,
                email: row.email,
                enabled: 'Yes',
            });
        }

        // Sheet 2: TimeWatch iAS Software Format
        const iasSheet = workbook.addWorksheet('TimeWatch_iAS_Format');
        iasSheet.columns = [
            { header: 'EnrollNo', key: 'enrollNo', width: 14 },
            { header: 'EmpCode', key: 'empCode', width: 16 },
            { header: 'EmpName', key: 'empName', width: 28 },
            { header: 'Department', key: 'department', width: 22 },
            { header: 'CardNo', key: 'cardNo', width: 14 },
            { header: 'Authority', key: 'authority', width: 14 },
            { header: 'Workspace', key: 'workspace', width: 24 },
        ];

        iasSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
        iasSheet.getRow(1).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF1D4ED8' },
        };

        for (const row of staffRows) {
            iasSheet.addRow({
                enrollNo: row.machineId,
                empCode: row.machineId,
                empName: row.fullName.slice(0, 24),
                department: row.department,
                cardNo: '',
                authority: row.role === 'moderator' || row.role === 'admin' ? '1' : '0',
                workspace: auth.tenantRecord.company_name,
            });
        }

        const buffer = await workbook.xlsx.writeBuffer();
        const filename = `NIYAMO_Biometric_${auth.tenantRecord.slug}_${new Date().toISOString().slice(0, 10)}.xlsx`;

        return new NextResponse(Buffer.from(buffer), {
            status: 200,
            headers: {
                'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'Content-Disposition': `attachment; filename="${filename}"`,
                'Cache-Control': 'no-store',
            },
        });
    } catch (error: any) {
        console.error('[BiometricUsersExport GET] Error:', error);
        return NextResponse.json({ error: error.message || 'Failed to export biometric user sheet' }, { status: 500 });
    }
}
