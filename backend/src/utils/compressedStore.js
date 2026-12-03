import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { logger } from "./logger.js";

const GZ_PREFIX = "gz:";
const MIN_COMPRESS_BYTES = 128;

/**
 * Losslessly compresses strings longer than MIN_COMPRESS_BYTES when gzip reduces size.
 * Safe for both local store and Supabase text/jsonb columns.
 */
export function compressValue(value) {
  if (typeof value !== "string" || value.startsWith(GZ_PREFIX)) {
    return value;
  }
  const rawBytes = Buffer.byteLength(value, "utf8");
  if (rawBytes < MIN_COMPRESS_BYTES) {
    return value;
  }
  const zipped = zlib.gzipSync(Buffer.from(value, "utf8"), { level: 9 });
  const encoded = `${GZ_PREFIX}${zipped.toString("base64")}`;
  return encoded.length < value.length ? encoded : value;
}

/**
 * Restores values prefixed with `gz:` back to exact UTF-8 strings.
 */
export function decompressValue(value) {
  if (typeof value !== "string" || !value.startsWith(GZ_PREFIX)) {
    return value;
  }
  try {
    const b64 = value.slice(GZ_PREFIX.length);
    return zlib.gunzipSync(Buffer.from(b64, "base64")).toString("utf8");
  } catch {
    return value;
  }
}

export function compressStringArray(list) {
  if (!Array.isArray(list)) return [];
  return list.map((item) => compressValue(item));
}

export function decompressStringArray(list) {
  if (!Array.isArray(list)) return [];
  return list.map((item) => decompressValue(item));
}

export function compressEventForStorage(evt) {
  if (!evt || typeof evt !== "object") return evt;
  return {
    ...evt,
    description: compressValue(evt.description || ""),
    crew_briefing: compressValue(evt.crew_briefing || ""),
    images: compressStringArray(evt.images),
  };
}

export function decompressEventFromStorage(evt) {
  if (!evt || typeof evt !== "object") return evt;
  return {
    ...evt,
    ...(evt.description !== undefined ? { description: decompressValue(evt.description) } : {}),
    ...(evt.crew_briefing !== undefined ? { crew_briefing: decompressValue(evt.crew_briefing) } : {}),
    ...(Array.isArray(evt.images) ? { images: decompressStringArray(evt.images) } : {}),
  };
}

export function compressShiftForStorage(shift) {
  if (!shift || typeof shift !== "object") return shift;
  return {
    ...shift,
    crew_briefing: compressValue(shift.crew_briefing || ""),
    images: compressStringArray(shift.images),
  };
}

export function decompressShiftFromStorage(shift) {
  if (!shift || typeof shift !== "object") return shift;
  return {
    ...shift,
    ...(shift.crew_briefing !== undefined
      ? { crew_briefing: decompressValue(shift.crew_briefing) }
      : {}),
    ...(Array.isArray(shift.images) ? { images: decompressStringArray(shift.images) } : {}),
  };
}

const STORE_COLLECTION_KEYS = [
  "users",
  "events",
  "shifts",
  "requests",
  "sessions",
  "passwordResetTokens",
  "emailVerificationTokens",
  "organizerPayments",
  "crewPayouts",
  "paymentAuditLogs",
  "paymentNotifications",
];

let persistTimer = null;
let lastStats = {
  enabled: true,
  algorithm: "gzip-level-9",
  file: null,
  rawBytes: 0,
  compressedBytes: 0,
  savingsPercent: 0,
  updatedAt: null,
};

export function loadCompressedSnapshot(filePath, targetStore) {
  try {
    if (!fs.existsSync(filePath)) return false;
    const zipped = fs.readFileSync(filePath);
    const jsonStr = zlib.gunzipSync(zipped).toString("utf8");
    const parsed = JSON.parse(jsonStr);
    if (!parsed || typeof parsed !== "object") return false;

    for (const key of STORE_COLLECTION_KEYS) {
      if (Array.isArray(parsed[key]) && parsed[key].length > 0) {
        targetStore[key] = parsed[key];
      }
    }

    const rawBytes = Buffer.byteLength(jsonStr, "utf8");
    const compressedBytes = zipped.length;
    const savingsPercent =
      rawBytes > 0 ? Math.max(0, Math.round(((rawBytes - compressedBytes) / rawBytes) * 100)) : 0;

    lastStats = {
      enabled: true,
      algorithm: "gzip-level-9",
      file: path.basename(filePath),
      rawBytes,
      compressedBytes,
      savingsPercent,
      updatedAt: new Date().toISOString(),
    };

    logger.info("Loaded compressed local store snapshot", {
      file: path.basename(filePath),
      rawBytes,
      compressedBytes,
      savingsPercent,
    });
    return true;
  } catch (err) {
    logger.warn("Could not load compressed store snapshot; using seed state", {
      error: err?.message,
    });
    return false;
  }
}

export function persistCompressedSnapshotSync(filePath, sourceStore) {
  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });

    const payload = {};
    for (const key of STORE_COLLECTION_KEYS) {
      payload[key] = Array.isArray(sourceStore[key]) ? sourceStore[key] : [];
    }

    const jsonStr = JSON.stringify(payload);
    const rawBytes = Buffer.byteLength(jsonStr, "utf8");
    const compressed = zlib.gzipSync(Buffer.from(jsonStr, "utf8"), { level: 9 });

    const tmpPath = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, compressed);
    fs.renameSync(tmpPath, filePath);

    const savingsPercent =
      rawBytes > 0 ? Math.max(0, Math.round(((rawBytes - compressed.length) / rawBytes) * 100)) : 0;

    lastStats = {
      enabled: true,
      algorithm: "gzip-level-9",
      file: path.basename(filePath),
      rawBytes,
      compressedBytes: compressed.length,
      savingsPercent,
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    logger.warn("Compressed store persist failed", { error: err?.message });
  }
}

export function scheduleCompressedPersist(filePath, sourceStore, delayMs = 150) {
  if (persistTimer) {
    clearTimeout(persistTimer);
  }
  persistTimer = setTimeout(() => {
    persistTimer = null;
    persistCompressedSnapshotSync(filePath, sourceStore);
  }, delayMs);
  if (typeof persistTimer.unref === "function") {
    persistTimer.unref();
  }
}

export function getCompressedStoreStats() {
  return { ...lastStats };
}

