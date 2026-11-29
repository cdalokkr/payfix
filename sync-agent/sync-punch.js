'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const axios = require('axios');
const dotenv = require('dotenv');

const DEFAULT_CLOUD_API_URL = 'https://niyamo.auravics.com/api/biometric/sync';
const CONFIG_PATH = path.join(__dirname, 'config.env');
const FALLBACK_ENV_PATH = path.resolve(__dirname, '../.env.local');
const QUEUE_PATH = path.join(__dirname, 'offline-queue.json');
const MAX_QUEUE_ITEMS = 2000;
const BATCH_SIZE = 50;

function computeKeyHash(apiKey) {
    if (!apiKey) return '';
    return crypto.createHash('sha256').update(String(apiKey)).digest('hex').slice(0, 12);
}

function loadSyncConfig() {
    if (fs.existsSync(CONFIG_PATH)) {
        dotenv.config({ path: CONFIG_PATH, override: true });
    } else if (fs.existsSync(FALLBACK_ENV_PATH)) {
        dotenv.config({ path: FALLBACK_ENV_PATH });
    } else {
        dotenv.config();
    }

    const cloudApiUrl = (process.env.CLOUD_API_URL || DEFAULT_CLOUD_API_URL).trim();
    const apiKey = (process.env.BIOMETRIC_API_KEY || '').trim();
    const deviceSerial = (process.env.DEVICE_SERIAL || '').trim();
    const listenerPort = parseInt(process.env.LISTENER_PORT || '5005', 10) || 5005;

    return {
        cloudApiUrl,
        apiKey,
        deviceSerial,
        listenerPort,
        apiKeyHash: computeKeyHash(apiKey),
    };
}

function readQueueFile(queueFilePath = QUEUE_PATH) {
    try {
        if (!fs.existsSync(queueFilePath)) return [];
        const raw = fs.readFileSync(queueFilePath, 'utf8');
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function writeQueueFile(items, queueFilePath = QUEUE_PATH) {
    const trimmed = items.slice(-MAX_QUEUE_ITEMS);
    fs.writeFileSync(queueFilePath, JSON.stringify(trimmed, null, 2), 'utf8');
}

function enqueuePunch(entry, queueFilePath = QUEUE_PATH) {
    const items = readQueueFile(queueFilePath);
    const duplicate = items.some(
        (it) =>
            it.apiKeyHash === entry.apiKeyHash &&
            it.deviceId === entry.deviceId &&
            it.userId === entry.userId &&
            it.timestamp === entry.timestamp
    );
    if (!duplicate) {
        items.push({
            ...entry,
            queuedAt: entry.queuedAt || new Date().toISOString(),
        });
        writeQueueFile(items, queueFilePath);
    }
    return items.length;
}

function isAuthOrRegistrationError(status) {
    return status === 401 || status === 403 || status === 400;
}

async function postToCloud(cloudApiUrl, apiKey, payload) {
    const res = await axios.post(cloudApiUrl, payload, {
        headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
        },
        timeout: 12000,
    });
    return res.data;
}

async function sendHeartbeat(overrides = {}) {
    const cfg = loadSyncConfig();
    const cloudApiUrl = overrides.cloudApiUrl || cfg.cloudApiUrl;
    const apiKey = overrides.apiKey || cfg.apiKey;
    const deviceId = (overrides.deviceSerial || cfg.deviceSerial || '').trim();

    if (!apiKey) {
        throw new Error('BIOMETRIC_API_KEY is missing in sync-agent/config.env');
    }
    if (!deviceId) {
        throw new Error('DEVICE_SERIAL is missing in sync-agent/config.env');
    }

    return postToCloud(cloudApiUrl, apiKey, {
        deviceId,
        heartbeat: true,
        logs: [],
    });
}

async function flushOfflineQueue(options = {}) {
    const cfg = loadSyncConfig();
    const cloudApiUrl = options.cloudApiUrl || cfg.cloudApiUrl;
    const apiKey = options.apiKey || cfg.apiKey;
    const apiKeyHash = options.apiKeyHash || computeKeyHash(apiKey);
    const queueFilePath = options.queueFilePath || QUEUE_PATH;

    if (!apiKey || !apiKeyHash) {
        return { flushed: 0, remaining: readQueueFile(queueFilePath).length };
    }

    const allItems = readQueueFile(queueFilePath);
    const matching = allItems.filter((item) => item.apiKeyHash === apiKeyHash);
    const otherKeyItems = allItems.filter((item) => item.apiKeyHash !== apiKeyHash);

    if (matching.length === 0) {
        return { flushed: 0, remaining: allItems.length };
    }

    // Group matching items by deviceId so each POST sends logs for one registered terminal serial
    const groupedByDevice = new Map();
    for (const item of matching) {
        const key = item.deviceId || cfg.deviceSerial;
        if (!groupedByDevice.has(key)) groupedByDevice.set(key, []);
        groupedByDevice.get(key).push(item);
    }

    let flushed = 0;
    const stillPending = [...otherKeyItems];

    for (const [deviceId, entries] of groupedByDevice.entries()) {
        for (let i = 0; i < entries.length; i += BATCH_SIZE) {
            const chunk = entries.slice(i, i + BATCH_SIZE);
            try {
                await postToCloud(cloudApiUrl, apiKey, {
                    deviceId,
                    logs: chunk.map((c) => ({
                        userId: String(c.userId),
                        timestamp: c.timestamp,
                        punchType: Number(c.punchType ?? 0),
                    })),
                });
                flushed += chunk.length;
            } catch (err) {
                const status = err.response?.status;
                const serverMsg = err.response?.data?.error || err.message;
                console.error(
                    `[NIYAMO-SYNC] Queue flush stopped (HTTP ${status || 'NET'}): ${serverMsg}`
                );
                // Keep unsent chunks from this point forward
                stillPending.push(...entries.slice(i));
                if (isAuthOrRegistrationError(status)) {
                    writeQueueFile(stillPending, queueFilePath);
                    return { flushed, remaining: stillPending.length, authError: serverMsg };
                }
                break;
            }
        }
    }

    writeQueueFile(stillPending, queueFilePath);
    return { flushed, remaining: stillPending.length };
}

async function syncPunch({ userId, timestamp, punchType = 0, deviceSerial }) {
    const cfg = loadSyncConfig();
    const resolvedDeviceId = (deviceSerial || cfg.deviceSerial || '').trim();
    const normalizedUserId = String(userId || '').trim();
    const resolvedTimestamp = timestamp || new Date().toISOString();
    const normalizedPunchType = Number.isFinite(Number(punchType)) ? Number(punchType) : 0;

    if (!cfg.apiKey) {
        throw new Error('BIOMETRIC_API_KEY is missing in sync-agent/config.env. Run OneClick-Setup-NIYAMO-Sync.bat first.');
    }
    if (!resolvedDeviceId) {
        throw new Error('DEVICE_SERIAL is missing in sync-agent/config.env and was not sent by hardware.');
    }
    if (!normalizedUserId) {
        throw new Error('Missing biometric userId for punch.');
    }

    const payload = {
        deviceId: resolvedDeviceId,
        logs: [
            {
                userId: normalizedUserId,
                timestamp: resolvedTimestamp,
                punchType: normalizedPunchType,
            },
        ],
    };

    try {
        const result = await postToCloud(cfg.cloudApiUrl, cfg.apiKey, payload);
        console.log(
            `[NIYAMO-SYNC] Synced User #${normalizedUserId} (SN: ${resolvedDeviceId}) -> ${JSON.stringify(result)}`
        );
        // Opportunistically drain queued punches for this workspace key
        await flushOfflineQueue();
        return { ok: true, result };
    } catch (err) {
        const status = err.response?.status;
        const errMsg = err.response?.data?.error || err.message;

        if (isAuthOrRegistrationError(status)) {
            console.error(
                `[NIYAMO-SYNC] REJECTED by NIYAMO Cloud (HTTP ${status}): ${errMsg}. Verify BIOMETRIC_API_KEY & DEVICE_SERIAL in config.env match /admin/devices.`
            );
            return { ok: false, rejected: true, status, error: errMsg };
        }

        const queueLen = enqueuePunch({
            apiKeyHash: cfg.apiKeyHash,
            deviceId: resolvedDeviceId,
            userId: normalizedUserId,
            timestamp: resolvedTimestamp,
            punchType: normalizedPunchType,
        });
        console.warn(
            `[NIYAMO-SYNC] Cloud unreachable (${errMsg}). Saved to key-scoped offline queue (${queueLen} total pending).`
        );
        return { ok: false, queued: true, queueLen, error: errMsg };
    }
}

function parseCliArgs(argv) {
    const args = { positionals: [] };
    for (let i = 0; i < argv.length; i++) {
        const token = argv[i];
        if (token === '--heartbeat') {
            args.heartbeat = true;
        } else if (token === '--flush') {
            args.flush = true;
        } else if (token.startsWith('--') && i + 1 < argv.length) {
            const key = token.slice(2);
            args[key] = argv[++i];
        } else {
            args.positionals.push(token);
        }
    }
    return args;
}

if (require.main === module) {
    (async () => {
        const args = parseCliArgs(process.argv.slice(2));

        if (args.heartbeat) {
            try {
                const res = await sendHeartbeat({ deviceSerial: args.deviceSerial });
                console.log(
                    `[NIYAMO-HEARTBEAT] OK -> Workspace: ${res.companyName || res.tenantSlug} (${res.tenantSlug}), Device: ${res.deviceName || res.deviceSerial}`
                );
                if (args.flush) {
                    const flushed = await flushOfflineQueue();
                    if (flushed.flushed > 0) {
                        console.log(`[NIYAMO-SYNC] Flushed ${flushed.flushed} queued punch(es).`);
                    }
                }
                process.exit(0);
            } catch (err) {
                const status = err.response?.status;
                const msg = err.response?.data?.error || err.message;
                console.error(`[NIYAMO-HEARTBEAT] FAILED (HTTP ${status || 'NET'}): ${msg}`);
                process.exit(1);
            }
        }

        if (args.flush && !args.userId && args.positionals.length === 0) {
            const res = await flushOfflineQueue();
            console.log(`[NIYAMO-SYNC] Queue flush result: flushed=${res.flushed}, remaining=${res.remaining}`);
            process.exit(res.authError ? 1 : 0);
        }

        const userId = args.userId || args.positionals[0];
        const timestamp = args.timestamp || args.positionals[1] || new Date().toISOString();
        const punchType = args.punchType ?? args.positionals[2] ?? 0;
        const deviceSerial = args.deviceSerial || args.positionals[3];

        const outcome = await syncPunch({ userId, timestamp, punchType, deviceSerial });
        if (outcome.rejected) {
            process.exit(2);
        }
        process.exit(0);
    })().catch((err) => {
        console.error('[NIYAMO-SYNC] Fatal error:', err.message);
        process.exit(1);
    });
}

module.exports = {
    DEFAULT_CLOUD_API_URL,
    computeKeyHash,
    loadSyncConfig,
    readQueueFile,
    writeQueueFile,
    enqueuePunch,
    sendHeartbeat,
    flushOfflineQueue,
    syncPunch,
};
