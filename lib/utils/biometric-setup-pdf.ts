export interface BiometricSetupPdfOptions {
    tenantName?: string;
    tenantSlug?: string;
    pushServerUrl?: string;
    apiKey?: string;
    deviceSerial?: string;
    deviceName?: string;
    serverLanIp?: string;
    serverPort?: number;
}

const DEFAULT_SYNC_URL = 'https://niyamo.auravics.com/api/biometric/sync';

/**
 * Builds the printable NIYAMO Biometric Local Server PC Setup & Troubleshooting PDF.
 * Works both in the browser (Admin UI button) and in Node.js (static offline manual build).
 */
export async function createBiometricSetupPdfDocument(options: BiometricSetupPdfOptions = {}) {
    const [{ default: JsPdfDefault, jsPDF: JsPdfNamed }, { default: autoTable }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable'),
    ]);
    const JsPDF = JsPdfNamed || JsPdfDefault;

    const doc = new JsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 14;
    const contentWidth = pageWidth - margin * 2;

    const tenantName = options.tenantName?.trim() || 'Your NIYAMO Workspace';
    const tenantSlug = options.tenantSlug?.trim() || '<workspace-slug>';
    const syncUrl = options.pushServerUrl?.trim() || DEFAULT_SYNC_URL;
    const apiKeyDisplay = options.apiKey?.trim()
        ? options.apiKey.trim()
        : '<Download config.env from Admin -> Biometric Devices>';
    const deviceSerial = options.deviceSerial?.trim() || 'TIPL596270523057';
    const deviceName = options.deviceName?.trim() || 'TimeWatch ATF-305';
    const serverLanIp = options.serverLanIp?.trim() || '192.168.1.25';
    const serverPort = options.serverPort || 5005;

    let y = 16;

    const ensureSpace = (neededMm: number) => {
        if (y + neededMm > pageHeight - 16) {
            doc.addPage();
            y = 16;
        }
    };

    const addSectionHeading = (title: string) => {
        ensureSpace(14);
        doc.setFillColor(15, 118, 110); // Teal-700
        doc.rect(margin, y, 2.5, 6, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(15, 23, 42);
        doc.text(title, margin + 5, y + 4.8);
        y += 9;
    };

    const addParagraph = (text: string, fontSize = 9.2, color: [number, number, number] = [51, 65, 85]) => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(fontSize);
        doc.setTextColor(...color);
        const lines = doc.splitTextToSize(text, contentWidth);
        ensureSpace(lines.length * 4.5 + 3);
        doc.text(lines, margin, y);
        y += lines.length * 4.4 + 2.5;
    };

    // Cover / Title Header Banner
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 34, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(255, 255, 255);
    doc.text('NIYAMO Cloud Attendance - Biometric Setup Guide', margin, 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(148, 163, 184);
    doc.text('Local Windows Server PC Cloud Bridge + TimeWatch ATF-305 + Troubleshooting Manual', margin, 21);
    doc.setFontSize(8.5);
    doc.text(`Generated: ${new Date().toLocaleDateString('en-IN')} | Workspace: ${tenantName} (${tenantSlug}) | Zero Cloud VM Cost`, margin, 28);
    y = 42;

    // Architecture & Tenant Isolation Note
    doc.setFillColor(240, 253, 250);
    doc.setDrawColor(13, 148, 136);
    doc.roundedRect(margin, y, contentWidth, 21, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 118, 110);
    doc.text('Architecture & Strict Single-Tenant Isolation Guarantee', margin + 4, y + 6);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    const isoLines = doc.splitTextToSize(
        'Flow: Biometric Machine (LAN Mode) -> Office Windows Server PC (TCP 5005) -> HTTPS POST -> NIYAMO Cloud. ' +
        'Each physical serial number is exclusively locked 1:1 to a single tenant schema using your Workspace API Key. Punches from this machine never write to any other workspace.',
        contentWidth - 8
    );
    doc.text(isoLines, margin + 4, y + 11.5);
    y += 26;

    // Workspace Summary Table
    addSectionHeading('1. Workspace & Bridge Configuration Summary');
    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        head: [['Parameter', 'Configured Value', 'Notes']],
        body: [
            ['Target Workspace', `${tenantName} (${tenantSlug})`, 'Isolated attendance schema only'],
            ['NIYAMO Cloud Sync URL', syncUrl, 'HTTPS endpoint receiving real-time punches'],
            ['Workspace API Key', apiKeyDisplay, 'Keep private; pasted into sync-agent/config.env'],
            ['Device Model / Label', deviceName, 'Physical biometric terminal'],
            ['Device Serial Number', deviceSerial, 'Must match hardware sticker & /admin/devices'],
            ['Local Server PC IP & Port', `${serverLanIp} : TCP ${serverPort}`, 'Windows PC running 1-click bridge service'],
        ],
        styles: { fontSize: 8.2, cellPadding: 2.3 },
        headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold' },
        columnStyles: { 0: { fontStyle: 'bold', cellWidth: 42 }, 1: { cellWidth: 68 } },
    });
    y = (doc as any).lastAutoTable.finalY + 8;

    // Part 2: Biometric Machine Menu Configuration
    addSectionHeading('2. Physical Machine Settings (TimeWatch ATF-305 -> Menu -> Network)');
    addParagraph('On your biometric terminal keypad, press MENU -> Network (or Comm Settings) and verify every field matches the table below:');
    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        head: [['Menu Item', 'Required Value', 'Why It Matters']],
        body: [
            ['1. Mode', 'LAN', 'Enables editable ServerIP on ATF-305 (WAN mode hides/locks LAN push)'],
            ['2. Device No.', '1', 'Standard terminal node number on local LAN'],
            ['3. ETH (Machine IP)', '192.168.1.101 (Static LAN IP)', 'Must be in the same subnet as your office Server PC'],
            ['4. Wi-Fi', 'No', 'Use wired Ethernet LAN for zero packet drops'],
            ['5. Port No.', String(serverPort), 'Device communication port'],
            ['7. ServerIP', serverLanIp, 'LAN IPv4 address of your office Windows Server PC (run ipconfig to confirm)'],
            ['8. ServerPort', String(serverPort), 'Must match LISTENER_PORT in sync-agent/config.env'],
            ['9. Realtime Re', 'Yes', 'Mandatory so punches push immediately in real time'],
        ],
        styles: { fontSize: 8.2, cellPadding: 2.2 },
        headStyles: { fillColor: [15, 118, 110], textColor: 255, fontStyle: 'bold' },
        columnStyles: { 0: { fontStyle: 'bold', cellWidth: 34 }, 1: { fontStyle: 'bold', cellWidth: 50 } },
    });
    y = (doc as any).lastAutoTable.finalY + 8;

    // Part 3: Cloud Dashboard Setup
    addSectionHeading('3. NIYAMO Cloud Dashboard Preparation (/admin/devices)');
    addParagraph(
        'Step 3.1: Sign into NIYAMO Cloud as Admin/Moderator under your target workspace URL and open Admin -> Biometric Devices.\n' +
        `Step 3.2: Click "Register New Machine" and enter Name, exact Serial Number (${deviceSerial}), and LAN IP (${serverLanIp} subnet).\n` +
        'Step 3.3: Scroll to "User Biometric Mapping" and click "Auto-Assign IDs" (or edit Machine IDs manually so each user matches their terminal EnrollNo).\n' +
        'Step 3.4: Click "Download config.env" from the top credential card and save it inside the sync-agent folder on the office Windows Server PC.'
    );

    // Part 4: One-Click Windows Installer
    addSectionHeading('4. One-Click Server PC Installation (Windows)');
    addParagraph(
        'Prerequisite: Install Node.js LTS (https://nodejs.org) once on the office Windows Server PC if not already present.\n\n' +
        'Step 4.1: Copy/extract the sync-agent folder onto the office Windows Server PC (e.g., C:\\NIYAMO\\sync-agent or D:\\payfix\\sync-agent).\n' +
        'Step 4.2: Place your downloaded config.env inside the sync-agent folder (alongside OneClick-Setup-NIYAMO-Sync.bat).\n' +
        'Step 4.3: Double-click "OneClick-Setup-NIYAMO-Sync.bat" and click "Yes" on the Windows UAC Administrator prompt.\n' +
        'Step 4.4: The installer automatically verifies Node.js, installs bridge dependencies, runs a live HTTPS --heartbeat test against your single tenant, opens Windows Firewall TCP 5005, detects C:\\iAS\\AxInterop.RealSvrOcxTcpLib.dll (if TimeWatch iAS is present) or uses the Universal Node listener, and registers the auto-start Windows Task "NIYAMO-Biometric-Sync".'
    );

    // Part 5: Verification Checklist
    addSectionHeading('5. Go-Live Verification Checklist');
    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        head: [['Check', 'How to Verify', 'Expected Result']],
        body: [
            ['1. Installer Heartbeat', 'Watch installer step [4/6] console output', '[NIYAMO-HEARTBEAT] OK -> Workspace matches your company name'],
            ['2. Port 5005 Listening', 'Run: netstat -ano | findstr :5005', 'Shows LISTENING on 0.0.0.0:5005'],
            ['3. Cloud Dashboard Ping', 'Click "Ping" on device row in /admin/devices', 'Online via Local Server PC Cloud Bridge (last heartbeat just now)'],
            ['4. Live Punch Test', 'Punch finger/face on machine for a mapped user', 'timewatch-live.log shows Synced; employee attendance updates in target workspace only'],
            ['5. Uninstall (if needed)', 'Double-click Uninstall-NIYAMO-Sync.bat', 'Removes Scheduled Task & firewall rule cleanly'],
        ],
        styles: { fontSize: 8.2, cellPadding: 2.2 },
        headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
        columnStyles: { 0: { fontStyle: 'bold', cellWidth: 36 } },
    });
    y = (doc as any).lastAutoTable.finalY + 8;

    // Part 6: Troubleshooting Matrix
    addSectionHeading('6. Troubleshooting Matrix & Recovery Steps');
    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        head: [['Symptom / Error', 'Root Cause', 'Exact Resolution']],
        body: [
            [
                'Punch registers on machine, nothing in NIYAMO Cloud',
                'Wrong ServerIP, Firewall block, or Realtime Re = No',
                'Verify Server PC IPv4 via ipconfig matches Menu->Network->ServerIP; ensure Realtime Re=Yes; re-run OneClick-Setup-NIYAMO-Sync.bat to re-open TCP 5005.',
            ],
            [
                'HTTP 401 Unauthorized / expired workspace key',
                'BIOMETRIC_API_KEY in config.env wrong or subscription paused',
                'Click "Download config.env" from your active workspace /admin/devices page, replace sync-agent\\config.env, and restart Scheduled Task.',
            ],
            [
                'HTTP 403 Unregistered device for workspace',
                'DEVICE_SERIAL not registered in this tenant (or disabled)',
                'Ensure exact Serial Number in sync-agent\\config.env matches /admin/devices for THIS workspace and status is not Disabled.',
            ],
            [
                'HTTP 409 Conflict when adding machine',
                '1:1 device isolation prevents sharing one serial across tenants',
                'Delete the serial number from the old tenant workspace first, then register it in the new tenant.',
            ],
            [
                'Punch appears in Unmapped IDs banner; no attendance row',
                'Hardware Enroll ID not linked to an employee profile',
                'Open User Biometric Mapping on /admin/devices and assign the exact Machine ID shown in the amber unmapped banner.',
            ],
            [
                'Port 5005 busy / iAS desktop conflict',
                'Another TimeWatch/iAS process already bound TCP 5005',
                'Close TimeWatch iAS desktop server monitor (port 5005), run netstat -ano | findstr :5005, then restart task NIYAMO-Biometric-Sync.',
            ],
            [
                'Internet outage at office',
                'PC temporarily offline from NIYAMO Cloud',
                'Bridge stores punches inside key-scoped sync-agent\\offline-queue.json and auto-flushes every 5 minutes once internet returns.',
            ],
            [
                'Device clock off / Drift Flagged remark',
                'Terminal date/time or timezone drifted',
                'Set terminal date/time to IST (+05:30). Punches >12h skewed are auto-adjusted to accurate server/PC time and flagged in logs.',
            ],
            [
                'Machine shows Offline after Windows Server reboot',
                'Scheduled Task did not run or Service stopped',
                'Run "schtasks /query /tn NIYAMO-Biometric-Sync" as Admin, or start it via "schtasks /run /tn NIYAMO-Biometric-Sync".',
            ],
        ],
        styles: { fontSize: 7.9, cellPadding: 2.2 },
        headStyles: { fillColor: [153, 27, 27], textColor: 255, fontStyle: 'bold' },
        columnStyles: { 0: { fontStyle: 'bold', cellWidth: 42 }, 1: { cellWidth: 44 } },
    });

    // Add page footers on all pages
    const pageCount = doc.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text(
            `NIYAMO Biometric Setup & Troubleshooting Manual • Strict Single-Tenant Architecture • Page ${i} of ${pageCount}`,
            margin,
            pageHeight - 8
        );
    }

    return doc;
}

/**
 * Generates and triggers browser file download of the personalized PDF manual.
 */
export async function downloadBiometricSetupPdf(options: BiometricSetupPdfOptions = {}) {
    const doc = await createBiometricSetupPdfDocument(options);
    const safeSlug = (options.tenantSlug || 'workspace').replace(/[^a-z0-9-_]/gi, '-').toLowerCase();
    doc.save(`NIYAMO-Biometric-Setup-Guide-${safeSlug}.pdf`);
}
