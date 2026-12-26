import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { supabase, isSupabaseConfigured } from "./supabase.js";
import { ensurePostgresSchema } from "./pg.js";
import { ENV } from "./config/env.js";
import { logger } from "./utils/logger.js";
import { computeShiftPayoutPaise } from "./constants/duties.js";
import {
  compressValue,
  compressStringArray,
  compressEventForStorage,
  decompressEventFromStorage,
  compressShiftForStorage,
  decompressShiftFromStorage,
  loadCompressedSnapshot,
  persistCompressedSnapshotSync,
  scheduleCompressedPersist,
} from "./utils/compressedStore.js";

const __dbDir = path.dirname(fileURLToPath(import.meta.url));
const COMPRESSED_STORE_PATH = path.resolve(__dbDir, "../data/sangam-store.json.gz");

// Password hashing utility matching scrypt specification (16-byte random salt + scrypt N=16384,r=8,p=1)
export function hashPassword(password, salt = null) {
  const saltBuf = salt ? Buffer.from(salt, "hex") : crypto.randomBytes(16);
  const hashBuf = crypto.scryptSync(password, saltBuf, 32, { N: 16384, r: 8, p: 1 });
  return {
    salt: saltBuf.toString("hex"),
    hash: hashBuf.toString("hex"),
  };
}

export function verifyPassword(password, saltHex, hashHex) {
  try {
    const saltBuf = Buffer.from(saltHex, "hex");
    const expectedBuf = Buffer.from(hashHex, "hex");
    const actualBuf = crypto.scryptSync(password, saltBuf, 32, { N: 16384, r: 8, p: 1 });
    return crypto.timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}

function generateCheckinCode(eventId = "") {
  const hash = crypto.createHash("sha256").update(`${eventId}:easyevent`).digest("hex");
  return `EE-${hash.slice(0, 6).toUpperCase()}`;
}

// Legacy dummy showcase event IDs removed so only real organizer/admin events appear
const DUMMY_SEED_EVENT_IDS = new Set([
  "city-lights",
  "makers-market",
  "food-stories",
  "design-meet",
  "community-run",
  "winter-conference",
]);

const INITIAL_EVENTS = [];

// Build initial admin user from env/config
const defaultAdminHash = hashPassword(ENV.ADMIN_SEED_PASSWORD);

export const memoryStore = {
  users: [
    {
      id: "admin-root",
      name: "SANGAM Administrator",
      email: ENV.ADMIN_EMAIL,
      role: "admin",
      phone: "9845012345",
      password_salt: defaultAdminHash.salt,
      password_hash: defaultAdminHash.hash,
      available: false,
      available_dates: [],
      verified: true,
      email_verified: true,
      preferred_language: "en",
      warnings: 0,
      warning_reason: null,
      suspended_until: null,
      created_at: new Date().toISOString(),
    },
  ],
  events: INITIAL_EVENTS.map(compressEventForStorage),
  shifts: [],
  requests: [],
  sessions: [],
  passwordResetTokens: [],
  emailVerificationTokens: [],
  organizerPayments: [],
  crewPayouts: [],
  paymentAllocations: [],
  workerDestinations: [],
  webhookEvents: [],
  paymentJobs: [],
  ledgerEntries: [],
  paymentAuditLogs: [],
  paymentNotifications: [],
  userAuthIdentities: [],
  n8nOutbox: [],
};

export function saveCompressedStore(immediate = false) {
  if (ENV.IS_TEST) return;
  if (immediate) {
    persistCompressedSnapshotSync(COMPRESSED_STORE_PATH, memoryStore);
    return;
  }
  scheduleCompressedPersist(COMPRESSED_STORE_PATH, memoryStore);
}

export function normalizePhone10(value) {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : "";
}

function normalizeIdentityText(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function parseDateList(rawDates) {
  if (Array.isArray(rawDates)) return Array.from(new Set(rawDates.filter(Boolean)));
  if (typeof rawDates === "string") {
    try {
      const parsed = JSON.parse(rawDates || "[]");
      return Array.isArray(parsed) ? Array.from(new Set(parsed.filter(Boolean))) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function mergeUserRecord(primary, duplicate) {
  const mergedDates = Array.from(
    new Set([...parseDateList(primary.available_dates), ...parseDateList(duplicate.available_dates)])
  );
  return {
    ...duplicate,
    ...primary,
    name: primary.name || duplicate.name,
    email: normalizeIdentityText(primary.email || duplicate.email),
    phone: normalizePhone10(primary.phone) || normalizePhone10(duplicate.phone) || primary.phone || duplicate.phone || null,
    avatar_url: primary.avatar_url || primary.avatarUrl || duplicate.avatar_url || duplicate.avatarUrl || null,
    supabase_auth_id: primary.supabase_auth_id || duplicate.supabase_auth_id || null,
    available: Boolean(primary.available || duplicate.available),
    available_dates: mergedDates,
    verified: Boolean(primary.verified || duplicate.verified),
    email_verified: Boolean(primary.email_verified || duplicate.email_verified),
    warnings: Math.max(Number(primary.warnings) || 0, Number(duplicate.warnings) || 0),
    warning_reason: primary.warning_reason || duplicate.warning_reason || null,
    suspended_until: primary.suspended_until || duplicate.suspended_until || null,
  };
}

function userCompletenessScore(u) {
  let score = 0;
  if (u.id === "admin-root") score += 10000;
  if (u.supabase_auth_id) score += 100;
  if (u.avatar_url || u.avatarUrl) score += 25;
  if (u.email_verified) score += 15;
  if (u.verified) score += 10;
  if (normalizePhone10(u.phone)) score += 10;
  score += parseDateList(u.available_dates).length;
  return score;
}

function remapUserForeignKeys(oldId, newId) {
  if (!oldId || !newId || oldId === newId) return;
  for (const e of memoryStore.events || []) {
    if (e.owner_id === oldId) e.owner_id = newId;
  }
  for (const r of memoryStore.requests || []) {
    if (r.organizer_id === oldId) r.organizer_id = newId;
    if (r.organizerId === oldId) r.organizerId = newId;
  }
  for (const s of memoryStore.shifts || []) {
    if (s.worker_id === oldId) s.worker_id = newId;
  }
  for (const sess of memoryStore.sessions || []) {
    if (sess.user_id === oldId) sess.user_id = newId;
  }
  for (const p of memoryStore.organizerPayments || []) {
    if (p.organizer_id === oldId) p.organizer_id = newId;
  }
  for (const p of memoryStore.crewPayouts || []) {
    if (p.crew_user_id === oldId) p.crew_user_id = newId;
    if (p.confirmed_by_admin_id === oldId) p.confirmed_by_admin_id = newId;
  }
  for (const a of memoryStore.paymentAuditLogs || []) {
    if (a.changed_by === oldId) a.changed_by = newId;
  }
  for (const n of memoryStore.paymentNotifications || []) {
    if (n.user_id === oldId) n.user_id = newId;
  }
  for (const t of memoryStore.passwordResetTokens || []) {
    if (t.userId === oldId) t.userId = newId;
  }
  for (const t of memoryStore.emailVerificationTokens || []) {
    if (t.userId === oldId) t.userId = newId;
  }
}

export function deduplicateMemoryStore() {
  const report = {
    detected: 0,
    removed: 0,
    merged: 0,
    preserved: 0,
    details: [],
  };

  // 1. Deduplicate Users by id, normalized email, and normalized 10-digit phone
  const rawUsers = Array.isArray(memoryStore.users) ? memoryStore.users : [];
  const keptUsers = [];
  const idIndex = new Map();
  const emailIndex = new Map();
  const phoneIndex = new Map();

  for (const rawUser of rawUsers) {
    if (!rawUser) continue;
    const candidate = {
      ...rawUser,
      email: normalizeIdentityText(rawUser.email),
      available_dates: parseDateList(rawUser.available_dates),
    };
    const p10 = normalizePhone10(candidate.phone);

    let matchIdx = idIndex.get(candidate.id);
    if (matchIdx === undefined && candidate.email) matchIdx = emailIndex.get(candidate.email);
    if (matchIdx === undefined && p10) matchIdx = phoneIndex.get(p10);

    if (matchIdx === undefined) {
      const idx = keptUsers.length;
      keptUsers.push(candidate);
      if (candidate.id) idIndex.set(candidate.id, idx);
      if (candidate.email) emailIndex.set(candidate.email, idx);
      if (p10) phoneIndex.set(p10, idx);
    } else {
      report.detected += 1;
      report.removed += 1;
      report.merged += 1;
      const existing = keptUsers[matchIdx];
      const existingWins = userCompletenessScore(existing) >= userCompletenessScore(candidate);
      const winner = existingWins ? existing : candidate;
      const loser = existingWins ? candidate : existing;
      const merged = mergeUserRecord(winner, loser);
      keptUsers[matchIdx] = merged;
      remapUserForeignKeys(loser.id, merged.id);
      if (merged.id) idIndex.set(merged.id, matchIdx);
      if (merged.email) emailIndex.set(merged.email, matchIdx);
      const mergedPhone = normalizePhone10(merged.phone);
      if (mergedPhone) phoneIndex.set(mergedPhone, matchIdx);
      report.details.push(`user:${loser.id}->${merged.id}`);
    }
  }
  memoryStore.users = keptUsers;

  // 2. Deduplicate Events by id and normalized (owner_id, title, venue, date, time) + deduplicate images arrays
  const rawEvents = Array.isArray(memoryStore.events) ? memoryStore.events : [];
  const keptEvents = [];
  const eventIdMap = new Map();
  const eventKeyMap = new Map();

  for (const rawEvt of rawEvents) {
    if (!rawEvt) continue;
    if (DUMMY_SEED_EVENT_IDS.has(rawEvt.id) && !rawEvt.owner_id) {
      report.detected += 1;
      report.removed += 1;
      report.details.push(`dummy-seed-event:${rawEvt.id}`);
      continue;
    }
    const decompressed = decompressEventFromStorage(rawEvt);
    const dedupedImages = Array.isArray(decompressed.images)
      ? Array.from(new Set(decompressed.images.filter(Boolean)))
      : [];
    if (Array.isArray(decompressed.images) && dedupedImages.length !== decompressed.images.length) {
      report.detected += 1;
      report.merged += 1;
      report.details.push(`event-images:${decompressed.id}`);
    }
    const cleanEvt = compressEventForStorage({ ...decompressed, images: dedupedImages });
    const identityKey = `${cleanEvt.owner_id || "__public__"}|${normalizeIdentityText(cleanEvt.title)}|${normalizeIdentityText(cleanEvt.venue)}|${String(cleanEvt.date || "").trim()}|${String(cleanEvt.time || "").trim()}`;

    let matchIdx = eventIdMap.get(cleanEvt.id);
    if (matchIdx === undefined) matchIdx = eventKeyMap.get(identityKey);

    if (matchIdx === undefined) {
      const idx = keptEvents.length;
      keptEvents.push(cleanEvt);
      if (cleanEvt.id) eventIdMap.set(cleanEvt.id, idx);
      eventKeyMap.set(identityKey, idx);
    } else {
      report.detected += 1;
      report.removed += 1;
      report.merged += 1;
      const primary = keptEvents[matchIdx];
      const pDec = decompressEventFromStorage(primary);
      const dDec = decompressEventFromStorage(cleanEvt);
      const combinedImages = Array.from(
        new Set([...(pDec.images || []), ...(dDec.images || [])].filter(Boolean))
      ).slice(0, 2);
      keptEvents[matchIdx] = compressEventForStorage({
        ...dDec,
        ...pDec,
        images: combinedImages,
        required: Math.max(Number(pDec.required) || 0, Number(dDec.required) || 0),
        assigned: Math.max(Number(pDec.assigned) || 0, Number(dDec.assigned) || 0),
        crew_briefing: pDec.crew_briefing || dDec.crew_briefing || "",
        description: pDec.description || dDec.description || "",
      });
      const oldEventId = cleanEvt.id;
      const keepEventId = primary.id;
      if (oldEventId && keepEventId && oldEventId !== keepEventId) {
        for (const r of memoryStore.requests || []) {
          if (r.event_id === oldEventId) r.event_id = keepEventId;
          if (r.eventId === oldEventId) r.eventId = keepEventId;
        }
        for (const s of memoryStore.shifts || []) {
          if (s.event_id === oldEventId) s.event_id = keepEventId;
        }
        for (const p of memoryStore.organizerPayments || []) {
          if (p.event_id === oldEventId) p.event_id = keepEventId;
        }
        for (const p of memoryStore.crewPayouts || []) {
          if (p.event_id === oldEventId) p.event_id = keepEventId;
        }
        for (const n of memoryStore.paymentNotifications || []) {
          if (n.event_id === oldEventId) n.event_id = keepEventId;
        }
      }
      report.details.push(`event:${oldEventId}->${keepEventId}`);
    }
  }
  memoryStore.events = keptEvents;

  // 3. Deduplicate Staffing Requests (by id and Pending (event_id, organizer_id, duty))
  const rawRequests = Array.isArray(memoryStore.requests) ? memoryStore.requests : [];
  const seenReqKeys = new Set();
  const keptRequests = [];
  for (const r of rawRequests) {
    if (!r) continue;
    const eid = r.event_id || r.eventId;
    const oid = r.organizer_id || r.organizerId;
    const idKey = `id:${r.id}`;
    const pendingKey =
      r.status === "Pending" ? `pending:${eid}|${oid}|${normalizeIdentityText(r.duty)}` : null;
    if (seenReqKeys.has(idKey) || (pendingKey && seenReqKeys.has(pendingKey))) {
      report.detected += 1;
      report.removed += 1;
      report.details.push(`request:${r.id}`);
      continue;
    }
    seenReqKeys.add(idKey);
    if (pendingKey) seenReqKeys.add(pendingKey);
    keptRequests.push(r);
  }
  memoryStore.requests = keptRequests;

  // 4. Deduplicate Shifts (by id and active non-cancelled (worker_id, event_id))
  const rawShifts = Array.isArray(memoryStore.shifts) ? memoryStore.shifts : [];
  const seenShiftIds = new Set();
  const activeWorkerEventMap = new Map();
  const keptShifts = [];
  for (const rawS of rawShifts) {
    if (!rawS) continue;
    const dec = decompressShiftFromStorage(rawS);
    const dedupedImages = Array.isArray(dec.images)
      ? Array.from(new Set(dec.images.filter(Boolean)))
      : [];
    const s = compressShiftForStorage({ ...dec, images: dedupedImages });

    if (seenShiftIds.has(s.id)) {
      report.detected += 1;
      report.removed += 1;
      report.details.push(`shift-id:${s.id}`);
      continue;
    }
    seenShiftIds.add(s.id);

    if (s.status !== "Cancelled" && s.worker_id && s.event_id) {
      const pairKey = `${s.worker_id}|${s.event_id}`;
      const existingShift = activeWorkerEventMap.get(pairKey);
      if (existingShift) {
        report.detected += 1;
        report.removed += 1;
        for (const cp of memoryStore.crewPayouts || []) {
          if (cp.registration_id === s.id) cp.registration_id = existingShift.id;
        }
        report.details.push(`shift:${s.id}->${existingShift.id}`);
        continue;
      }
      activeWorkerEventMap.set(pairKey, s);
    }
    keptShifts.push(s);
  }
  memoryStore.shifts = keptShifts;

  // 5. Clean expired & duplicate sessions
  const nowSec = Math.floor(Date.now() / 1000);
  const seenSessionTokens = new Set();
  const rawSessions = Array.isArray(memoryStore.sessions) ? memoryStore.sessions : [];
  memoryStore.sessions = rawSessions.filter((sess) => {
    if (!sess || !sess.token_hash || (sess.expires_at && sess.expires_at <= nowSec)) {
      return false;
    }
    if (seenSessionTokens.has(sess.token_hash)) {
      report.detected += 1;
      report.removed += 1;
      return false;
    }
    seenSessionTokens.add(sess.token_hash);
    return true;
  });

  // 6. Deduplicate organizerPayments, crewPayouts, paymentNotifications
  const seenOrgPay = new Set();
  memoryStore.organizerPayments = (memoryStore.organizerPayments || []).filter((p) => {
    if (!p) return false;
    if (seenOrgPay.has(p.id) || (p.provider_transaction_id && seenOrgPay.has(`txn:${p.provider_transaction_id}`))) {
      report.detected += 1;
      report.removed += 1;
      return false;
    }
    seenOrgPay.add(p.id);
    if (p.provider_transaction_id) seenOrgPay.add(`txn:${p.provider_transaction_id}`);
    return true;
  });

  const seenPayouts = new Set();
  memoryStore.crewPayouts = (memoryStore.crewPayouts || []).filter((p) => {
    if (!p) return false;
    if (seenPayouts.has(p.id) || (p.registration_id && seenPayouts.has(`reg:${p.registration_id}`))) {
      report.detected += 1;
      report.removed += 1;
      return false;
    }
    seenPayouts.add(p.id);
    if (p.registration_id) seenPayouts.add(`reg:${p.registration_id}`);
    return true;
  });

  const seenNotifKeys = new Set();
  memoryStore.paymentNotifications = (memoryStore.paymentNotifications || []).filter((n) => {
    if (!n) return false;
    const key = `${n.user_id}|${n.event_id || ""}|${n.notification_type}|${normalizeIdentityText(n.title)}|${normalizeIdentityText(n.message)}`;
    if (seenNotifKeys.has(`id:${n.id}`) || (!n.is_read && seenNotifKeys.has(key))) {
      report.detected += 1;
      report.removed += 1;
      return false;
    }
    seenNotifKeys.add(`id:${n.id}`);
    if (!n.is_read) seenNotifKeys.add(key);
    return true;
  });

  report.preserved =
    memoryStore.users.length +
    memoryStore.events.length +
    memoryStore.requests.length +
    memoryStore.shifts.length +
    memoryStore.organizerPayments.length +
    memoryStore.crewPayouts.length +
    memoryStore.paymentNotifications.length;

  return report;
}

export function syncConfiguredAdminAccount() {
  let adminUser = memoryStore.users.find((u) => u.id === "admin-root");
  if (!adminUser) {
    const { salt, hash } = hashPassword(ENV.ADMIN_SEED_PASSWORD);
    adminUser = {
      id: "admin-root",
      name: "SANGAM Administrator",
      email: ENV.ADMIN_EMAIL,
      role: "admin",
      phone: "9845012345",
      password_salt: salt,
      password_hash: hash,
      available: false,
      available_dates: [],
      verified: true,
      email_verified: true,
      preferred_language: "en",
      warnings: 0,
      warning_reason: null,
      suspended_until: null,
      created_at: new Date().toISOString(),
    };
    memoryStore.users.unshift(adminUser);
    return { updated: true, adminUser };
  }

  let updated = false;
  if (process.env.ADMIN_EMAIL) {
    const targetEmail = ENV.ADMIN_EMAIL;
    if (adminUser.email.toLowerCase() !== targetEmail) {
      adminUser.email = targetEmail;
      updated = true;
    }
  }

  const configuredPassword = process.env.ADMIN_PASSWORD || process.env.ADMIN_SEED_PASSWORD;
  if (configuredPassword && !verifyPassword(configuredPassword, adminUser.password_salt, adminUser.password_hash)) {
    const { salt, hash } = hashPassword(configuredPassword);
    adminUser.password_salt = salt;
    adminUser.password_hash = hash;
    updated = true;
  }

  if (updated) {
    memoryStore.sessions = memoryStore.sessions.filter((s) => s.user_id !== "admin-root");
  }
  return { updated, adminUser };
}

/**
 * Ensures the configured root administrator exists in local store, Supabase Auth,
 * and public.users (if available) without creating duplicate admin accounts.
 */
export async function ensureConfiguredAdminProvisioned() {
  const { updated, adminUser } = syncConfiguredAdminAccount();
  if (updated) {
    saveCompressedStore(true);
  }
  if (!adminUser) return null;

  if (isSupabaseConfigured && !ENV.IS_TEST) {
    const rawPass = process.env.ADMIN_PASSWORD || process.env.ADMIN_SEED_PASSWORD;
    if (supabase?.auth?.admin && rawPass) {
      await upsertSupabaseAuthUser(adminUser, { rawPassword: rawPass }).catch(() => { });
    }
    if (isTableAvailable("users")) {
      await withTimeout(
        supabase.from("users").upsert(
          {
            id: adminUser.id,
            name: adminUser.name,
            email: adminUser.email,
            phone: adminUser.phone || null,
            role: "admin",
            password_hash: adminUser.password_hash,
            password_salt: adminUser.password_salt,
            available: false,
            available_dates: [],
            verified: true,
            email_verified: true,
            preferred_language: adminUser.preferred_language || "en",
          },
          { onConflict: "id" }
        ),
        2500
      ).catch(() => { });
    }
  }

  return adminUser;
}

if (!ENV.IS_TEST) {
  const loaded = loadCompressedSnapshot(COMPRESSED_STORE_PATH, memoryStore);
  const dedupeReport = deduplicateMemoryStore();
  const adminSync = syncConfiguredAdminAccount();
  if (!loaded || dedupeReport.removed > 0 || dedupeReport.merged > 0 || adminSync.updated) {
    persistCompressedSnapshotSync(COMPRESSED_STORE_PATH, memoryStore);
    if (dedupeReport.removed > 0 || dedupeReport.merged > 0) {
      logger.info("Compressed store deduplication completed", dedupeReport);
    }
    if (adminSync.updated) {
      logger.info("Synchronized root administrator credentials from environment configuration.");
    }
  }
}

export { supabase, isSupabaseConfigured };

function withTimeout(promise, ms = 12000) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("Database query timeout")), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

function runBgQuery(queryPromiseLike, label = "supabase") {
  void Promise.resolve(queryPromiseLike).catch((err) => {
    logger.warn(`${label} async query error`, { error: err?.message });
  });
}

const missingTables = new Map();

export function getDatabaseStatus() {
  const missing = Array.from(missingTables.keys());
  let mode = "local-compressed-store";
  if (isSupabaseConfigured) {
    mode = missing.length > 0 ? "supabase-schema-missing" : "supabase";
  } else if (ENV.DATABASE_URL || process.env.DATABASE_URL) {
    mode = "render-postgresql";
  }
  return {
    mode,
    missingTables: missing,
    usersLoaded: memoryStore.users.length,
    customAdminEmailSet: Boolean(process.env.ADMIN_EMAIL?.trim()),
    customAdminPasswordSet: Boolean(process.env.ADMIN_PASSWORD || process.env.ADMIN_SEED_PASSWORD),
  };
}

function isTableAvailable(tableName) {
  if (!missingTables.has(tableName)) return true;
  const checkedAt = missingTables.get(tableName);
  if (Date.now() - checkedAt > 5 * 60 * 1000) {
    missingTables.delete(tableName);
    return true;
  }
  return false;
}

function handleSupabaseError(tableName, error) {
  if (
    error &&
    (error.code === "PGRST205" ||
      error.message?.includes("schema cache") ||
      error.message?.includes("Could not find the table") ||
      error.code === "42P01")
  ) {
    missingTables.set(tableName, Date.now());
  }
}

if ((isSupabaseConfigured || ENV.DATABASE_URL || process.env.SUPABASE_DB_URL) && !ENV.IS_TEST) {
  setTimeout(async () => {
    const syncAuthDirectory = async () => {
      if (!isSupabaseConfigured || !supabase?.auth?.admin) return;
      const configuredAdminPass = process.env.ADMIN_PASSWORD || process.env.ADMIN_SEED_PASSWORD;
      const adminUser = memoryStore.users.find((u) => u.id === "admin-root");
      if (adminUser && process.env.ADMIN_EMAIL && configuredAdminPass) {
        await upsertSupabaseAuthUser(adminUser, { rawPassword: configuredAdminPass });
      }

      try {
        const { data, error } = await withTimeout(
          supabase.auth.admin.listUsers({ page: 1, perPage: 1000 }),
          12000
        );
        if (!error && Array.isArray(data?.users)) {
          let changed = false;
          for (const au of data.users) {
            const normEmail = (au.email || "").toLowerCase();
            if (!normEmail) continue;
            const meta = au.user_metadata || {};
            const normAuPhone = normalizePhone10(meta.phone || au.phone);
            const existing = memoryStore.users.find(
              (u) =>
                u.email.toLowerCase() === normEmail ||
                (meta.app_user_id && u.id === meta.app_user_id) ||
                (normAuPhone && normalizePhone10(u.phone) === normAuPhone)
            );
            if (!existing) {
              const { salt, hash } = hashPassword(crypto.randomBytes(16).toString("hex"));
              const role = ["worker", "organizer", "admin"].includes(meta.role) ? meta.role : "worker";
              memoryStore.users.push({
                id: meta.app_user_id || `user-${au.id}`,
                supabase_auth_id: au.id,
                name: meta.name || normEmail.split("@")[0],
                email: normEmail,
                phone: meta.phone || au.phone || null,
                role,
                password_salt: salt,
                password_hash: hash,
                available: Boolean(meta.available),
                available_dates: Array.isArray(meta.available_dates) ? meta.available_dates : [],
                verified: meta.verified !== undefined ? Boolean(meta.verified) : role === "admin",
                email_verified: Boolean(au.email_confirmed_at),
                preferred_language: meta.preferred_language || "en",
                avatar_url: meta.avatar_url || null,
                warnings: 0,
                warning_reason: null,
                suspended_until: null,
                created_at: au.created_at || new Date().toISOString(),
              });
              changed = true;
            } else {
              if (!existing.supabase_auth_id) {
                existing.supabase_auth_id = au.id;
                changed = true;
              }
              if (meta.app_user_id === "admin-root" && !process.env.ADMIN_EMAIL && existing.email.toLowerCase() !== normEmail) {
                const { salt: randSalt, hash: randHash } = hashPassword(crypto.randomBytes(16).toString("hex"));
                existing.email = normEmail;
                existing.role = "admin";
                existing.verified = true;
                existing.password_salt = randSalt;
                existing.password_hash = randHash;
                changed = true;
              }
              if (!existing.avatar_url && meta.avatar_url) {
                existing.avatar_url = meta.avatar_url;
                changed = true;
              }
            }
          }
          if (changed) saveCompressedStore(true);
        }
      } catch (err) {
        logger.warn("Supabase Auth directory sync skipped", { error: err?.message });
      }
    };

    const syncPublicSchemaTables = async () => {
      await ensurePostgresSchema();
      if (!isSupabaseConfigured || !supabase) return;

      const tables = [
        "users",
        "sessions",
        "events",
        "shifts",
        "staffing_requests",
        "organizer_payments",
        "crew_payouts",
        "payment_audit_logs",
        "payment_notifications",
      ];
      await Promise.all(
        tables.map(async (table) => {
          try {
            const { error } = await withTimeout(
              supabase.from(table).select("*").limit(1),
              8000
            );
            if (error) {
              handleSupabaseError(table, error);
            } else {
              missingTables.delete(table);
            }
          } catch {
            missingTables.set(table, Date.now());
          }
        })
      );

      if (missingTables.size > 0) {
        logger.warn(
          "Supabase public schema tables are not created yet. Run backend/supabase-schema.sql in Supabase SQL Editor or set DATABASE_URL to auto-provision.",
          { missingTables: Array.from(missingTables.keys()) }
        );
      }

      // Sync initial/local records into Supabase public tables whenever tables exist
      if (isTableAvailable("users")) {
        try {
          for (const u of memoryStore.users) {
            await withTimeout(
              supabase.from("users").upsert(
                {
                  id: u.id,
                  name: u.name,
                  email: u.email,
                  phone: u.phone || null,
                  role: u.role,
                  password_hash: u.password_hash,
                  password_salt: u.password_salt,
                  available: Boolean(u.available),
                  available_dates: parseDateList(u.available_dates),
                  verified: Boolean(u.verified),
                  email_verified: Boolean(u.email_verified),
                  preferred_language: u.preferred_language || "en",
                  avatar_url: u.avatar_url || null,
                  warnings: Number(u.warnings) || 0,
                  warning_reason: u.warning_reason || null,
                  suspended_until: u.suspended_until || null,
                },
                { onConflict: "id", ignoreDuplicates: u.id !== "admin-root" }
              ),
              5000
            );
          }
        } catch (err) {
          logger.warn("Supabase initial user table sync skipped", { error: err?.message });
        }
      }

      if (isTableAvailable("events") && memoryStore.events.length > 0) {
        try {
          for (const evt of memoryStore.events) {
            await withTimeout(
              supabase.from("events").upsert(evt, { onConflict: "id", ignoreDuplicates: true }),
              5000
            );
          }
        } catch (err) {
          logger.warn("Supabase initial event table sync skipped", { error: err?.message });
        }
      }
    };

    await syncAuthDirectory();
    await syncPublicSchemaTables();
  }, 400);
}

function sanitizeUserForClient(u) {
  if (!u) return null;
  const rawDates = u.available_dates;
  const availableDates = Array.isArray(rawDates)
    ? rawDates
    : typeof rawDates === "string"
      ? (() => {
        try {
          return JSON.parse(rawDates || "[]");
        } catch {
          return [];
        }
      })()
      : [];

  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone || undefined,
    role: u.role,
    available: Boolean(u.available),
    availableDates,
    warnings: Number(u.warnings) || 0,
    warningReason: u.warning_reason || null,
    suspendedUntil: u.suspended_until || null,
    verified: u.verified !== undefined ? Boolean(u.verified) : u.role === "admin",
    emailVerified: u.email_verified !== undefined ? Boolean(u.email_verified) : u.role === "admin",
    preferredLanguage: u.preferred_language || "en",
    avatarUrl: u.avatar_url || u.avatarUrl || undefined,
  };
}

export async function getPublicEvents({ search = "", duty = "all" } = {}) {
  let list = [];
  if (isSupabaseConfigured && isTableAvailable("events")) {
    try {
      const { data, error } = await withTimeout(
        supabase
          .from("events")
          .select("*")
          .eq("status", "Published")
          .order("date", { ascending: true }),
        1500
      );
      if (error) {
        handleSupabaseError("events", error);
        list = memoryStore.events.filter((e) => e.status === "Published");
      } else {
        const evtMap = new Map();
        for (const e of data || []) evtMap.set(e.id, e);
        for (const e of memoryStore.events) {
          if (e.status === "Published" && !evtMap.has(e.id)) evtMap.set(e.id, e);
        }
        list = Array.from(evtMap.values());
      }
    } catch {
      list = memoryStore.events.filter((e) => e.status === "Published");
    }
  } else {
    list = memoryStore.events.filter((e) => e.status === "Published");
  }

  let filtered = list;
  if (search && search.trim()) {
    const q = search.toLowerCase().trim();
    filtered = filtered.filter(
      (e) =>
        e.title?.toLowerCase().includes(q) ||
        e.venue?.toLowerCase().includes(q) ||
        e.duty?.toLowerCase().includes(q)
    );
  }
  if (duty && duty !== "all") {
    filtered = filtered.filter((e) => e.duty?.toLowerCase() === duty.toLowerCase());
  }

  // Deduplicate public events by id & strip confidential fields
  const uniqueEventsMap = new Map();
  for (const e of filtered) {
    if (!e?.id || uniqueEventsMap.has(e.id)) continue;
    const hydrated = decompressEventFromStorage(e);
    const {
      crew_briefing: _privateBriefing,
      checkin_code: _privateCode,
      ...publicDetails
    } = hydrated;
    uniqueEventsMap.set(e.id, {
      ...publicDetails,
      images: Array.isArray(publicDetails.images)
        ? Array.from(new Set(publicDetails.images.filter(Boolean)))
        : [],
    });
  }
  return Array.from(uniqueEventsMap.values());
}

function hydrateUserFromSupabaseAuth(au) {
  if (!au?.email) return null;
  const normEmail = au.email.trim().toLowerCase();
  const meta = au.user_metadata || {};
  const normAuPhone = normalizePhone10(meta.phone || au.phone);
  const existing = memoryStore.users.find(
    (u) =>
      u.email.toLowerCase() === normEmail ||
      (meta.app_user_id && u.id === meta.app_user_id) ||
      (normAuPhone && normalizePhone10(u.phone) === normAuPhone)
  );
  if (existing) {
    if (!existing.supabase_auth_id) existing.supabase_auth_id = au.id;
    return existing;
  }
  const { salt, hash } = hashPassword(crypto.randomBytes(16).toString("hex"));
  const role = ["worker", "organizer", "admin"].includes(meta.role) ? meta.role : "worker";
  const hydrated = {
    id: meta.app_user_id || `user-${au.id}`,
    supabase_auth_id: au.id,
    name: meta.name || normEmail.split("@")[0],
    email: normEmail,
    phone: normAuPhone || meta.phone || au.phone || null,
    role,
    password_salt: salt,
    password_hash: hash,
    available: Boolean(meta.available),
    available_dates: Array.isArray(meta.available_dates) ? meta.available_dates : [],
    verified: meta.verified !== undefined ? Boolean(meta.verified) : role === "admin",
    email_verified: Boolean(au.email_confirmed_at),
    preferred_language: meta.preferred_language || "en",
    avatar_url: meta.avatar_url || null,
    warnings: 0,
    warning_reason: null,
    suspended_until: null,
    created_at: au.created_at || new Date().toISOString(),
  };
  memoryStore.users.push(hydrated);
  saveCompressedStore();
  return hydrated;
}

export async function findUserByPhone(phone) {
  const p10 = normalizePhone10(phone);
  if (!p10) return null;

  const memUser = memoryStore.users.find((u) => normalizePhone10(u.phone) === p10);
  if (memUser) return memUser;

  if (isSupabaseConfigured && isTableAvailable("users")) {
    try {
      const { data, error } = await withTimeout(
        supabase.from("users").select("*").ilike("phone", `%${p10}`).limit(5),
        2500
      );
      if (error) {
        handleSupabaseError("users", error);
      } else if (Array.isArray(data)) {
        const matched = data.find((row) => normalizePhone10(row.phone) === p10);
        if (matched) {
          if (!memoryStore.users.some((u) => u.id === matched.id)) {
            memoryStore.users.push(matched);
          }
          return matched;
        }
      }
    } catch (err) {
      logger.warn("findUserByPhone supabase error", { error: err?.message });
    }
  }

  if (isSupabaseConfigured && supabase?.auth?.admin && !ENV.IS_TEST) {
    try {
      const { data, error } = await withTimeout(
        supabase.auth.admin.listUsers({ page: 1, perPage: 1000 }),
        4000
      );
      if (!error && Array.isArray(data?.users)) {
        const found = data.users.find(
          (au) => normalizePhone10(au.user_metadata?.phone || au.phone) === p10
        );
        if (found) return hydrateUserFromSupabaseAuth(found);
      }
    } catch {
      // Ignore auth directory fallback timeout
    }
  }

  return null;
}

export async function findUserByEmail(email) {
  const normalized = email.trim().toLowerCase();

  const memUser = memoryStore.users.find((u) => u.email.toLowerCase() === normalized);
  if (memUser) return memUser;

  if (isSupabaseConfigured && isTableAvailable("users")) {
    try {
      const { data, error } = await withTimeout(
        supabase.from("users").select("*").ilike("email", normalized).maybeSingle(),
        2500
      );
      if (error) {
        handleSupabaseError("users", error);
      } else if (data) {
        if (!memoryStore.users.some((u) => u.id === data.id)) {
          memoryStore.users.push(data);
        }
        return data;
      }
    } catch (err) {
      logger.warn("findUserByEmail supabase error", { error: err?.message });
    }
  }

  if (isSupabaseConfigured && supabase?.auth?.admin && !ENV.IS_TEST) {
    try {
      const { data, error } = await withTimeout(
        supabase.auth.admin.listUsers({ page: 1, perPage: 1000 }),
        4000
      );
      if (!error && Array.isArray(data?.users)) {
        const found = data.users.find((au) => (au.email || "").toLowerCase() === normalized);
        if (found) return hydrateUserFromSupabaseAuth(found);
      }
    } catch {
      // Ignore auth directory fallback timeout
    }
  }

  return null;
}

export async function findUserById(id) {
  const memUser = memoryStore.users.find((u) => u.id === id);
  if (memUser) return memUser;

  if (isSupabaseConfigured && isTableAvailable("users")) {
    try {
      const { data, error } = await withTimeout(
        supabase.from("users").select("*").eq("id", id).maybeSingle(),
        2500
      );
      if (error) {
        handleSupabaseError("users", error);
      } else if (data) {
        if (!memoryStore.users.some((u) => u.id === data.id)) {
          memoryStore.users.push(data);
        }
        return data;
      }
    } catch (err) {
      logger.warn("findUserById supabase error", { error: err?.message });
    }
  }

  return null;
}

function buildAuthUserMetadata(user) {
  return {
    app_user_id: user.id,
    name: user.name,
    role: user.role,
    phone: user.phone || null,
    avatar_url: user.avatar_url || null,
    preferred_language: user.preferred_language || "en",
    available: Boolean(user.available),
    available_dates: Array.isArray(user.available_dates) ? user.available_dates : [],
    verified: Boolean(user.verified),
    age_confirmed: Boolean(user.age_confirmed),
    policy_accepted_at: user.policy_accepted_at || null,
  };
}

async function upsertSupabaseAuthUser(user, { rawPassword, previousEmail } = {}) {
  if (!isSupabaseConfigured || !supabase?.auth?.admin || ENV.IS_TEST) return;
  try {
    let authId = user.supabase_auth_id || null;
    const lookupEmail = (previousEmail || user.email || "").trim().toLowerCase();
    const user_metadata = buildAuthUserMetadata(user);
    const isFreshSignup = Boolean(rawPassword && !previousEmail && !authId);

    if (isFreshSignup) {
      const { data, error } = await withTimeout(
        supabase.auth.admin.createUser({
          email: user.email,
          password: rawPassword,
          email_confirm: true,
          user_metadata,
        }),
        4500
      );
      if (!error && data?.user?.id) {
        user.supabase_auth_id = data.user.id;
        saveCompressedStore(true);
        return;
      }
      if (error && error.message?.toLowerCase().includes("fetch failed")) {
        logger.warn("Supabase Auth unreachable (fetch failed) — verify SUPABASE_URL and project status", {
          error: error.message,
        });
        return;
      }
      if (error && !error.message?.toLowerCase().includes("already")) {
        logger.warn("Supabase Auth admin create warning, trying signUp fallback", {
          error: error.message,
        });
        const signUpRes = await withTimeout(
          supabase.auth.signUp({
            email: user.email,
            password: rawPassword,
            options: { data: user_metadata },
          }),
          4500
        );
        if (!signUpRes.error && signUpRes.data?.user?.id) {
          user.supabase_auth_id = signUpRes.data.user.id;
          saveCompressedStore(true);
          return;
        }
      }
    }

    if (!authId && (lookupEmail || user.id)) {
      const { data: listed } = await withTimeout(
        supabase.auth.admin.listUsers({ page: 1, perPage: 1000 }),
        4500
      );
      const found = listed?.users?.find(
        (u) =>
          (u.email || "").toLowerCase() === lookupEmail ||
          (user.id && u.user_metadata?.app_user_id === user.id)
      );
      if (found?.id) {
        authId = found.id;
        user.supabase_auth_id = authId;
      }
    }

    if (authId) {
      const updatePayload = {
        email: user.email,
        email_confirm: true,
        user_metadata,
      };
      if (rawPassword) updatePayload.password = rawPassword;
      const { error } = await withTimeout(
        supabase.auth.admin.updateUserById(authId, updatePayload),
        12000
      );
      if (error) {
        logger.warn("Supabase Auth user update warning", { error: error.message });
      } else {
        saveCompressedStore(true);
      }
      return;
    }

    const { data, error } = await withTimeout(
      supabase.auth.admin.createUser({
        email: user.email,
        password: rawPassword || crypto.randomBytes(16).toString("hex"),
        email_confirm: true,
        user_metadata,
      }),
      12000
    );
    if (!error && data?.user?.id) {
      user.supabase_auth_id = data.user.id;
      saveCompressedStore(true);
    } else if (error) {
      logger.warn("Supabase Auth user create warning", { error: error.message });
    }
  } catch (err) {
    logger.warn("Supabase Auth user sync skipped", { error: err?.message });
  }
}

export async function authenticateViaSupabaseAuth(email, password) {
  if (!isSupabaseConfigured || !supabase?.auth || ENV.IS_TEST) return null;
  const normalized = email.trim().toLowerCase();
  try {
    const { data, error } = await withTimeout(
      supabase.auth.signInWithPassword({ email: normalized, password }),
      7000
    );
    if (error || !data?.user) return null;

    const meta = data.user.user_metadata || {};
    const validRoles = ["worker", "organizer", "admin"];
    const resolvedRole = validRoles.includes(meta.role) ? meta.role : "worker";
    const { salt, hash } = hashPassword(password);

    const existing = memoryStore.users.find(
      (u) =>
        u.email.toLowerCase() === normalized ||
        (meta.app_user_id && u.id === meta.app_user_id)
    );
    if (existing) {
      existing.email = normalized;
      existing.role = resolvedRole;
      existing.supabase_auth_id = data.user.id;
      existing.password_salt = salt;
      existing.password_hash = hash;
      if (meta.name) existing.name = meta.name;
      if (meta.avatar_url !== undefined) existing.avatar_url = meta.avatar_url;
      if (meta.available !== undefined) existing.available = Boolean(meta.available);
      if (Array.isArray(meta.available_dates)) existing.available_dates = meta.available_dates;
      saveCompressedStore(true);
      return existing;
    }

    const hydratedUser = {
      id: meta.app_user_id || `user-${data.user.id}`,
      supabase_auth_id: data.user.id,
      name: meta.name || normalized.split("@")[0],
      email: normalized,
      phone: meta.phone || data.user.phone || null,
      role: resolvedRole,
      password_salt: salt,
      password_hash: hash,
      available: Boolean(meta.available),
      available_dates: Array.isArray(meta.available_dates) ? meta.available_dates : [],
      verified: meta.verified !== undefined ? Boolean(meta.verified) : resolvedRole === "admin",
      email_verified: Boolean(data.user.email_confirmed_at),
      preferred_language: meta.preferred_language || "en",
      avatar_url: meta.avatar_url || null,
      warnings: 0,
      warning_reason: null,
      suspended_until: null,
      created_at: data.user.created_at || new Date().toISOString(),
    };

    memoryStore.users.push(hydratedUser);
    saveCompressedStore(true);
    return hydratedUser;
  } catch (err) {
    logger.warn("Supabase Auth sign-in fallback error", { error: err?.message });
    return null;
  }
}

export async function createUser(userData, { skipDuplicateCheck = false } = {}) {
  const normalizedEmail = userData.email.trim().toLowerCase();
  const normalizedPhone = normalizePhone10(userData.phone);

  if (!skipDuplicateCheck) {
    const [dupByEmail, dupByPhone] = await Promise.all([
      findUserByEmail(normalizedEmail),
      normalizedPhone ? findUserByPhone(normalizedPhone) : Promise.resolve(null),
    ]);
    if (dupByEmail) {
      const err = new Error("An account with this email already exists. Please Log In instead.");
      err.statusCode = 409;
      throw err;
    }
    if (dupByPhone) {
      const err = new Error(
        "An account with this UPI mobile number already exists. Please Log In or reset your password."
      );
      err.statusCode = 409;
      throw err;
    }
  }

  const verificationToken = crypto.randomBytes(16).toString("hex");
  const user = {
    id: `user-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
    name: userData.name.trim(),
    email: normalizedEmail,
    phone: normalizedPhone || userData.phone || null,
    role: userData.role,
    password_salt: userData.password_salt,
    password_hash: userData.password_hash,
    available: false,
    available_dates: [],
    verified: false,
    email_verified: false,
    preferred_language: "en",
    avatar_url: null,
    supabase_auth_id: null,
    age_confirmed: userData.ageConfirmed !== false,
    policy_accepted_at: userData.policyAccepted === false ? null : new Date().toISOString(),
    warnings: 0,
    warning_reason: null,
    suspended_until: null,
    created_at: new Date().toISOString(),
  };

  memoryStore.users.push(user);
  memoryStore.emailVerificationTokens.push({
    token: verificationToken,
    userId: user.id,
    email: normalizedEmail,
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
  });
  saveCompressedStore(true);

  // Persist to Supabase Auth and public.users before returning 201 so login works across restarts
  const persistenceTasks = [
    upsertSupabaseAuthUser(user, { rawPassword: userData.rawPassword }).catch((err) => {
      logger.warn("createUser auth sync warning", { error: err?.message });
    }),
  ];

  if (isSupabaseConfigured && isTableAvailable("users")) {
    const insertPayload = {
      id: user.id,
      name: user.name,
      email: normalizedEmail,
      role: userData.role,
      password_salt: userData.password_salt,
      password_hash: userData.password_hash,
      available: false,
      available_dates: [],
      preferred_language: user.preferred_language || "en",
    };
    if (user.phone) insertPayload.phone = user.phone;
    persistenceTasks.push(
      withTimeout(
        supabase.from("users").upsert(insertPayload, { onConflict: "id" }).select().single(),
        4000
      )
        .then(({ data, error }) => {
          if (error) {
            handleSupabaseError("users", error);
          } else if (data) {
            const idx = memoryStore.users.findIndex((u) => u.id === user.id);
            if (idx !== -1) memoryStore.users[idx] = { ...memoryStore.users[idx], ...data };
            saveCompressedStore();
          }
        })
        .catch((err) => {
          logger.warn("createUser supabase table sync", { error: err?.message });
        })
    );
  }

  await Promise.allSettled(persistenceTasks);

  return user;
}

export async function createSession(tokenHash, userId, expiresAt) {
  memoryStore.sessions.push({
    token_hash: tokenHash,
    user_id: userId,
    expires_at: expiresAt,
  });
  saveCompressedStore(true);

  if (isSupabaseConfigured && isTableAvailable("sessions")) {
    supabase
      .from("sessions")
      .insert({
        token_hash: tokenHash,
        user_id: userId,
        expires_at: expiresAt,
      })
      .then(({ error }) => {
        if (error) handleSupabaseError("sessions", error);
      })
      .catch((err) => {
        logger.warn("Session persistence failed", { error: err?.message });
      });
  }
}

export async function getUserBySession(tokenHash) {
  const now = Math.floor(Date.now() / 1000);

  const sess = memoryStore.sessions.find(
    (s) => s.token_hash === tokenHash && s.expires_at > now
  );
  if (sess) {
    const memUser = memoryStore.users.find((u) => u.id === sess.user_id);
    if (memUser) return memUser;
  }

  if (isSupabaseConfigured && isTableAvailable("sessions")) {
    try {
      const { data, error } = await withTimeout(
        supabase
          .from("sessions")
          .select("user_id, expires_at, users(*)")
          .eq("token_hash", tokenHash)
          .gt("expires_at", now)
          .maybeSingle(),
        12000
      );
      if (error) {
        handleSupabaseError("sessions", error);
      } else if (data?.users) {
        if (!memoryStore.users.some((u) => u.id === data.users.id)) {
          memoryStore.users.push(data.users);
        }
        return data.users;
      }
    } catch (err) {
      logger.warn("getUserBySession supabase fallback", { error: err?.message });
    }
  }

  return null;
}

export async function deleteSession(tokenHash) {
  memoryStore.sessions = memoryStore.sessions.filter((s) => s.token_hash !== tokenHash);
  saveCompressedStore();
  if (isSupabaseConfigured && isTableAvailable("sessions")) {
    supabase
      .from("sessions")
      .delete()
      .eq("token_hash", tokenHash)
      .then(({ error }) => {
        if (error) handleSupabaseError("sessions", error);
      })
      .catch((err) => {
        logger.warn("deleteSession supabase error", { error: err?.message });
      });
  }
}

export async function getDashboardState(user, { fastLocal = false } = {}) {
  const role = user.role;

  let users = [];
  let events = [];
  let requests = [];
  let shifts = [];

  const canQuerySupabase =
    !fastLocal &&
    isSupabaseConfigured &&
    isTableAvailable("events") &&
    isTableAvailable("shifts");

  let supabaseLoaded = false;

  if (canQuerySupabase) {
    try {
      if (role === "admin") {
        const [uRes, eRes, rRes, sRes, authListRes] = await withTimeout(
          Promise.all([
            isTableAvailable("users")
              ? supabase.from("users").select("*").order("name")
              : Promise.resolve({ data: [] }),
            supabase.from("events").select("*").order("date"),
            isTableAvailable("staffing_requests")
              ? supabase.from("staffing_requests").select("*").order("created_at", { ascending: false })
              : Promise.resolve({ data: [] }),
            supabase.from("shifts").select("*").order("date"),
            supabase?.auth?.admin
              ? supabase.auth.admin.listUsers({ page: 1, perPage: 1000 }).catch(() => ({ data: null }))
              : Promise.resolve({ data: null }),
          ]),
          8000
        );
        if (uRes.error) handleSupabaseError("users", uRes.error);
        if (eRes.error) handleSupabaseError("events", eRes.error);
        if (rRes.error) handleSupabaseError("staffing_requests", rRes.error);
        if (sRes.error) handleSupabaseError("shifts", sRes.error);

        if (Array.isArray(authListRes?.data?.users)) {
          for (const au of authListRes.data.users) {
            hydrateUserFromSupabaseAuth(au);
          }
        }

        const userMap = new Map();
        for (const u of uRes.data || []) {
          const key = (u?.email || u?.id || "").trim().toLowerCase();
          if (key) userMap.set(key, sanitizeUserForClient(u));
        }
        for (const u of memoryStore.users) {
          const key = (u?.email || u?.id || "").trim().toLowerCase();
          if (key && !userMap.has(key)) {
            userMap.set(key, sanitizeUserForClient(u));
          }
        }
        users = Array.from(userMap.values());

        const evtMap = new Map();
        for (const e of eRes.data || []) evtMap.set(e.id, e);
        for (const e of memoryStore.events) {
          if (!evtMap.has(e.id)) evtMap.set(e.id, e);
        }
        events = Array.from(evtMap.values());

        const reqMap = new Map();
        for (const r of rRes.data || []) reqMap.set(r.id, r);
        for (const r of memoryStore.requests) {
          if (!reqMap.has(r.id)) reqMap.set(r.id, r);
        }
        requests = Array.from(reqMap.values());

        const shiftMap = new Map();
        for (const s of sRes.data || []) shiftMap.set(s.id, s);
        for (const s of memoryStore.shifts) {
          if (!shiftMap.has(s.id)) shiftMap.set(s.id, s);
        }
        shifts = Array.from(shiftMap.values());
        supabaseLoaded = true;
      } else if (role === "organizer") {
        const [uRes, eRes, rRes, sRes] = await withTimeout(
          Promise.all([
            isTableAvailable("users")
              ? supabase
                .from("users")
                .select("id, name, email, role, phone, avatar_url, available, available_dates, verified, warnings")
                .eq("role", "worker")
                .order("name")
              : Promise.resolve({ data: [] }),
            supabase
              .from("events")
              .select("*")
              .or(`owner_id.eq.${user.id},owner_id.is.null`)
              .order("date"),
            isTableAvailable("staffing_requests")
              ? supabase
                .from("staffing_requests")
                .select("*")
                .eq("organizer_id", user.id)
                .order("created_at", { ascending: false })
              : Promise.resolve({ data: [] }),
            supabase.from("shifts").select("*").order("date"),
          ]),
          6000
        );
        if (uRes.error) handleSupabaseError("users", uRes.error);
        if (eRes.error) handleSupabaseError("events", eRes.error);
        if (rRes.error) handleSupabaseError("staffing_requests", rRes.error);
        if (sRes.error) handleSupabaseError("shifts", sRes.error);

        const workerMap = new Map();
        for (const u of uRes.data || []) {
          if (u?.email) workerMap.set(u.email.toLowerCase(), sanitizeUserForClient(u));
        }
        for (const u of memoryStore.users) {
          if (u?.role === "worker") {
            const key = (u.email || u.id || "").toLowerCase();
            if (key && !workerMap.has(key)) workerMap.set(key, sanitizeUserForClient(u));
          }
        }
        users = Array.from(workerMap.values());
        const evtMap = new Map();
        for (const e of eRes.data || []) evtMap.set(e.id, e);
        for (const e of memoryStore.events) {
          if ((!e.owner_id || e.owner_id === user.id) && !evtMap.has(e.id)) {
            evtMap.set(e.id, e);
          }
        }
        events = Array.from(evtMap.values());
        requests = rRes.data || [];
        const eventIds = new Set(events.map((e) => e.id));
        shifts = (sRes.data || []).filter((s) => eventIds.has(s.event_id));
        supabaseLoaded = true;
      } else {
        const [eRes, sRes] = await withTimeout(
          Promise.all([
            supabase.from("events").select("*").eq("status", "Published").order("date"),
            supabase.from("shifts").select("*").eq("worker_id", user.id).order("date"),
          ]),
          6000
        );
        if (eRes.error) handleSupabaseError("events", eRes.error);
        if (sRes.error) handleSupabaseError("shifts", sRes.error);
        const evtMap = new Map();
        for (const e of eRes.data || []) evtMap.set(e.id, e);
        for (const e of memoryStore.events) {
          if (e.status === "Published" && !evtMap.has(e.id)) evtMap.set(e.id, e);
        }
        events = Array.from(evtMap.values());
        shifts = sRes.data || [];
        supabaseLoaded = true;
      }
    } catch (err) {
      logger.warn("Supabase dashboard query failed/timed out", { error: err?.message });
    }
  }

  // Fallback to memory store in local/dev/test mode or if Supabase is not configured
  if (!supabaseLoaded || (!ENV.IS_PRODUCTION && events.length === 0 && memoryStore.events.length > 0)) {
    if (role === "admin") {
      users = memoryStore.users.map(sanitizeUserForClient);
      events = memoryStore.events;
      requests = memoryStore.requests;
      shifts = memoryStore.shifts;
    } else if (role === "organizer") {
      users = memoryStore.users
        .filter((u) => u.role === "worker")
        .map(sanitizeUserForClient);
      events = memoryStore.events.filter((e) => e.owner_id === user.id || !e.owner_id);
      requests = memoryStore.requests.filter((r) => r.organizer_id === user.id);
      const eventIds = new Set(events.map((e) => e.id));
      shifts = memoryStore.shifts.filter((s) => eventIds.has(s.event_id));
    } else {
      events = memoryStore.events.filter((e) => e.status === "Published");
      shifts = memoryStore.shifts.filter((s) => s.worker_id === user.id);
    }
  }

  // Deduplicate events, shifts, and staffing requests across merged stores
  const dedupeById = (arr) => {
    const map = new Map();
    for (const item of arr || []) {
      if (item?.id && !map.has(item.id)) map.set(item.id, item);
    }
    return Array.from(map.values());
  };

  events = dedupeById(events);
  shifts = dedupeById(shifts);
  requests = dedupeById(requests);

  // Merge latest in-memory / Supabase-Auth worker updates (e.g. avatarUrl, phone, availability)
  if (role === "admin" || role === "organizer") {
    const mergedByEmail = new Map();
    for (const u of users) {
      mergedByEmail.set((u.email || u.id).toLowerCase(), u);
    }
    const memPool =
      role === "admin"
        ? memoryStore.users
        : memoryStore.users.filter((u) => u.role === "worker");
    for (const rawMem of memPool) {
      const sanitized = sanitizeUserForClient(rawMem);
      const key = (sanitized.email || sanitized.id).toLowerCase();
      const prev = mergedByEmail.get(key);
      mergedByEmail.set(
        key,
        prev
          ? {
            ...prev,
            ...sanitized,
            avatarUrl: sanitized.avatarUrl || prev.avatarUrl,
          }
          : sanitized
      );
    }
    users = Array.from(mergedByEmail.values());
  }

  // STRICT SECURITY:
  // Workers MUST NOT receive confidential `crew_briefing` or `checkin_code` on unapplied open events!
  // Transparently decompress stored event fields on read.
  const sanitizedEvents =
    role === "worker"
      ? events.map((rawEvt) => {
        const { crew_briefing: _cb, checkin_code: _cc, ...pubEvt } =
          decompressEventFromStorage(rawEvt);
        return pubEvt;
      })
      : events.map((rawEvt) => {
        const decompressed = decompressEventFromStorage(rawEvt);
        return {
          ...decompressed,
          checkin_code: decompressed.checkin_code || generateCheckinCode(decompressed.id),
        };
      });

  // Normalize shifts and strip briefing on cancelled shifts
  const normalizedShifts = shifts.map((rawShift) => {
    const s = decompressShiftFromStorage(rawShift);
    const linkedPayout = (memoryStore.crewPayouts || []).find((p) => p.registration_id === s.id);
    const payoutPaise =
      Number(s.agreed_wage_paise) > 0
        ? Number(s.agreed_wage_paise)
        : computeShiftPayoutPaise(
          s.reporting,
          s.endTime || s.end_time || "05:00 PM",
          s.duty
        );
    const derivedPayoutStatus = linkedPayout
      ? linkedPayout.status
      : s.status === "Did Not Attend" || s.status === "Cancelled"
        ? "NOT_ELIGIBLE"
        : s.payout_status || s.payoutStatus || "PENDING";

    const base = {
      ...s,
      endTime: s.endTime || s.end_time || "05:00 PM",
      end_time: s.end_time || s.endTime || "05:00 PM",
      attended: s.attended !== undefined ? s.attended : s.status === "Completed" ? true : null,
      paymentDelayed: Boolean(s.payment_delayed || s.paymentDelayed),
      payment_delayed: Boolean(s.payment_delayed || s.paymentDelayed),
      agreed_wage_paise: payoutPaise,
      agreedWagePaise: payoutPaise,
      assignment_status:
        s.assignment_status ||
        (s.status === "Cancelled"
          ? "CANCELLED"
          : s.status === "Accepted" || s.status === "Completed"
            ? "CONFIRMED"
            : "PENDING"),
      funding_status: s.funding_status || "UNFUNDED",
      confirmed_at: s.confirmed_at || null,
      funded_at: s.funded_at || null,
      payoutStatus: derivedPayoutStatus,
      payout_status: derivedPayoutStatus,
      payoutAmountPaise: payoutPaise,
      checkinAt: s.checkin_at || s.checkinAt || null,
      checkoutAt: s.checkout_at || s.checkoutAt || null,
      rating: s.rating || null,
      feedback: s.feedback || null,
    };

    if (role === "worker" && (s.status === "Cancelled" || s.status === "Did Not Attend")) {
      base.crew_briefing = "";
    }
    return base;
  });

  // Normalize staffing request field names consistently (`eventId`, `createdAt`)
  const normalizedRequests = requests.map((r) => ({
    ...r,
    eventId: r.eventId || r.event_id,
    organizerId: r.organizerId || r.organizer_id,
    createdAt: r.createdAt || r.created_at,
  }));

  const currentUserSafe = sanitizeUserForClient(user);

  return {
    user: currentUserSafe,
    data: {
      users,
      events: sanitizedEvents,
      requests: normalizedRequests,
      shifts: normalizedShifts,
      available: Boolean(user.available),
      availableDates: currentUserSafe.availableDates,
    },
  };
}

export async function createEvent(eventData, ownerId) {
  const cleanTitle = normalizeIdentityText(eventData.title);
  const cleanVenue = normalizeIdentityText(eventData.venue);
  const cleanDate = String(eventData.date || "").trim();
  const cleanTime = String(eventData.time || "").trim();

  const existingDuplicate = memoryStore.events.find(
    (e) =>
      (e.owner_id || null) === (ownerId || null) &&
      normalizeIdentityText(e.title) === cleanTitle &&
      normalizeIdentityText(e.venue) === cleanVenue &&
      String(e.date || "").trim() === cleanDate &&
      String(e.time || "").trim() === cleanTime
  );
  if (existingDuplicate) {
    const err = new Error(
      `An identical event "${existingDuplicate.title}" at ${existingDuplicate.venue} on ${existingDuplicate.date} (${existingDuplicate.time}) already exists.`
    );
    err.statusCode = 409;
    throw err;
  }

  const dedupedImages = Array.isArray(eventData.images)
    ? Array.from(new Set(eventData.images.filter(Boolean))).slice(0, 2)
    : [];

  const id = `event-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`;
  const defaultRatePaise =
    Number(eventData.defaultCrewRatePaise) > 0
      ? Math.trunc(Number(eventData.defaultCrewRatePaise))
      : Number(eventData.ratePerWorkerInr) > 0
        ? Math.round(Number(eventData.ratePerWorkerInr) * 100)
        : computeShiftPayoutPaise(cleanTime, eventData.endTime || "18:00", eventData.duty);

  const newEvent = compressEventForStorage({
    id,
    title: eventData.title.trim(),
    venue: eventData.venue.trim(),
    address: eventData.address || `${eventData.venue.trim()}, Bengaluru, Karnataka`,
    date: cleanDate,
    time: cleanTime,
    end_time: eventData.endTime || "18:00",
    duty: eventData.duty,
    required: Number(eventData.required),
    assigned: 0,
    default_crew_rate_paise: defaultRatePaise,
    currency: "INR",
    commission_bps_snapshot: 500,
    status: eventData.status || "Published",
    owner_id: ownerId,
    checkin_code: generateCheckinCode(id),
    images: dedupedImages,
    crew_briefing: eventData.crew_briefing || "",
    description: eventData.description || "",
  });

  memoryStore.events.unshift(newEvent);
  saveCompressedStore();

  if (isSupabaseConfigured && isTableAvailable("events")) {
    try {
      const owner = memoryStore.users.find((u) => u.id === ownerId);
      if (owner && isTableAvailable("users")) {
        await withTimeout(
          supabase.from("users").upsert(
            {
              id: owner.id,
              name: owner.name,
              email: owner.email,
              phone: owner.phone || null,
              role: owner.role,
              password_hash: owner.password_hash,
              password_salt: owner.password_salt,
              available: Boolean(owner.available),
              available_dates: parseDateList(owner.available_dates),
              verified: Boolean(owner.verified),
              email_verified: Boolean(owner.email_verified),
              preferred_language: owner.preferred_language || "en",
              avatar_url: owner.avatar_url || null,
            },
            { onConflict: "id", ignoreDuplicates: true }
          ),
          1500
        ).catch(() => { });
      }
      const { data, error } = await withTimeout(
        supabase.from("events").insert(newEvent).select().single(),
        2500
      );
      if (!error && data) return decompressEventFromStorage(data);
    } catch (err) {
      logger.warn("createEvent supabase fallback", { error: err?.message });
    }
  }

  return decompressEventFromStorage(newEvent);
}

export async function updateOrganizerEvent(eventId, changes, actorUser) {
  const event = memoryStore.events.find((e) => e.id === eventId);
  if (!event) {
    const err = new Error("Event not found.");
    err.statusCode = 404;
    throw err;
  }

  if (
    actorUser.role !== "admin" &&
    event.owner_id &&
    event.owner_id !== actorUser.id
  ) {
    const err = new Error("You do not have permission to edit another organizer's event.");
    err.statusCode = 403;
    throw err;
  }

  // Organizers cannot self-approve a rejected/pending event status
  const allowedChanges = { ...changes };
  if (actorUser.role !== "admin") {
    delete allowedChanges.status;
  }
  if (allowedChanges.ratePerWorkerInr !== undefined) {
    allowedChanges.default_crew_rate_paise = Math.round(Number(allowedChanges.ratePerWorkerInr) * 100);
    delete allowedChanges.ratePerWorkerInr;
  }
  // Never mutate agreed_wage_paise on already created/confirmed shifts when editing event rate
  if (allowedChanges.description !== undefined) {
    allowedChanges.description = compressValue(allowedChanges.description || "");
  }
  if (allowedChanges.crew_briefing !== undefined) {
    allowedChanges.crew_briefing = compressValue(allowedChanges.crew_briefing || "");
  }
  if (Array.isArray(allowedChanges.images)) {
    allowedChanges.images = compressStringArray(allowedChanges.images.slice(0, 2));
  }

  Object.assign(event, allowedChanges);

  // Sync updated crew briefing across any active non-cancelled shifts for this event
  if (allowedChanges.crew_briefing !== undefined) {
    for (const s of memoryStore.shifts) {
      if (s.event_id === eventId && s.status !== "Cancelled") {
        s.crew_briefing = allowedChanges.crew_briefing;
      }
    }
  }

  saveCompressedStore();

  if (isSupabaseConfigured && isTableAvailable("events")) {
    try {
      const { data } = await withTimeout(
        supabase.from("events").update(allowedChanges).eq("id", eventId).select().single(),
        1500
      );
      if (data) return decompressEventFromStorage(data);
    } catch (err) {
      logger.warn("updateOrganizerEvent supabase fallback", { error: err?.message });
    }
  }
  return decompressEventFromStorage(event);
}

export async function createStaffingRequest(reqData, organizerId, actorRole = "organizer") {
  const event = memoryStore.events.find((e) => e.id === reqData.eventId);
  if (!event) {
    const err = new Error("Selected event not found.");
    err.statusCode = 404;
    throw err;
  }
  if (actorRole !== "admin" && event.owner_id && event.owner_id !== organizerId) {
    const err = new Error("You can only dispatch staffing requests for your own events.");
    err.statusCode = 403;
    throw err;
  }

  const duplicatePendingReq = memoryStore.requests.find(
    (r) =>
      (r.event_id || r.eventId) === reqData.eventId &&
      (r.organizer_id || r.organizerId) === organizerId &&
      r.status === "Pending" &&
      normalizeIdentityText(r.duty) === normalizeIdentityText(reqData.duty)
  );
  if (duplicatePendingReq) {
    const err = new Error(
      `A pending staffing request for "${reqData.duty}" on this event already exists.`
    );
    err.statusCode = 409;
    throw err;
  }

  const ratePaise =
    Number(reqData.ratePerWorkerPaise) > 0
      ? Math.trunc(Number(reqData.ratePerWorkerPaise))
      : Number(reqData.ratePerWorkerInr) > 0
        ? Math.round(Number(reqData.ratePerWorkerInr) * 100)
        : Number(event.default_crew_rate_paise) || null;

  const newReq = {
    id: `req-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`,
    event_id: reqData.eventId,
    eventId: reqData.eventId,
    organizer_id: organizerId,
    quantity: Number(reqData.quantity),
    duty: reqData.duty,
    rate_per_worker_paise: ratePaise,
    status: "Pending",
    created_at: new Date().toISOString().split("T")[0],
    createdAt: new Date().toISOString().split("T")[0],
  };

  memoryStore.requests.unshift(newReq);
  saveCompressedStore();

  if (isSupabaseConfigured && isTableAvailable("staffing_requests")) {
    try {
      const dbPayload = {
        id: newReq.id,
        event_id: newReq.event_id,
        organizer_id: newReq.organizer_id,
        quantity: newReq.quantity,
        duty: newReq.duty,
        rate_per_worker_paise: newReq.rate_per_worker_paise,
        status: newReq.status,
        created_at: newReq.created_at,
      };
      const { data, error } = await withTimeout(
        supabase.from("staffing_requests").insert(dbPayload).select().single(),
        1500
      );
      if (!error && data) return { ...data, eventId: data.event_id, createdAt: data.created_at };
    } catch (err) {
      logger.warn("createStaffingRequest supabase fallback", { error: err?.message });
    }
  }

  return newReq;
}

export async function cancelStaffingRequest(requestId, organizerId, actorRole = "organizer") {
  const req = memoryStore.requests.find((r) => r.id === requestId);
  if (!req) {
    const err = new Error("Staffing request not found.");
    err.statusCode = 404;
    throw err;
  }
  if (actorRole !== "admin" && req.organizer_id !== organizerId) {
    const err = new Error("You are not authorized to cancel another organizer's staffing request.");
    err.statusCode = 403;
    throw err;
  }
  req.status = "Cancelled";
  saveCompressedStore();

  if (isSupabaseConfigured && isTableAvailable("staffing_requests")) {
    try {
      await supabase
        .from("staffing_requests")
        .update({ status: "Cancelled" })
        .eq("id", requestId);
    } catch (err) {
      logger.warn("cancelStaffingRequest supabase error", { error: err?.message });
    }
  }
  return req;
}

export async function updateShiftStatus(shiftId, status, actorUser) {
  const shift = memoryStore.shifts.find((s) => s.id === shiftId);
  if (!shift) {
    const err = new Error("Shift not found.");
    err.statusCode = 404;
    throw err;
  }

  if (actorUser.role === "worker") {
    if (shift.worker_id !== actorUser.id) {
      const err = new Error("Forbidden: You can only update your own assigned shifts.");
      err.statusCode = 403;
      throw err;
    }
    if (!["Accepted", "Reporting"].includes(status)) {
      const err = new Error("Workers can only transition to Accepted or Reporting status.");
      err.statusCode = 403;
      throw err;
    }
  }

  shift.status = status;
  saveCompressedStore();

  if (isSupabaseConfigured && isTableAvailable("shifts")) {
    try {
      await supabase.from("shifts").update({ status }).eq("id", shiftId);
    } catch (err) {
      logger.warn("updateShiftStatus supabase error", { error: err?.message });
    }
  }
  return shift;
}

export async function workerCheckInOut(workerId, shiftId, action, checkinCode) {
  const shift = memoryStore.shifts.find((s) => s.id === shiftId);
  if (!shift) {
    const err = new Error("Shift not found.");
    err.statusCode = 404;
    throw err;
  }
  if (shift.worker_id !== workerId) {
    const err = new Error("You are not authorized to modify this shift.");
    err.statusCode = 403;
    throw err;
  }
  if (shift.status === "Cancelled" || shift.status === "Did Not Attend") {
    const err = new Error(`Cannot check ${action} on a ${shift.status} shift.`);
    err.statusCode = 400;
    throw err;
  }

  const event = memoryStore.events.find((e) => e.id === shift.event_id);
  if (action === "in" && checkinCode && event) {
    const expected = event.checkin_code || generateCheckinCode(event.id);
    if (checkinCode.trim().toUpperCase() !== expected) {
      const err = new Error("Invalid Event Check-In Code. Ask your event organizer for the on-site QR/code.");
      err.statusCode = 422;
      throw err;
    }
  }

  const nowIso = new Date().toISOString();
  if (action === "in") {
    shift.checkin_at = nowIso;
    shift.checkinAt = nowIso;
    shift.status = "Reporting";
  } else {
    if (!shift.checkin_at && !shift.checkinAt) {
      shift.checkin_at = nowIso;
      shift.checkinAt = nowIso;
    }
    shift.checkout_at = nowIso;
    shift.checkoutAt = nowIso;
    // Checking out marks timesheet ready for organizer attendance approval (or Reporting until approved)
    if (shift.status !== "Completed") {
      shift.status = "Reporting";
    }
  }

  saveCompressedStore();

  if (isSupabaseConfigured && isTableAvailable("shifts")) {
    runBgQuery(
      supabase.from("shifts").update({ status: shift.status }).eq("id", shift.id),
      "workerCheckInOut"
    );
  }

  return shift;
}

export async function updateWorkerAvailability(userId, { available, availableDates }) {
  const cleanDates =
    availableDates !== undefined
      ? Array.from(new Set(availableDates.filter(Boolean))).sort()
      : undefined;
  const updates = {};
  if (available !== undefined) updates.available = available;
  if (cleanDates !== undefined) updates.available_dates = cleanDates;

  const u = memoryStore.users.find((user) => user.id === userId);
  if (u) {
    if (available !== undefined) u.available = available;
    if (cleanDates !== undefined) u.available_dates = cleanDates;
  }
  saveCompressedStore(true);

  if (u) {
    void upsertSupabaseAuthUser(u).catch(() => { });
  }

  if (isSupabaseConfigured && isTableAvailable("users")) {
    runBgQuery(supabase.from("users").update(updates).eq("id", userId), "updateWorkerAvailability");
  }
}

export async function updateAdminEvent(id, changes) {
  const event = memoryStore.events.find((e) => e.id === id);
  if (!event) {
    const err = new Error("Event not found.");
    err.statusCode = 404;
    throw err;
  }
  const compressedChanges = { ...changes };
  if (compressedChanges.description !== undefined) {
    compressedChanges.description = compressValue(compressedChanges.description || "");
  }
  if (compressedChanges.crew_briefing !== undefined) {
    compressedChanges.crew_briefing = compressValue(compressedChanges.crew_briefing || "");
  }
  if (Array.isArray(compressedChanges.images)) {
    compressedChanges.images = compressStringArray(compressedChanges.images.slice(0, 2));
  }

  Object.assign(event, compressedChanges);

  if (compressedChanges.crew_briefing !== undefined) {
    for (const s of memoryStore.shifts) {
      if (s.event_id === id && s.status !== "Cancelled") {
        s.crew_briefing = compressedChanges.crew_briefing;
      }
    }
  }

  saveCompressedStore();

  if (isSupabaseConfigured && isTableAvailable("events")) {
    try {
      const { data } = await supabase
        .from("events")
        .update(compressedChanges)
        .eq("id", id)
        .select()
        .single();
      if (data) return decompressEventFromStorage(data);
    } catch (err) {
      logger.warn("updateAdminEvent supabase error", { error: err?.message });
    }
  }
  return decompressEventFromStorage(event);
}

export async function deleteAdminEvent(id) {
  memoryStore.events = memoryStore.events.filter((e) => e.id !== id);
  saveCompressedStore();
  if (isSupabaseConfigured && isTableAvailable("events")) {
    try {
      await supabase.from("events").delete().eq("id", id);
    } catch (err) {
      logger.warn("deleteAdminEvent supabase error", { error: err?.message });
    }
  }
}

export async function updateAdminRequest(id, status) {
  const req = memoryStore.requests.find((r) => r.id === id);
  if (!req) {
    const err = new Error("Staffing request not found.");
    err.statusCode = 404;
    throw err;
  }
  const previousStatus = req.status;
  req.status = status;

  // When Admin approves an extra staffing request, increment event capacity
  if (status === "Approved" && previousStatus !== "Approved" && req.event_id) {
    const event = memoryStore.events.find((e) => e.id === req.event_id);
    if (event) {
      event.required = (event.required || 0) + (req.quantity || 0);
      if (isSupabaseConfigured && isTableAvailable("events")) {
        runBgQuery(
          supabase.from("events").update({ required: event.required }).eq("id", event.id),
          "updateAdminRequest"
        );
      }
    }
  }

  saveCompressedStore();

  if (isSupabaseConfigured && isTableAvailable("staffing_requests")) {
    try {
      const { data } = await supabase
        .from("staffing_requests")
        .update({ status })
        .eq("id", id)
        .select()
        .single();
      if (data) return data;
    } catch (err) {
      logger.warn("updateAdminRequest supabase error", { error: err?.message });
    }
  }
  return req;
}

export async function deleteAdminRequest(id) {
  memoryStore.requests = memoryStore.requests.filter((r) => r.id !== id);
  saveCompressedStore();
  if (isSupabaseConfigured && isTableAvailable("staffing_requests")) {
    try {
      await supabase.from("staffing_requests").delete().eq("id", id);
    } catch (err) {
      logger.warn("deleteAdminRequest supabase error", { error: err?.message });
    }
  }
}

export async function updateAdminUser(id, changes) {
  const user = memoryStore.users.find((u) => u.id === id);
  if (!user) {
    const err = new Error("User not found.");
    err.statusCode = 404;
    throw err;
  }
  if (user.id === "admin-root" && changes.role && changes.role !== "admin") {
    const err = new Error("Primary root administrator role cannot be downgraded.");
    err.statusCode = 400;
    throw err;
  }

  if (changes.role !== undefined) user.role = changes.role;
  if (changes.verified !== undefined) user.verified = changes.verified;
  if (changes.suspendedUntil !== undefined) user.suspended_until = changes.suspendedUntil;
  if (changes.warningReason !== undefined) user.warning_reason = changes.warningReason;
  if (changes.warnings !== undefined) user.warnings = changes.warnings;
  saveCompressedStore(true);

  await upsertSupabaseAuthUser(user);

  return sanitizeUserForClient(user);
}

export async function deleteAdminUser(id) {
  if (id === "admin-root") {
    const err = new Error("Root administrator cannot be deleted.");
    err.statusCode = 400;
    throw err;
  }
  memoryStore.users = memoryStore.users.filter((u) => u.id !== id);
  saveCompressedStore();
  if (isSupabaseConfigured && isTableAvailable("users")) {
    try {
      await supabase.from("users").delete().eq("id", id);
    } catch (err) {
      logger.warn("deleteAdminUser supabase error", { error: err?.message });
    }
  }
}

export async function applyForEvent(workerId, eventId, duty) {
  const event = memoryStore.events.find((e) => e.id === eventId);
  if (!event) throw new Error("Event not found");

  if (event.status !== "Published") {
    throw new Error("This event is not open for crew applications yet.");
  }

  // Prevent duplicate active bookings for the same worker & event
  const existingShift = memoryStore.shifts.find(
    (s) => s.worker_id === workerId && s.event_id === eventId && s.status !== "Cancelled"
  );
  if (existingShift) {
    throw new Error("You have already booked a shift for this event.");
  }

  if (event.assigned >= event.required) {
    throw new Error(
      `This event is full (${event.assigned}/${event.required} positions filled). No slots available.`
    );
  }

  const worker = memoryStore.users.find((u) => u.id === workerId);
  if (worker?.suspended_until && new Date(worker.suspended_until) > new Date()) {
    const untilStr = new Date(worker.suspended_until).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
    throw new Error(
      `Your account is temporarily suspended until ${untilStr} due to repeated unattended shifts. You cannot accept new shifts at this time.`
    );
  }

  const organizer = event.owner_id
    ? memoryStore.users.find((u) => u.id === event.owner_id)
    : null;
  const supervisorLabel = organizer
    ? `${organizer.name} (Event Organizer) · ${organizer.phone ? `+91 ${organizer.phone}` : "Contact on site"}`
    : "SANGAM On-Site Coordinator";

  const endTimeDisplay = event.end_time || "06:00 PM";
  const effectiveDuty = duty || event.duty;
  const matchingReq = memoryStore.requests.find(
    (r) =>
      (r.event_id || r.eventId) === eventId &&
      r.status === "Approved" &&
      normalizeIdentityText(r.duty) === normalizeIdentityText(effectiveDuty) &&
      Number(r.rate_per_worker_paise) > 0
  );
  const agreedWagePaise =
    Number(matchingReq?.rate_per_worker_paise) > 0
      ? Number(matchingReq.rate_per_worker_paise)
      : Number(event.default_crew_rate_paise) > 0
        ? Number(event.default_crew_rate_paise)
        : computeShiftPayoutPaise(event.time || "09:00 AM", endTimeDisplay, effectiveDuty);

  const newShift = compressShiftForStorage({
    id: `shift-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
    worker_id: workerId,
    event_id: eventId,
    staffing_request_id: matchingReq?.id || null,
    title: event.title,
    venue: event.venue,
    address: event.address,
    date: event.date,
    reporting: event.time ? `${event.time}` : "09:00 AM",
    end_time: endTimeDisplay,
    endTime: endTimeDisplay,
    duty: effectiveDuty,
    supervisor: supervisorLabel,
    status: "Assigned",
    assignment_status: "PENDING",
    funding_status: "UNFUNDED",
    agreed_wage_paise: agreedWagePaise,
    confirmed_at: null,
    funded_at: null,
    images: Array.isArray(event.images) ? event.images : [],
    crew_briefing: event.crew_briefing || "",
    attended: null,
    payment_delayed: false,
    payout_status: "PENDING",
    checkin_at: null,
    checkout_at: null,
    created_at: new Date().toISOString(),
  });

  event.assigned = (event.assigned || 0) + 1;
  memoryStore.shifts.unshift(newShift);
  saveCompressedStore();

  if (isSupabaseConfigured && isTableAvailable("shifts")) {
    runBgQuery(supabase.from("shifts").insert(newShift), "applyForEvent-shift");
    runBgQuery(
      supabase.from("events").update({ assigned: event.assigned }).eq("id", eventId),
      "applyForEvent-event"
    );
  }

  return decompressShiftFromStorage(newShift);
}

export async function cancelWorkerShift(workerId, shiftId) {
  const shift = memoryStore.shifts.find((s) => s.id === shiftId);
  if (!shift) throw new Error("Shift not found");

  if (shift.worker_id !== workerId) {
    const err = new Error("You are not authorized to cancel this shift.");
    err.statusCode = 403;
    throw err;
  }

  if (shift.status === "Cancelled") {
    throw new Error("Shift is already cancelled.");
  }

  // 4-Hour Cancellation Policy Check
  let hours = 9;
  let minutes = 0;
  if (shift.reporting && shift.reporting.includes(":")) {
    const raw = shift.reporting.replace(/[^0-9:]/g, "").split(":");
    hours = parseInt(raw[0], 10) || 9;
    minutes = parseInt(raw[1], 10) || 0;
    const isPM = shift.reporting.toLowerCase().includes("pm");
    const isAM = shift.reporting.toLowerCase().includes("am");
    if (isPM && hours < 12) hours += 12;
    if (isAM && hours === 12) hours = 0;
  }

  const shiftDateTime = new Date(
    `${shift.date}T${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:00`
  );
  const now = new Date();
  const diffHours = (shiftDateTime.getTime() - now.getTime()) / (1000 * 60 * 60);

  if (diffHours > 0 && diffHours <= 4) {
    throw new Error(
      `Cancellation locked: Shift starts in ${diffHours.toFixed(1)} hours. The 4-hour cancellation window has expired. Mandatory attendance policy is active.`
    );
  }

  shift.status = "Cancelled";
  shift.cancelled_at = new Date().toISOString();

  if (shift.event_id) {
    const event = memoryStore.events.find((e) => e.id === shift.event_id);
    if (event) {
      event.assigned = Math.max(0, (event.assigned || 1) - 1);
      if (isSupabaseConfigured && isTableAvailable("events")) {
        runBgQuery(
          supabase.from("events").update({ assigned: event.assigned }).eq("id", event.id),
          "cancelWorkerShift-event"
        );
      }
    }
  }

  if (isSupabaseConfigured && isTableAvailable("shifts")) {
    runBgQuery(
      supabase.from("shifts").update({ status: "Cancelled" }).eq("id", shiftId),
      "cancelWorkerShift-shift"
    );
  }

  saveCompressedStore();
  return { success: true, shiftId, status: "Cancelled", eventId: shift.event_id };
}

export async function verifyAttendance(shiftId, attended, actorUser = null) {
  const shift = memoryStore.shifts.find((s) => s.id === shiftId);
  if (!shift) throw new Error("Shift not found");

  if (actorUser && actorUser.role !== "admin") {
    const event = memoryStore.events.find((e) => e.id === shift.event_id);
    if (event && event.owner_id && event.owner_id !== actorUser.id) {
      const err = new Error("Forbidden: You can only verify attendance for your own events.");
      err.statusCode = 403;
      throw err;
    }
  }

  const worker = memoryStore.users.find((u) => u.id === shift.worker_id);

  if (attended) {
    shift.status = "Completed";
    shift.attended = true;
    shift.payment_delayed = false;
    shift.payout_status = "PENDING";
  } else {
    shift.status = "Did Not Attend";
    shift.attended = false;
    shift.payment_delayed = true;
    shift.payout_status = "NOT_ELIGIBLE";

    if (worker) {
      worker.warnings = (worker.warnings || 0) + 1;
      if (worker.warnings === 1) {
        worker.warning_reason = `1st Warning: Shift unattended for "${shift.title}". Payout delayed by 48 hours for review.`;
      } else if (worker.warnings >= 2) {
        const suspendUntil = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
        worker.suspended_until = suspendUntil;
        worker.warning_reason = `2nd Strike: Account suspended for 2 days until ${new Date(suspendUntil).toLocaleDateString("en-IN")}. Policy: 2 unattended shifts.`;
      }
    }
  }

  if (isSupabaseConfigured && isTableAvailable("shifts")) {
    runBgQuery(
      supabase
        .from("shifts")
        .update({
          status: shift.status,
          attended: shift.attended,
          payment_delayed: shift.payment_delayed,
        })
        .eq("id", shiftId),
      "verifyAttendance"
    );
  }

  saveCompressedStore();
  return {
    shift: decompressShiftFromStorage(shift),
    worker: worker ? sanitizeUserForClient(worker) : null,
  };
}

export async function rateCompletedShift(shiftId, rating, feedback, actorUser) {
  const shift = memoryStore.shifts.find((s) => s.id === shiftId);
  if (!shift) {
    const err = new Error("Shift not found.");
    err.statusCode = 404;
    throw err;
  }
  const event = memoryStore.events.find((e) => e.id === shift.event_id);
  if (actorUser.role !== "admin" && event?.owner_id && event.owner_id !== actorUser.id) {
    const err = new Error("Forbidden: Only the event organizer or admin can rate this shift.");
    err.statusCode = 403;
    throw err;
  }
  shift.rating = rating;
  shift.feedback = feedback || "";
  saveCompressedStore();
  return decompressShiftFromStorage(shift);
}

async function findUserAcrossStores(email) {
  let user = await findUserByEmail(email);
  if (user) return user;

  if (isSupabaseConfigured && supabase?.auth?.admin && !ENV.IS_TEST) {
    const normalized = email.trim().toLowerCase();
    try {
      const { data: listed, error } = await withTimeout(supabase.auth.admin.listUsers(), 12000);
      const found = !error
        ? listed?.users?.find((u) => (u.email || "").toLowerCase() === normalized)
        : null;
      if (found) {
        const meta = found.user_metadata || {};
        const role = ["worker", "organizer", "admin"].includes(meta.role) ? meta.role : "worker";
        const { salt, hash } = hashPassword(crypto.randomBytes(16).toString("hex"));
        user = {
          id: meta.app_user_id || `user-${found.id}`,
          supabase_auth_id: found.id,
          name: meta.name || normalized.split("@")[0],
          email: normalized,
          phone: meta.phone || found.phone || null,
          role,
          password_salt: salt,
          password_hash: hash,
          available: Boolean(meta.available),
          available_dates: Array.isArray(meta.available_dates) ? meta.available_dates : [],
          verified: meta.verified !== undefined ? Boolean(meta.verified) : role === "admin",
          email_verified: Boolean(found.email_confirmed_at),
          preferred_language: meta.preferred_language || "en",
          avatar_url: meta.avatar_url || null,
          warnings: 0,
          warning_reason: null,
          suspended_until: null,
          created_at: found.created_at || new Date().toISOString(),
        };
        memoryStore.users.push(user);
        saveCompressedStore(true);
        return user;
      }
    } catch (err) {
      logger.warn("findUserAcrossStores lookup failed", { error: err?.message });
    }
  }
  return null;
}

async function applyNewUserPassword(user, newPassword) {
  const { salt, hash } = hashPassword(newPassword);
  user.password_salt = salt;
  user.password_hash = hash;
  // Revoke existing sessions when password changes for security
  memoryStore.sessions = memoryStore.sessions.filter((s) => s.user_id !== user.id);
  saveCompressedStore(true);

  if (isSupabaseConfigured && isTableAvailable("sessions")) {
    runBgQuery(supabase.from("sessions").delete().eq("user_id", user.id), "applyNewUserPassword-sess");
  }

  void upsertSupabaseAuthUser(user, { rawPassword: newPassword }).catch(() => { });

  if (isSupabaseConfigured && isTableAvailable("users")) {
    runBgQuery(
      supabase
        .from("users")
        .update({ password_salt: salt, password_hash: hash })
        .eq("id", user.id),
      "applyNewUserPassword-user"
    );
  }
}

export async function requestPasswordReset(email, { redirectTo } = {}) {
  const user = await findUserAcrossStores(email);
  if (!user) {
    return {
      sent: true,
      accountFound: false,
      emailSent: false,
      supportsPhoneVerification: false,
    };
  }

  const resetToken = crypto.randomBytes(16).toString("hex");
  memoryStore.passwordResetTokens.push({
    token: resetToken,
    userId: user.id,
    expiresAt: Date.now() + 30 * 60 * 1000, // 30 minutes
    used: false,
  });

  let emailSent = false;
  if (isSupabaseConfigured && supabase?.auth && !ENV.IS_TEST) {
    try {
      const { error } = await withTimeout(
        supabase.auth.resetPasswordForEmail(
          user.email,
          redirectTo ? { redirectTo } : undefined
        ),
        10000
      );
      emailSent = !error;
      if (error) {
        logger.info("Supabase resetPasswordForEmail skipped/limited", { detail: error.message });
      }
    } catch (err) {
      logger.warn("Supabase resetPasswordForEmail timeout", { error: err?.message });
    }
  }

  return {
    sent: true,
    accountFound: true,
    emailSent,
    supportsPhoneVerification: Boolean(user.phone),
    // Expose devResetToken strictly in non-production environments for automated testing / demo
    ...(ENV.IS_PRODUCTION ? {} : { devResetToken: resetToken }),
  };
}

export async function confirmPasswordReset(token, newPassword) {
  const record = memoryStore.passwordResetTokens.find(
    (t) => t.token === token && !t.used && t.expiresAt > Date.now()
  );
  if (!record) {
    const err = new Error("Reset token is invalid or has expired.");
    err.statusCode = 400;
    throw err;
  }
  const user = await findUserById(record.userId);
  if (!user) {
    const err = new Error("Account not found.");
    err.statusCode = 404;
    throw err;
  }

  record.used = true;
  await applyNewUserPassword(user, newPassword);

  return { reset: true, email: user.email };
}

export async function confirmPasswordResetByPhone(email, phone, newPassword) {
  const user = await findUserAcrossStores(email);
  if (!user) {
    const err = new Error("No SANGAM account found with this email address.");
    err.statusCode = 404;
    throw err;
  }

  const registeredPhone = String(user.phone || "").replace(/\D/g, "").slice(-10);
  const providedPhone = String(phone || "").replace(/\D/g, "").slice(-10);

  if (!registeredPhone) {
    const err = new Error(
      "This account does not have a registered 10-digit mobile number for phone verification."
    );
    err.statusCode = 400;
    throw err;
  }

  if (registeredPhone !== providedPhone) {
    const err = new Error(
      "Registered 10-digit UPI mobile number does not match this account."
    );
    err.statusCode = 401;
    throw err;
  }

  await applyNewUserPassword(user, newPassword);
  return { reset: true, email: user.email };
}

export async function confirmPasswordResetWithSupabaseToken(accessToken, newPassword) {
  if (!isSupabaseConfigured || !supabase?.auth) {
    const err = new Error("Email recovery link verification is not configured on this server.");
    err.statusCode = 400;
    throw err;
  }

  const { data, error } = await withTimeout(supabase.auth.getUser(accessToken), 10000);
  if (error || !data?.user?.email) {
    const err = new Error("Email recovery link is invalid or has expired. Request a new reset.");
    err.statusCode = 401;
    throw err;
  }

  const user = await findUserAcrossStores(data.user.email);
  if (!user) {
    const err = new Error("No SANGAM account found for this recovery link.");
    err.statusCode = 404;
    throw err;
  }

  await applyNewUserPassword(user, newPassword);
  return { reset: true, email: user.email };
}

export async function confirmEmailVerification(token) {
  const record = memoryStore.emailVerificationTokens.find(
    (t) => t.token === token && t.expiresAt > Date.now()
  );
  if (!record) {
    const err = new Error("Verification token is invalid or expired.");
    err.statusCode = 400;
    throw err;
  }
  const user = await findUserById(record.userId);
  if (!user) {
    const err = new Error("Account not found.");
    err.statusCode = 404;
    throw err;
  }
  user.email_verified = true;
  saveCompressedStore();
  return sanitizeUserForClient(user);
}

export async function updateUserProfile(userId, updates) {
  const user = await findUserById(userId);
  if (!user) {
    const err = new Error("User not found.");
    err.statusCode = 404;
    throw err;
  }

  // Enforce lock: once UPI-linked mobile is saved, user cannot change it via profile edit
  if (updates.phone !== undefined && user.phone && updates.phone !== user.phone) {
    const err = new Error("UPI-Linked 10-Digit Mobile number is locked and cannot be edited.");
    err.statusCode = 403;
    throw err;
  }

  const previousEmail = user.email;
  if (updates.email) {
    const normalizedNewEmail = updates.email.trim().toLowerCase();
    if (normalizedNewEmail !== user.email.toLowerCase()) {
      const existingWithEmail = await findUserByEmail(normalizedNewEmail);
      if (existingWithEmail && existingWithEmail.id !== user.id) {
        const err = new Error("Another SANGAM account already uses this email address.");
        err.statusCode = 409;
        throw err;
      }
      user.email = normalizedNewEmail;
    }
  }

  if (updates.name) user.name = updates.name.trim();
  if (updates.phone && !user.phone) {
    const existingWithPhone = await findUserByPhone(updates.phone);
    if (existingWithPhone && existingWithPhone.id !== user.id) {
      const err = new Error("Another SANGAM account already uses this 10-digit UPI mobile number.");
      err.statusCode = 409;
      throw err;
    }
    user.phone = normalizePhone10(updates.phone) || updates.phone;
  }
  if (updates.preferredLanguage) user.preferred_language = updates.preferredLanguage;
  if (updates.avatarUrl !== undefined) user.avatar_url = updates.avatarUrl || null;
  saveCompressedStore(true);

  if (isSupabaseConfigured && isTableAvailable("users")) {
    const dbUpdates = {};
    if (updates.name) dbUpdates.name = updates.name;
    if (updates.email) dbUpdates.email = user.email;
    if (updates.phone && !user.phone) dbUpdates.phone = updates.phone;
    if (updates.preferredLanguage) dbUpdates.preferred_language = updates.preferredLanguage;
    if (updates.avatarUrl !== undefined) dbUpdates.avatar_url = updates.avatarUrl || null;
    if (Object.keys(dbUpdates).length > 0) {
      runBgQuery(supabase.from("users").update(dbUpdates).eq("id", userId), "updateUserProfile");
    }
  }

  void upsertSupabaseAuthUser(user, { previousEmail }).catch(() => { });

  return sanitizeUserForClient(user);
}

export function getAuditLogs() {
  return memoryStore.paymentAuditLogs.slice(0, 100);
}

/**
 * Evaluates all user accounts using trusted server-side checks and auto-verifies eligible users.
 */
export async function autoVerifyEligibleUsers({ actorId = null } = {}) {
  const emailRegex = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  const now = new Date();
  const details = [];
  const verifiedUserIds = [];

  // Pull latest users from Supabase when available
  if (isSupabaseConfigured && isTableAvailable("users")) {
    try {
      const { data, error } = await withTimeout(supabase.from("users").select("*"), 6000);
      if (!error && Array.isArray(data)) {
        for (const row of data) {
          const idx = memoryStore.users.findIndex((u) => u.id === row.id);
          if (idx >= 0) memoryStore.users[idx] = { ...memoryStore.users[idx], ...row };
          else memoryStore.users.push(row);
        }
      }
    } catch {
      // Proceed with memoryStore users
    }
  }

  for (const u of memoryStore.users) {
    if (!u || u.id === "admin-root" || u.role === "admin") continue;
    if (u.verified) continue;

    const isSuspended = Boolean(u.suspended_until && new Date(u.suspended_until) > now);
    const warnings = Number(u.warnings || 0);
    const hasValidEmail = Boolean(u.email && emailRegex.test(String(u.email).trim()));
    const hasValidPhone = normalizePhone10(u.phone).length === 10;
    const hasSocialIdentity = memoryStore.userAuthIdentities.some(
      (i) => i.user_id === u.id && i.provider_email_verified
    );
    const hasVerifiedPayout = memoryStore.workerDestinations.some(
      (d) => d.worker_id === u.id && d.verification_status === "VERIFIED"
    );
    const emailTrusted = Boolean(u.email_verified || u.supabase_auth_id || hasSocialIdentity);

    const eligible =
      !isSuspended &&
      warnings < 3 &&
      hasValidEmail &&
      (hasValidPhone || emailTrusted || hasVerifiedPayout);

    if (eligible) {
      u.verified = true;
      u.updated_at = now.toISOString();
      verifiedUserIds.push(u.id);
      details.push({
        userId: u.id,
        email: u.email,
        status: "AUTO_VERIFIED",
        checks: { hasValidEmail, hasValidPhone, emailTrusted, hasVerifiedPayout },
      });

      if (isSupabaseConfigured && isTableAvailable("users")) {
        runBgQuery(
          supabase.from("users").update({ verified: true }).eq("id", u.id),
          "autoVerifyEligibleUsers"
        );
      }
    } else {
      details.push({
        userId: u.id,
        email: u.email,
        status: "SKIPPED",
        reason: isSuspended
          ? "suspended"
          : warnings >= 3
            ? "too_many_warnings"
            : "missing_verified_contact",
      });
    }
  }

  if (verifiedUserIds.length > 0) {
    saveCompressedStore(true);
    memoryStore.paymentAuditLogs.unshift({
      id: `audit-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      transaction_type: "ORGANIZER_COLLECTION",
      transaction_id: `auto-verify-${Date.now()}`,
      previous_status: "UNVERIFIED",
      new_status: `AUTO_VERIFIED_${verifiedUserIds.length}`,
      changed_by: actorId,
      change_source: "API",
      metadata: { verifiedUserIds },
      created_at: now.toISOString(),
    });
  }

  return {
    checkedCount: details.length,
    verifiedCount: verifiedUserIds.length,
    skippedCount: details.length - verifiedUserIds.length,
    verifiedUserIds,
    details,
  };
}

// ==========================================
// Social Auth Identities (Google & Facebook)
// ==========================================

export async function findAuthIdentity(provider, providerUserId) {
  const normalizedProvider = String(provider || "").toLowerCase();
  const normalizedSub = String(providerUserId || "").trim();
  if (!normalizedProvider || !normalizedSub) return null;

  if (isSupabaseConfigured && isTableAvailable("user_auth_identities")) {
    try {
      const { data, error } = await withTimeout(
        supabase
          .from("user_auth_identities")
          .select("*")
          .eq("provider", normalizedProvider)
          .eq("provider_user_id", normalizedSub)
          .maybeSingle(),
        4000
      );
      if (error) {
        handleSupabaseError("user_auth_identities", error);
      } else if (data) {
        const idx = memoryStore.userAuthIdentities.findIndex((i) => i.id === data.id);
        if (idx >= 0) memoryStore.userAuthIdentities[idx] = data;
        else memoryStore.userAuthIdentities.push(data);
        return data;
      }
    } catch {
      // Fall back to memoryStore
    }
  }

  return (
    memoryStore.userAuthIdentities.find(
      (i) => i.provider === normalizedProvider && i.provider_user_id === normalizedSub
    ) || null
  );
}

export async function getUserAuthIdentities(userId) {
  if (!userId) return [];
  if (isSupabaseConfigured && isTableAvailable("user_auth_identities")) {
    try {
      const { data, error } = await withTimeout(
        supabase
          .from("user_auth_identities")
          .select("*")
          .eq("user_id", userId)
          .order("created_at", { ascending: true }),
        4000
      );
      if (error) {
        handleSupabaseError("user_auth_identities", error);
      } else if (Array.isArray(data)) {
        for (const row of data) {
          const idx = memoryStore.userAuthIdentities.findIndex((i) => i.id === row.id);
          if (idx >= 0) memoryStore.userAuthIdentities[idx] = row;
          else memoryStore.userAuthIdentities.push(row);
        }
        return data;
      }
    } catch {
      // Fall back to memoryStore
    }
  }
  return memoryStore.userAuthIdentities.filter((i) => i.user_id === userId);
}

export async function linkAuthIdentityToUser({
  userId,
  provider,
  providerUserId,
  providerEmail = null,
  providerEmailVerified = false,
  profileName = null,
  avatarUrl = null,
}) {
  const normalizedProvider = String(provider || "").toLowerCase();
  const normalizedSub = String(providerUserId || "").trim();
  if (!["google", "facebook"].includes(normalizedProvider)) {
    const err = new Error("Unsupported social provider.");
    err.statusCode = 400;
    throw err;
  }
  if (!userId || !normalizedSub) {
    const err = new Error("Missing user or provider identifier.");
    err.statusCode = 400;
    throw err;
  }

  const existingBySub = await findAuthIdentity(normalizedProvider, normalizedSub);
  if (existingBySub && existingBySub.user_id !== userId) {
    const err = new Error(
      `This ${normalizedProvider === "google" ? "Google" : "Facebook"} account is already linked to another EasyEvent user.`
    );
    err.statusCode = 409;
    err.reason = "identity_already_linked";
    throw err;
  }

  const userIdentities = await getUserAuthIdentities(userId);
  const existingForProvider = userIdentities.find((i) => i.provider === normalizedProvider);
  if (existingForProvider && existingForProvider.provider_user_id !== normalizedSub) {
    const err = new Error(
      `Your account already has a different ${normalizedProvider === "google" ? "Google" : "Facebook"} identity connected. Disconnect it first.`
    );
    err.statusCode = 409;
    err.reason = "provider_already_connected";
    throw err;
  }

  const now = new Date().toISOString();
  const record = existingBySub
    ? {
      ...existingBySub,
      provider_email: providerEmail || existingBySub.provider_email,
      provider_email_verified: Boolean(providerEmailVerified || existingBySub.provider_email_verified),
      profile_name: profileName || existingBySub.profile_name,
      avatar_url: avatarUrl || existingBySub.avatar_url,
      updated_at: now,
    }
    : {
      id: `ident-${crypto.randomUUID()}`,
      user_id: userId,
      provider: normalizedProvider,
      provider_user_id: normalizedSub,
      provider_email: providerEmail ? String(providerEmail).toLowerCase() : null,
      provider_email_verified: Boolean(providerEmailVerified),
      profile_name: profileName || null,
      avatar_url: avatarUrl || null,
      created_at: now,
      updated_at: now,
    };

  const idx = memoryStore.userAuthIdentities.findIndex((i) => i.id === record.id);
  if (idx >= 0) memoryStore.userAuthIdentities[idx] = record;
  else memoryStore.userAuthIdentities.push(record);
  saveCompressedStore(true);

  if (isSupabaseConfigured && isTableAvailable("user_auth_identities")) {
    try {
      const { error } = await withTimeout(
        supabase.from("user_auth_identities").upsert(record, { onConflict: "id" }),
        4000
      );
      if (error) handleSupabaseError("user_auth_identities", error);
    } catch {
      // memoryStore persisted
    }
  }

  return record;
}

export async function unlinkAuthIdentityFromUser(userId, provider) {
  const normalizedProvider = String(provider || "").toLowerCase();
  const user = await findUserById(userId);
  if (!user) {
    const err = new Error("User not found.");
    err.statusCode = 404;
    throw err;
  }

  const identities = await getUserAuthIdentities(userId);
  const target = identities.find((i) => i.provider === normalizedProvider);
  if (!target) {
    const err = new Error("Social identity is not linked to your account.");
    err.statusCode = 404;
    throw err;
  }

  const hasPassword = Boolean(user.password_hash && user.password_salt);
  const otherIdentities = identities.filter((i) => i.provider !== normalizedProvider);
  if (!hasPassword && otherIdentities.length === 0) {
    const err = new Error(
      "Cannot disconnect your only sign-in method. Set a password or connect another provider first."
    );
    err.statusCode = 400;
    throw err;
  }

  memoryStore.userAuthIdentities = memoryStore.userAuthIdentities.filter(
    (i) => !(i.user_id === userId && i.provider === normalizedProvider)
  );
  saveCompressedStore(true);

  if (isSupabaseConfigured && isTableAvailable("user_auth_identities")) {
    runBgQuery(
      supabase
        .from("user_auth_identities")
        .delete()
        .eq("user_id", userId)
        .eq("provider", normalizedProvider),
      "unlinkAuthIdentity"
    );
  }

  return { removed: normalizedProvider };
}

export async function resolveOrCreateSocialUser({
  provider,
  providerUserId,
  email = null,
  emailVerified = false,
  name = null,
  avatarUrl = null,
  requestedRole = "worker",
}) {
  const normalizedProvider = String(provider || "").toLowerCase();
  const normalizedSub = String(providerUserId || "").trim();
  const safeRole = requestedRole === "organizer" ? "organizer" : "worker"; // Never allow admin via social login

  // 1. Returning user check via stable (provider, provider_user_id)
  const existingIdentity = await findAuthIdentity(normalizedProvider, normalizedSub);
  if (existingIdentity) {
    const existingUser = await findUserById(existingIdentity.user_id);
    if (!existingUser) {
      const err = new Error("Linked EasyEvent user account was not found.");
      err.statusCode = 404;
      throw err;
    }
    if (existingUser.suspended_until && new Date(existingUser.suspended_until) > new Date()) {
      const err = new Error("This EasyEvent account is currently suspended.");
      err.statusCode = 403;
      err.reason = "account_suspended";
      throw err;
    }
    await linkAuthIdentityToUser({
      userId: existingUser.id,
      provider: normalizedProvider,
      providerUserId: normalizedSub,
      providerEmail: email,
      providerEmailVerified: emailVerified,
      profileName: name,
      avatarUrl,
    });
    return { user: existingUser, isNewUser: false };
  }

  // 2. Never auto-merge accounts based solely on email address
  const normalizedEmail = email ? String(email).trim().toLowerCase() : null;
  if (normalizedEmail) {
    const emailConflict = await findUserByEmail(normalizedEmail);
    if (emailConflict) {
      const err = new Error(
        "An EasyEvent account with this email already exists. Please log in with your password first, then link your social account from Account Settings."
      );
      err.statusCode = 409;
      err.reason = "account_exists_link_required";
      throw err;
    }
  }

  // 3. New user: create one EasyEvent profile + identity mapping
  const effectiveEmail =
    normalizedEmail || `${normalizedProvider}_${normalizedSub}@social.easyevent.local`;
  const randomPassword = crypto.randomBytes(32).toString("hex");
  const { salt, hash } = hashPassword(randomPassword);

  const createdUser = await createUser(
    {
      name: (name && name.trim()) || (normalizedProvider === "google" ? "Google User" : "Facebook User"),
      email: effectiveEmail,
      phone: null,
      role: safeRole,
      password_salt: salt,
      password_hash: hash,
      avatar_url: avatarUrl || null,
      ageConfirmed: true,
      policyAccepted: true,
    },
    { skipDuplicateCheck: true }
  );

  // Reflect email_verified accurately when provider confirmed it
  if (emailVerified && normalizedEmail) {
    createdUser.email_verified = true;
    saveCompressedStore(true);
  }

  try {
    await linkAuthIdentityToUser({
      userId: createdUser.id,
      provider: normalizedProvider,
      providerUserId: normalizedSub,
      providerEmail: normalizedEmail,
      providerEmailVerified: Boolean(emailVerified && normalizedEmail),
      profileName: name,
      avatarUrl,
    });
  } catch (linkErr) {
    // Roll back created user in memoryStore on unexpected link failure
    memoryStore.users = memoryStore.users.filter((u) => u.id !== createdUser.id);
    saveCompressedStore(true);
    throw linkErr;
  }

  return { user: createdUser, isNewUser: true };
}
