import crypto from "node:crypto";
import { ENV } from "../config/env.js";

const PREFIX = "enc:v1:";
let cachedKey = null;
let cachedSource = null;

function getEncryptionKey() {
  const raw = ENV.DATA_ENCRYPTION_KEY || ENV.SESSION_SECRET || "easyevent-dev-vault-key";
  if (cachedKey && cachedSource === raw) {
    return cachedKey;
  }
  cachedSource = raw;
  cachedKey = crypto.scryptSync(raw, "easyevent-aes256gcm-salt-v1", 32);
  return cachedKey;
}

/**
 * Encrypts a sensitive string using AES-256-GCM authenticated encryption.
 */
export function encryptField(plaintext) {
  if (plaintext === null || plaintext === undefined) return null;
  const text = String(plaintext);
  if (!text) return null;
  if (text.startsWith(PREFIX)) return text;

  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${PREFIX}${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

/**
 * Decrypts an AES-256-GCM encrypted field. Throws if ciphertext or auth tag is tampered.
 */
export function decryptField(value) {
  if (value === null || value === undefined) return null;
  const text = String(value);
  if (!text.startsWith(PREFIX)) {
    return text; // Legacy unencrypted row
  }

  const parts = text.slice(PREFIX.length).split(":");
  if (parts.length !== 3) {
    throw new Error("Malformed encrypted field envelope.");
  }
  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, "base64url");
  const tag = Buffer.from(tagB64, "base64url");
  const encrypted = Buffer.from(dataB64, "base64url");

  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString("utf8");
}

/**
 * Strips raw encrypted/plaintext bank/UPI fields before returning destinations to clients.
 */
export function sanitizeDestinationForClient(dest) {
  if (!dest) return null;
  return {
    id: dest.id,
    worker_id: dest.worker_id,
    destination_type: dest.destination_type,
    account_holder_name: dest.account_holder_name,
    bank_account_last4: dest.bank_account_last4 || null,
    masked_label: dest.masked_label,
    verification_status: dest.verification_status,
    is_default: Boolean(dest.is_default),
    verified_at: dest.verified_at || null,
    created_at: dest.created_at,
    encryptedAtRest: Boolean(
      (dest.upi_vpa && String(dest.upi_vpa).startsWith(PREFIX)) ||
        (dest.bank_ifsc && String(dest.bank_ifsc).startsWith(PREFIX))
    ),
  };
}

/**
 * Redacts API keys, database URLs, and bearer tokens from error strings/logs.
 */
export function redactSecretsFromText(input) {
  if (input === null || input === undefined) return "";
  return String(input)
    .replace(/\b(AIza[0-9A-Za-z\-_]{16,}|AQ\.[0-9A-Za-z\-_]{16,}|sb_(?:secret|publishable)_[0-9A-Za-z\-_]+)\b/gi, "[REDACTED_KEY]")
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "postgresql://[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]");
}
