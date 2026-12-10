import crypto from "node:crypto";
import { ENV } from "./config/env.js";
import { memoryStore, saveCompressedStore } from "./db.js";
import { supabase, isSupabaseConfigured } from "./supabase.js";
import { logger } from "./utils/logger.js";

/**
 * EasyEvent n8n Automation & Durable Outbox Service
 *
 * All automation events originate from the EasyEvent backend after database writes.
 * Payloads are signed with HMAC-SHA256, persisted in n8n_automation_outbox,
 * deduplicated by event_id, and retried safely on temporary failures.
 */

const MAX_AUDIT_LOGS = 100;
const MAX_OUTBOX_RETRIES = 5;
const auditLogBuffer = [];
let deliveryTestAdapter = null;

export function setN8nDeliveryTestAdapter(adapter) {
  if (!ENV.IS_TEST) {
    throw new Error("n8n test adapter is strictly forbidden outside test environment.");
  }
  deliveryTestAdapter = adapter;
}

export function resetN8nOutboxForTest() {
  if (!ENV.IS_TEST) return;
  auditLogBuffer.length = 0;
  memoryStore.n8nOutbox = [];
}

function redactSensitiveFields(payload) {
  if (payload === null || payload === undefined) return payload;
  if (Array.isArray(payload)) return payload.map(redactSensitiveFields);
  if (typeof payload === "object") {
    const blocked = new Set([
      "password",
      "password_hash",
      "password_salt",
      "rawPassword",
      "sessionToken",
      "access_token",
      "refresh_token",
      "id_token",
      "secret",
    ]);
    const out = {};
    for (const [k, v] of Object.entries(payload)) {
      if (blocked.has(k)) continue;
      out[k] = redactSensitiveFields(v);
    }
    return out;
  }
  return payload;
}

/**
 * Normalizes user details into a safe, non-secret user identification object.
 */
export function identifyUser(user) {
  if (!user) return null;

  const rawPhone = user.phone ? String(user.phone).trim() : null;
  const warnings = Number(user.warnings) || 0;
  const suspendedUntil = user.suspended_until || user.suspendedUntil || null;
  const isSuspended = Boolean(suspendedUntil && new Date(suspendedUntil) > new Date());

  return {
    userId: user.id || "anonymous",
    name: user.name || "Unknown User",
    email: user.email ? String(user.email).toLowerCase() : "unknown@easyevent.in",
    role: user.role || "guest",
    phone: rawPhone,
    warnings,
    warningReason: user.warning_reason || user.warningReason || null,
    suspendedUntil,
    accountStatus: isSuspended ? "suspended" : warnings > 0 ? "warning_active" : "active",
    identifiedAt: new Date().toISOString(),
  };
}

export function signN8nPayload({ rawBody, timestamp, eventId, secret = ENV.N8N_WEBHOOK_SECRET }) {
  if (!secret) return null;
  return crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${eventId}.${rawBody}`)
    .digest("hex");
}

export function verifyN8nSignature({
  rawBody,
  timestamp,
  eventId,
  signature,
  secret = ENV.N8N_WEBHOOK_SECRET,
  maxAgeSeconds = 300,
}) {
  if (!secret || !signature || !timestamp || !eventId) return false;
  const tsMs = Date.parse(timestamp);
  if (Number.isNaN(tsMs)) return false;
  if (Math.abs(Date.now() - tsMs) > maxAgeSeconds * 1000) {
    return false;
  }
  const expected = signN8nPayload({ rawBody, timestamp, eventId, secret });
  if (!expected) return false;
  const a = Buffer.from(String(signature));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function persistOutboxEntry(entry) {
  const existingIdx = memoryStore.n8nOutbox.findIndex((o) => o.event_id === entry.event_id);
  if (existingIdx >= 0) {
    memoryStore.n8nOutbox[existingIdx] = entry;
  } else {
    memoryStore.n8nOutbox.unshift(entry);
    if (memoryStore.n8nOutbox.length > 500) {
      memoryStore.n8nOutbox.pop();
    }
  }
  saveCompressedStore();

  if (isSupabaseConfigured && supabase) {
    try {
      await supabase.from("n8n_automation_outbox").upsert(entry, { onConflict: "event_id" });
    } catch {
      // Non-blocking: memoryStore already persisted
    }
  }
}

function isN8nActive() {
  if (ENV.IS_TEST && deliveryTestAdapter) {
    return process.env.N8N_ENABLED !== "false";
  }
  return Boolean(
    (process.env.N8N_ENABLED === "true" || ENV.N8N_ENABLED) &&
      (process.env.N8N_WEBHOOK_URL || ENV.N8N_WEBHOOK_URL)
  );
}

async function deliverOutboxEntry(entry) {
  const webhookUrl = process.env.N8N_WEBHOOK_URL || ENV.N8N_WEBHOOK_URL;
  if (!isN8nActive()) {
    entry.status = "SKIPPED";
    entry.updated_at = new Date().toISOString();
    await persistOutboxEntry(entry);
    return entry;
  }

  const rawBody = JSON.stringify(entry.payload);
  const timestamp = entry.payload.timestamp;
  const signature = signN8nPayload({
    rawBody,
    timestamp,
    eventId: entry.event_id,
    secret: process.env.N8N_WEBHOOK_SECRET || ENV.N8N_WEBHOOK_SECRET,
  });
  entry.signature = signature;
  entry.attempts += 1;
  entry.updated_at = new Date().toISOString();

  try {
    let status = 200;
    let ok = true;

    if (ENV.IS_TEST && deliveryTestAdapter) {
      const res = await deliveryTestAdapter({
        url: webhookUrl || "https://n8n.test.local/webhook",
        headers: {
          "Content-Type": "application/json",
          "X-EasyEvent-Event": entry.event_type,
          "X-EasyEvent-Event-Id": entry.event_id,
          "X-EasyEvent-Timestamp": timestamp,
          "X-EasyEvent-Work-Type": entry.work_type,
          ...(signature ? { "X-EasyEvent-Signature": signature } : {}),
        },
        rawBody,
        payload: entry.payload,
      });
      status = res?.status ?? 200;
      ok = res?.ok ?? (status >= 200 && status < 300);
    } else {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4500);
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-EasyEvent-Event": entry.event_type,
          "X-EasyEvent-Event-Id": entry.event_id,
          "X-EasyEvent-Timestamp": timestamp,
          "X-EasyEvent-Work-Type": entry.work_type,
          "X-EasyEvent-Source": "backend-database-worker",
          ...(signature ? { "X-EasyEvent-Signature": signature } : {}),
        },
        body: rawBody,
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      status = response.status;
      ok = response.ok;
    }

    entry.http_status = status;
    if (ok) {
      entry.status = "DELIVERED";
      entry.last_error = null;
      entry.delivered_at = new Date().toISOString();
    } else {
      entry.status = "FAILED";
      entry.last_error = `n8n webhook responded with HTTP ${status}`;
      entry.next_retry_at = new Date(
        Date.now() + Math.min(60000 * entry.attempts, 300000)
      ).toISOString();
    }
  } catch (err) {
    entry.status = "FAILED";
    entry.last_error = err?.name === "AbortError" ? "Request timeout" : err?.message || "Delivery error";
    entry.next_retry_at = new Date(
      Date.now() + Math.min(60000 * entry.attempts, 300000)
    ).toISOString();
    logger.warn("n8n delivery failed (non-blocking)", {
      eventId: entry.event_id,
      eventType: entry.event_type,
      error: entry.last_error,
    });
  }

  await persistOutboxEntry(entry);
  return entry;
}

/**
 * Enqueues an automation event into the durable outbox and dispatches asynchronously.
 * Guarantees duplicate eventId protection and never blocks or throws into core routes.
 */
export async function dispatchDatabaseWork({
  eventId = null,
  action,
  workType,
  table,
  operation = "INSERT",
  user = null,
  actor = null,
  targetUser = null,
  payload = {},
  metadata = {},
  awaitDelivery = false,
}) {
  const timestamp = new Date().toISOString();
  const resolvedEventId = eventId || `evt-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;

  // Duplicate event protection
  const duplicate = memoryStore.n8nOutbox.find((o) => o.event_id === resolvedEventId);
  if (duplicate) {
    return { duplicate: true, eventId: resolvedEventId, status: duplicate.status };
  }

  const primaryUser = identifyUser(user);
  const actorUser = actor ? identifyUser(actor) : primaryUser;
  const targetIdentified = targetUser ? identifyUser(targetUser) : null;
  const safePayload = redactSensitiveFields(payload);

  const eventRecord = {
    eventId: resolvedEventId,
    workId: resolvedEventId,
    eventType: action,
    action,
    workType,
    table,
    operation,
    timestamp,
    databaseWork: {
      workId: resolvedEventId,
      workType,
      table,
      operation,
      timestamp,
      summary: `${operation} on '${table}' table via [${action}]`,
      payload: safePayload,
    },
    userIdentification: {
      primary: primaryUser,
      actor: actorUser,
      target: targetIdentified,
      upiVerified: Boolean(primaryUser?.phone && primaryUser.phone.length >= 10),
    },
    metadata: {
      environment: ENV.NODE_ENV,
      source: "easyevent-node-backend",
      ...redactSensitiveFields(metadata),
    },
  };

  auditLogBuffer.unshift(eventRecord);
  if (auditLogBuffer.length > MAX_AUDIT_LOGS) {
    auditLogBuffer.pop();
  }

  const outboxEntry = {
    id: `outbox-${crypto.randomUUID()}`,
    event_id: resolvedEventId,
    event_type: action,
    work_type: workType,
    payload: eventRecord,
    signature: null,
    status: "PENDING",
    attempts: 0,
    last_error: null,
    http_status: null,
    next_retry_at: timestamp,
    delivered_at: null,
    created_at: timestamp,
    updated_at: timestamp,
  };

  await persistOutboxEntry(outboxEntry);

  if (!isN8nActive()) {
    console.log(
      `[n8n Automation] ℹ️ Identified Work '${workType}' (${action}) | User: ${primaryUser?.name || "System"} (${primaryUser?.role || "n/a"}) | Phone/UPI: ${primaryUser?.phone || "None"} | N8N_WEBHOOK_URL not set`
    );
    outboxEntry.status = "SKIPPED";
    await persistOutboxEntry(outboxEntry);
    return eventRecord;
  }

  if (awaitDelivery) {
    await deliverOutboxEntry(outboxEntry);
    return { ...eventRecord, outboxStatus: outboxEntry.status };
  }

  void deliverOutboxEntry(outboxEntry);
  return eventRecord;
}

export async function processPendingN8nOutbox({ force = false } = {}) {
  const now = Date.now();
  const candidates = memoryStore.n8nOutbox.filter(
    (o) =>
      (o.status === "PENDING" || o.status === "FAILED") &&
      o.attempts < MAX_OUTBOX_RETRIES &&
      (force || Date.parse(o.next_retry_at) <= now)
  );
  const results = [];
  for (const entry of candidates) {
    results.push(await deliverOutboxEntry(entry));
  }
  return results;
}

export function getN8nIntegrationStatus() {
  const webhookUrl = process.env.N8N_WEBHOOK_URL || ENV.N8N_WEBHOOK_URL || null;
  const enabled = process.env.N8N_ENABLED === "true" || ENV.N8N_ENABLED;
  const outbox = memoryStore.n8nOutbox || [];
  return {
    enabled,
    configured: Boolean(webhookUrl),
    webhookUrl: webhookUrl ? webhookUrl.replace(/:[^@]+@/, ":***@") : null,
    signatureConfigured: Boolean(process.env.N8N_WEBHOOK_SECRET || ENV.N8N_WEBHOOK_SECRET),
    totalIdentifiedInSession: auditLogBuffer.length,
    outboxStats: {
      total: outbox.length,
      delivered: outbox.filter((o) => o.status === "DELIVERED").length,
      pending: outbox.filter((o) => o.status === "PENDING").length,
      failed: outbox.filter((o) => o.status === "FAILED").length,
      skipped: outbox.filter((o) => o.status === "SKIPPED").length,
    },
    supportedEventTypes: [
      "user.created",
      "organizer.created",
      "event.published",
      "worker.selected",
      "collection.verified",
      "attendance.completed",
      "payout.verified",
      "admin.daily_summary",
    ],
    supportedWorkTypes: [
      { workType: "USER_REGISTRATION", table: "users", description: "Worker or Organizer account created (email, Google, or Facebook)" },
      { workType: "ORGANIZER_ONBOARDING", table: "users", description: "Organizer onboarding workflow" },
      { workType: "EVENT_CREATION", table: "events", description: "Organizer publishes event needing crew" },
      { workType: "ASSIGNMENT_CONFIRMATION", table: "shifts", description: "Selected crew confirmed after collection" },
      { workType: "COLLECTION_VERIFIED", table: "organizer_payments", description: "Verified organizer collection triggers crew funding notifications" },
      { workType: "ATTENDANCE_VERIFICATION", table: "shifts", description: "Organizer verifies attendance & payout eligibility" },
      { workType: "PAYOUT_VERIFIED", table: "crew_payouts", description: "Provider confirms crew payout completed" },
    ],
    recentWork: auditLogBuffer.slice(0, 20),
    recentOutbox: outbox.slice(0, 20).map((o) => ({
      id: o.id,
      event_id: o.event_id,
      event_type: o.event_type,
      work_type: o.work_type,
      status: o.status,
      attempts: o.attempts,
      last_error: o.last_error,
      http_status: o.http_status,
      created_at: o.created_at,
      delivered_at: o.delivered_at,
    })),
  };
}

export async function sendN8nTestEvent(customPayload = {}) {
  const sampleUser = {
    id: "user-test-rohit",
    name: "Rohith N (Test Worker)",
    email: "worker.test@easyevent.in",
    role: "worker",
    phone: "9876543210",
    warnings: 0,
  };

  return await dispatchDatabaseWork({
    action: "test.database_work",
    workType: "ATTENDANCE_VERIFICATION",
    table: "shifts",
    operation: "UPDATE",
    user: sampleUser,
    actor: {
      id: "user-test-organizer",
      name: "Meera Organizer (Test)",
      email: "organizer.test@easyevent.in",
      role: "organizer",
      phone: "9845000001",
    },
    payload: {
      eventId: "test-event-bengaluru",
      eventTitle: "Bengaluru Tech Expo 2026",
      attended: true,
      duty: "Registration Desk",
      ...customPayload,
    },
    awaitDelivery: true,
  });
}
