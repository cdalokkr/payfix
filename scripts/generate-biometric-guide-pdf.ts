import fs from 'fs';
import path from 'path';
import { createBiometricSetupPdfDocument } from '../lib/utils/biometric-setup-pdf';

async function main() {
    const doc = await createBiometricSetupPdfDocument({
        tenantName: 'NIYAMO Workspace',
        tenantSlug: 'workspace',
        pushServerUrl: 'https://niyamo.auravics.com/api/biometric/sync',
        deviceSerial: 'TIPL596270523057',
        deviceName: 'TimeWatch ATF-305',
        serverLanIp: '192.168.1.25',
        serverPort: 5005,
    });

    const outPath = path.resolve(__dirname, '../sync-agent/NIYAMO-Biometric-Setup-Guide.pdf');
    const arrayBuffer = doc.output('arraybuffer');
    fs.writeFileSync(outPath, Buffer.from(arrayBuffer));
    console.log(`Generated static PDF guide at ${outPath} (${fs.statSync(outPath).size} bytes)`);
}

main().catch((err) => {
    console.error('Failed to generate static PDF guide:', err);
    process.exit(1);
});
