'use strict';

const net = require('net');
const http = require('http');
const path = require('path');
const fs = require('fs');
const {
    loadSyncConfig,
    readQueueFile,
    sendHeartbeat,
    flushOfflineQueue,
    syncPunch,
} = require('./sync-punch');

const LOG_FILE = path.resolve(__dirname, 'timewatch-live.log');
const HEARTBEAT_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
const DEBOUNCE_SECONDS = 10;

const lastPunchByUser = new Map();

function logLive(msg) {
    const ts = new Date().toLocaleTimeString('en-IN', { hour12: false });
    const line = `[${ts}] ${msg}`;
    console.log(line);
    try {
        fs.appendFileSync(LOG_FILE, line + '\n');
    } catch {
        // Ignore non-fatal log write errors
    }
}

try {
    fs.writeFileSync(LOG_FILE, `=== NIYAMO NODE BIOMETRIC BRIDGE STARTED AT ${new Date().toISOString()} ===\n`);
} catch {
    // Ignore
}

const config = loadSyncConfig();

function cleanUserId(raw) {
    if (!raw) return '';
    const trimmed = String(raw).trim();
    const asNum = parseInt(trimmed, 10);
    return !Number.isNaN(asNum) ? String(asNum) : trimmed;
}

function parseFkWebTimestamp(ioTime) {
    if (!ioTime || ioTime.length < 14) return new Date().toISOString();
    const y = ioTime.slice(0, 4);
    const m = ioTime.slice(4, 6);
    const d = ioTime.slice(6, 8);
    const h = ioTime.slice(8, 10);
    const mi = ioTime.slice(10, 12);
    const s = ioTime.slice(12, 14);
    return `${y}-${m}-${d}T${h}:${mi}:${s}+05:30`;
}

function parseXmlField(str, tag) {
    const regex = new RegExp(`<${tag}>([^<]*)</${tag}>`, 'i');
    const match = str.match(regex);
    return match ? match[1].trim() : '';
}

function isDebounced(userId) {
    const now = Date.now();
    const prev = lastPunchByUser.get(userId);
    if (prev && (now - prev) / 1000 < DEBOUNCE_SECONDS) {
        return true;
    }
    lastPunchByUser.set(userId, now);
    return false;
}

async function forwardPunch({ userId, timestamp, punchType, deviceSerial }) {
    if (!userId) return;
    if (isDebounced(userId)) {
        logLive(`[DEBOUNCE] Duplicate punch ignored for User #${userId}`);
        return;
    }

    const effectiveSerial = (deviceSerial && deviceSerial !== '1' ? deviceSerial : '') || config.deviceSerial;
    logLive(`[PUNCH] Forwarding User #${userId} (SN: ${effectiveSerial || 'unset'}, Type: ${punchType}) -> ${config.cloudApiUrl}`);

    try {
        const res = await syncPunch({
            userId,
            timestamp,
            punchType,
            deviceSerial: effectiveSerial,
        });
        if (res.ok) {
            logLive(`[OK] Attendance pushed strictly to configured tenant cloud.`);
        } else {
            logLive(`[WARN] Cloud sync deferred/rejected: ${res.error}`);
        }
    } catch (err) {
        logLive(`[ERROR] Failed to forward punch: ${err.message}`);
    }
}

function handleConnection(socket, port) {
    const remote = `${socket.remoteAddress || 'unknown'}:${socket.remotePort || 0}`;
    let buffer = Buffer.alloc(0);

    socket.on('data', async (chunk) => {
        buffer = Buffer.concat([buffer, chunk]);
        const text = buffer.toString('utf8');

        // Health / status check via HTTP GET /health
        if (text.startsWith('GET /health')) {
            const payload = JSON.stringify({
                status: 'ok',
                mode: 'node-bridge',
                cloudApiUrl: config.cloudApiUrl,
                deviceSerial: config.deviceSerial || null,
                apiKeyConfigured: Boolean(config.apiKey),
                queuedPunches: readQueueFile().length,
                uptimeSec: Math.round(process.uptime()),
            });
            socket.write(
                `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(payload)}\r\nConnection: close\r\n\r\n${payload}`
            );
            socket.end();
            return;
        }

        // 1. HTTP-framed biometric requests (FKWeb / ADMS)
        if (text.includes('\r\n\r\n')) {
            const [headerPart, ...bodyParts] = text.split('\r\n\r\n');
            const bodyPart = bodyParts.join('\r\n\r\n');
            const lines = headerPart.split('\r\n');
            const requestLine = lines[0];

            const headers = {};
            for (let i = 1; i < lines.length; i++) {
                const colonIdx = lines[i].indexOf(':');
                if (colonIdx > 0) {
                    headers[lines[i].slice(0, colonIdx).trim().toLowerCase()] = lines[i].slice(colonIdx + 1).trim();
                }
            }

            const contentLength = parseInt(headers['content-length'] || '0', 10);
            if (Buffer.byteLength(bodyPart) < contentLength) {
                return;
            }

            const requestCode = headers['request_code'] || '';
            const devId = headers['dev_id'] || config.deviceSerial;
            const transId = headers['trans_id'] || '1';

            let parsedBody = null;
            if (bodyPart.includes('{')) {
                try {
                    const start = bodyPart.indexOf('{');
                    const end = bodyPart.lastIndexOf('}');
                    parsedBody = JSON.parse(bodyPart.slice(start, end + 1));
                } catch {
                    // Non-JSON payload
                }
            }

            // ZKTeco / eSSL ADMS format
            if (requestLine.includes('/iclock/cdata') || requestLine.includes('/iclock/getrequest')) {
                if (bodyPart && bodyPart.length > 0) {
                    const punchLines = bodyPart.split('\n');
                    for (const pl of punchLines) {
                        const parts = pl.trim().split('\t');
                        if (parts.length >= 2) {
                            const uId = cleanUserId(parts[0]);
                            const pTime = parts[1];
                            if (uId && pTime) {
                                await forwardPunch({
                                    userId: uId,
                                    timestamp: new Date(pTime).toISOString(),
                                    punchType: 0,
                                    deviceSerial: devId,
                                });
                            }
                        }
                    }
                }
                socket.write('HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 2\r\nConnection: close\r\n\r\nOK');
                socket.end();
                return;
            }

            // FKWeb realtime_glog JSON
            if (requestCode === 'realtime_glog' || parsedBody?.user_id || headers['user_id']) {
                const rawUserId = parsedBody?.user_id || headers['user_id'];
                const userId = cleanUserId(rawUserId);
                const timestamp = parseFkWebTimestamp(parsedBody?.io_time);
                const punchType = parsedBody?.io_mode === 2 ? 1 : 0;

                await forwardPunch({
                    userId,
                    timestamp,
                    punchType,
                    deviceSerial: parsedBody?.device_sn || devId,
                });
            }

            const response = [
                'HTTP/1.1 200 OK',
                'Content-Type: application/octet-stream',
                'response_code: OK',
                `trans_id: ${transId}`,
                'Connection: close',
                'Content-Length: 0',
                '',
                '',
            ].join('\r\n');
            socket.write(response);
            socket.end();
            return;
        }

        // 2. LogClient XML format
        if (text.startsWith('<?xml') || text.startsWith('<Message') || text.includes('</Message>')) {
            const event = parseXmlField(text, 'Event');
            const transId = parseXmlField(text, 'TransID') || '1';
            const userId = cleanUserId(parseXmlField(text, 'UserID'));
            const attendStat = parseXmlField(text, 'AttendStat');
            const serialNo = parseXmlField(text, 'DeviceSerialNo') || config.deviceSerial;

            if ((event === 'TimeLog' || event === 'realtime_glog') && userId) {
                const year = parseXmlField(text, 'Year') || new Date().getFullYear();
                const month = String(parseXmlField(text, 'Month') || (new Date().getMonth() + 1)).padStart(2, '0');
                const day = String(parseXmlField(text, 'Day') || new Date().getDate()).padStart(2, '0');
                const hour = String(parseXmlField(text, 'Hour') || new Date().getHours()).padStart(2, '0');
                const minute = String(parseXmlField(text, 'Minute') || new Date().getMinutes()).padStart(2, '0');
                const second = String(parseXmlField(text, 'Second') || new Date().getSeconds()).padStart(2, '0');

                const timestamp = `${year}-${month}-${day}T${hour}:${minute}:${second}+05:30`;
                const punchType = attendStat.toLowerCase().includes('off') ? 1 : 0;

                await forwardPunch({
                    userId,
                    timestamp,
                    punchType,
                    deviceSerial: serialNo,
                });
            }

            const requestType = event === 'KeepAlive' ? 'KeptAlive' : 'UploadedLog';
            const ackXml = `<?xml version="1.0"?><Message><Request>${requestType}</Request><TransID>${transId}</TransID></Message>\0`;
            socket.write(ackXml, 'ascii');
            socket.end();
            return;
        }

        // 3. Generic HTTP fallback
        if (text.startsWith('GET ') || text.startsWith('POST ')) {
            socket.write('HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nOK\n');
            socket.end();
        }
    });

    socket.on('error', (err) => {
        if (err.code !== 'ECONNRESET') {
            logLive(`Socket notice from ${remote} on port ${port}: ${err.message}`);
        }
    });
}

function startServer(port) {
    const server = net.createServer((socket) => handleConnection(socket, port));
    server.on('error', (err) => {
        logLive(`[ERROR] Port ${port}: ${err.message}`);
    });
    server.listen(port, '0.0.0.0', () => {
        logLive(`[LISTENER] NIYAMO Biometric Node Bridge listening on 0.0.0.0:${port}`);
    });
}

async function runHeartbeatCycle() {
    if (!config.apiKey || !config.deviceSerial) {
        logLive('[HEARTBEAT] Skipped: BIOMETRIC_API_KEY or DEVICE_SERIAL not set in config.env.');
        return;
    }
    try {
        const res = await sendHeartbeat();
        logLive(`[HEARTBEAT] OK -> Workspace: ${res.companyName || res.tenantSlug}, Device: ${res.deviceName || res.deviceSerial}`);
        const drained = await flushOfflineQueue();
        if (drained.flushed > 0) {
            logLive(`[QUEUE] Drained ${drained.flushed} queued punch(es). Remaining: ${drained.remaining}`);
        }
    } catch (err) {
        const status = err.response?.status;
        const msg = err.response?.data?.error || err.message;
        logLive(`[HEARTBEAT] Failed (HTTP ${status || 'NET'}): ${msg}`);
    }
}

logLive('====================================================');
logLive('  NIYAMO CLOUD BIOMETRIC BRIDGE (NODE MODE)');
logLive('====================================================');
logLive(`Cloud Target: ${config.cloudApiUrl}`);
logLive(`Device Serial: ${config.deviceSerial || 'NOT CONFIGURED'}`);
logLive(`Key Prefix: ${config.apiKey ? `${config.apiKey.slice(0, 14)}...` : 'MISSING'}`);
logLive(`Primary Port: ${config.listenerPort}`);
logLive('====================================================');

startServer(config.listenerPort);
if (config.listenerPort !== 8005) {
    startServer(8005);
}

runHeartbeatCycle();
setInterval(runHeartbeatCycle, HEARTBEAT_INTERVAL_MS);

// Suppress unused http import warning if diagnostics extended later
void http;
