import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "";
process.env.SUPABASE_SERVICE_ROLE_KEY = "";
process.env.PAYMENT_WEBHOOK_SECRET = "test-webhook-secret-key";

const { createApp } = await import("../src/server.js");
const { ENV } = await import("../src/config/env.js");

let server;
let baseUrl;

async function req(path, { method = "GET", body, cookie, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const setCookie = res.headers.get("set-cookie");
  const nextCookie = setCookie ? setCookie.split(";")[0] : cookie;
  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { status: res.status, data, cookie: nextCookie, headers: res.headers };
}

test.before(async () => {
  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Health & Security Headers check (/api/v1/health)", async () => {
  const res = await req("/api/v1/health");
  assert.equal(res.status, 200);
  assert.equal(res.data.status, "ok");
  assert.equal(res.data.version, "v1");
  assert.equal(typeof res.data.databaseStatus?.customAdminEmailSet, "boolean");
  assert.equal(typeof res.data.databaseStatus?.customAdminPasswordSet, "boolean");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("x-frame-options"), "DENY");
});

test("Public events never expose confidential crew_briefing or checkin_code", async () => {
  const adminLogin = await req("/api/v1/auth/login", {
    method: "POST",
    body: {
      email: ENV.ADMIN_EMAIL,
      password: ENV.ADMIN_SEED_PASSWORD,
    },
  });
  assert.equal(adminLogin.status, 200);

  const created = await req("/api/v1/organizer/events", {
    method: "POST",
    cookie: adminLogin.cookie,
    body: {
      title: "Security Projection Audit Expo",
      venue: "Whitefield Auditorium",
      date: "2027-04-02",
      time: "10:00",
      duty: "Ushering",
      required: 10,
      crew_briefing: "CONFIDENTIAL BACKSTAGE CODE 4412",
    },
  });
  assert.equal(created.status, 201);

  const res = await req("/api/v1/events/public");
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.data) && res.data.some((e) => e.id === created.data.id));
  for (const evt of res.data) {
    assert.equal("crew_briefing" in evt, false);
    assert.equal("checkin_code" in evt, false);
  }
});

test("Full End-to-End Security, RBAC, Staffing, and Financial Payment Workflow", async () => {
  const ts = Date.now();

  // 1. Signup validation rejects invalid role (role escalation attempt)
  const badRoleRes = await req("/api/v1/auth/signup", {
    method: "POST",
    body: {
      name: "Escalator",
      email: `bad.${ts}@easyevent.in`,
      password: "Password123!",
      role: "admin",
    },
  });
  assert.equal(badRoleRes.status, 422);

  // 2. Organizer signup
  const orgSignup = await req("/api/v1/auth/signup", {
    method: "POST",
    body: {
      name: "Ananya Organizer",
      email: `org.${ts}@easyevent.in`,
      password: "Password123!",
      role: "organizer",
      phone: "9845011223",
    },
  });
  assert.equal(orgSignup.status, 201);
  const orgCookie = orgSignup.cookie;
  assert.equal(orgSignup.data.user.role, "organizer");

  // 3. Worker signup
  const workerSignup = await req("/api/v1/auth/signup", {
    method: "POST",
    body: {
      name: "Karthik Crew",
      email: `worker.${ts}@easyevent.in`,
      password: "Password123!",
      role: "worker",
      phone: "9900088776",
    },
  });
  assert.equal(workerSignup.status, 201);
  const workerCookie = workerSignup.cookie;
  assert.equal(workerSignup.data.user.role, "worker");

  // 4. Worker CANNOT access Admin or Organizer endpoints (RBAC enforcement)
  const unauthAdmin = await req("/api/v1/admin/payments/overview", {
    cookie: workerCookie,
  });
  assert.equal(unauthAdmin.status, 403);

  const unauthOrg = await req("/api/v1/organizer/events", {
    method: "POST",
    cookie: workerCookie,
    body: {
      title: "Fake",
      venue: "Fake Venue",
      date: "2027-02-01",
      time: "10:00",
      duty: "Ushering",
      required: 5,
    },
  });
  assert.equal(unauthOrg.status, 403);

  // 5. Organizer creates an event with confidential briefing (pending approval)
  const secretBriefing = "SECRET GATE 4 PASSCODE: 8821";
  const createEvt = await req("/api/v1/organizer/events", {
    method: "POST",
    cookie: orgCookie,
    body: {
      title: "Bengaluru Fintech Gala 2027",
      venue: "Vidhana Soudha Lawn",
      date: "2027-03-15",
      time: "10:00 AM",
      endTime: "06:00 PM",
      duty: "Guest relations",
      required: 10,
      crew_briefing: secretBriefing,
      description: "Flagship summit gala",
    },
  });
  assert.equal(createEvt.status, 201);
  const eventId = createEvt.data.id;
  assert.equal(createEvt.data.status, "Published");
  const checkinCode = createEvt.data.checkin_code;
  assert.ok(checkinCode);

  // 6. Organizer can update own event's briefing via /organizer/events/:id
  const updatedSecret = "UPDATED GATE 5 PASSCODE: 9912";
  const patchOwnEvt = await req(`/api/v1/organizer/events/${eventId}`, {
    method: "PATCH",
    cookie: orgCookie,
    body: { crew_briefing: updatedSecret },
  });
  assert.equal(patchOwnEvt.status, 200);
  assert.equal(patchOwnEvt.data.crew_briefing, updatedSecret);

  // 7. Admin login & publish event
  const adminLogin = await req("/api/v1/auth/login", {
    method: "POST",
    body: {
      email: ENV.ADMIN_EMAIL,
      password: ENV.ADMIN_SEED_PASSWORD,
    },
  });
  assert.equal(adminLogin.status, 200);
  const adminCookie = adminLogin.cookie;

  const approveEvt = await req(`/api/v1/admin/events/${eventId}`, {
    method: "PATCH",
    cookie: adminCookie,
    body: { status: "Published" },
  });
  assert.equal(approveEvt.status, 200);
  assert.equal(approveEvt.data.status, "Published");

  // 8. Before applying, worker sees published event in state, WITHOUT crew_briefing
  const workerStateBefore = await req("/api/v1/state", { cookie: workerCookie });
  assert.equal(workerStateBefore.status, 200);
  const visibleEventBefore = workerStateBefore.data.data.events.find((e) => e.id === eventId);
  assert.ok(visibleEventBefore);
  assert.equal("crew_briefing" in visibleEventBefore, false);

  // 9. Worker applies for shift -> booking confirmed -> briefing visible inside shift
  const applyRes = await req("/api/v1/worker/apply", {
    method: "POST",
    cookie: workerCookie,
    body: { eventId, duty: "Guest relations" },
  });
  assert.equal(applyRes.status, 201);
  const shiftId = applyRes.data.id;
  assert.equal(applyRes.data.crew_briefing, updatedSecret);

  // Duplicate application is blocked
  const dupApply = await req("/api/v1/worker/apply", {
    method: "POST",
    cookie: workerCookie,
    body: { eventId },
  });
  assert.equal(dupApply.status, 400);

  // 10. Worker checks in using valid QR/checkinCode & checks out
  const badCheckin = await req("/api/v1/worker/checkin", {
    method: "POST",
    cookie: workerCookie,
    body: { shiftId, checkinCode: "WRONG1" },
  });
  assert.equal(badCheckin.status, 422);

  const okCheckin = await req("/api/v1/worker/checkin", {
    method: "POST",
    cookie: workerCookie,
    body: { shiftId, checkinCode },
  });
  assert.equal(okCheckin.status, 200);
  assert.equal(okCheckin.data.status, "Reporting");
  assert.ok(okCheckin.data.checkin_at);

  const okCheckout = await req("/api/v1/worker/checkout", {
    method: "POST",
    cookie: workerCookie,
    body: { shiftId },
  });
  assert.equal(okCheckout.status, 200);
  assert.ok(okCheckout.data.checkout_at);

  // 11. Organizer initiates QR fee collection payment for event
  const initPay = await req("/api/v1/organizer/payments/initiate", {
    method: "POST",
    cookie: orgCookie,
    body: { eventId, amount: 5000, paymentMethod: "UPI_QR" },
  });
  assert.equal(initPay.status, 201);
  assert.equal(initPay.data.status, "PENDING");
  assert.ok(initPay.data.provider_order_id);
  assert.ok(initPay.data.qr_payload.includes("order_id="));
  const txnId = initPay.data.provider_transaction_id;

  // 12. Payment Webhook signature validation & authoritative verification
  const webhookPayload = {
    transactionId: txnId,
    providerReferenceId: "UTR-NPCI-99887766",
    status: "VERIFIED",
    amount: 5000,
  };
  const badWebhook = await req("/api/v1/payments/webhook", {
    method: "POST",
    body: webhookPayload,
    headers: { "x-webhook-signature": "tampered" },
  });
  assert.equal(badWebhook.status, 401);

  const validSig = crypto
    .createHmac("sha256", ENV.PAYMENT_WEBHOOK_SECRET)
    .update(JSON.stringify(webhookPayload))
    .digest("hex");
  const okWebhook = await req("/api/v1/payments/webhook", {
    method: "POST",
    body: webhookPayload,
    headers: { "x-webhook-signature": validSig },
  });
  assert.equal(okWebhook.status, 200);
  assert.equal(okWebhook.data.payment.status, "VERIFIED");

  // 13. Admin views event financial details & confirms individual crew payout with mandatory UTR
  const adminEventFin = await req(`/api/v1/admin/payments/events/${eventId}`, {
    cookie: adminCookie,
  });
  assert.equal(adminEventFin.status, 200);
  assert.equal(adminEventFin.data.summary.totalVerifiedCollected, 5000);
  assert.equal(adminEventFin.data.crewPayouts.length, 1);
  const crewAmount = adminEventFin.data.crewPayouts[0].individualPayoutAmount;
  assert.equal(crewAmount, 1760); // 8 hours * ₹220 Guest relations = ₹1760

  // Missing UTR fails validation
  const missingUtr = await req("/api/v1/admin/payouts/confirm", {
    method: "POST",
    cookie: adminCookie,
    body: {
      registrationId: shiftId,
      amount: crewAmount,
      paymentMethod: "UPI",
      paymentReference: "",
    },
  });
  assert.equal(missingUtr.status, 422);

  // Valid UTR succeeds and updates remaining balance
  const confirmPayout = await req("/api/v1/admin/payouts/confirm", {
    method: "POST",
    cookie: adminCookie,
    body: {
      registrationId: shiftId,
      amount: crewAmount,
      paymentMethod: "UPI",
      paymentReference: "UTR-PAYOUT-445566",
    },
  });
  assert.equal(confirmPayout.status, 201);
  assert.equal(confirmPayout.data.status, "PAID");

  const finAfter = await req(`/api/v1/admin/payments/events/${eventId}`, {
    cookie: adminCookie,
  });
  assert.equal(finAfter.data.summary.totalCrewPaid, 1760);
  assert.equal(finAfter.data.summary.totalCrewPending, 0);
  assert.equal(finAfter.data.summary.remainingCollectionBalance, 5000 - 1760);

  // 14. Password reset flow works end-to-end
  const reqReset = await req("/api/v1/auth/password-reset/request", {
    method: "POST",
    body: { email: `worker.${ts}@easyevent.in` },
  });
  assert.equal(reqReset.status, 200);
  assert.ok(reqReset.data.devResetToken);

  const confirmReset = await req("/api/v1/auth/password-reset/confirm", {
    method: "POST",
    body: {
      token: reqReset.data.devResetToken,
      newPassword: "NewSecurePassword123!",
    },
  });
  assert.equal(confirmReset.status, 200);

  const loginNewPass = await req("/api/v1/auth/login", {
    method: "POST",
    body: {
      email: `worker.${ts}@easyevent.in`,
      password: "NewSecurePassword123!",
    },
  });
  assert.equal(loginNewPass.status, 200);
  const preResetToken = loginNewPass.data.token;

  // 14b. Registered-phone instant password reset flow validates email + phone & revokes old sessions
  const wrongPhoneReset = await req("/api/v1/auth/password-reset/verify-phone", {
    method: "POST",
    body: {
      email: `worker.${ts}@easyevent.in`,
      phone: "9111111111",
      newPassword: "UpdatedByPhone999!",
    },
  });
  assert.equal(wrongPhoneReset.status, 401);

  const missingEmailReset = await req("/api/v1/auth/password-reset/verify-phone", {
    method: "POST",
    body: {
      email: `missing.${ts}@easyevent.in`,
      phone: "9900088776",
      newPassword: "UpdatedByPhone999!",
    },
  });
  assert.equal(missingEmailReset.status, 404);

  const phoneResetOk = await req("/api/v1/auth/password-reset/verify-phone", {
    method: "POST",
    body: {
      email: `worker.${ts}@easyevent.in`,
      phone: "9900088776",
      newPassword: "UpdatedByPhone999!",
    },
  });
  assert.equal(phoneResetOk.status, 200);
  assert.equal(phoneResetOk.data.reset, true);

  // Old session token must be revoked after password reset
  const staleMe = await req("/api/v1/auth/me", { token: preResetToken });
  assert.equal(staleMe.status, 401);

  // Logging in with the updated password succeeds
  const loginPhoneResetPass = await req("/api/v1/auth/login", {
    method: "POST",
    body: {
      email: `worker.${ts}@easyevent.in`,
      password: "UpdatedByPhone999!",
    },
  });
  assert.equal(loginPhoneResetPass.status, 200);
});

test("Compressed store losslessly compresses payloads and gzip snapshots", async () => {
  const os = await import("node:os");
  const fs = await import("node:fs");
  const path = await import("node:path");
  const {
    compressValue,
    decompressValue,
    persistCompressedSnapshotSync,
    loadCompressedSnapshot,
  } = await import("../src/utils/compressedStore.js");

  const longBriefing =
    "Report to Gate 3 security booth by 3:30 PM sharp. Dress Code: All-black formal shirt and trousers. ".repeat(
      6
    );
  const compressed = compressValue(longBriefing);
  assert.ok(compressed.startsWith("gz:"), "Expected gz: prefix for compressed payload");
  assert.ok(compressed.length < longBriefing.length, "Expected compressed string to be smaller");
  assert.equal(decompressValue(compressed), longBriefing);

  const tmpFile = path.join(os.tmpdir(), `sangam-test-store-${Date.now()}.json.gz`);
  try {
    const source = {
      users: [{ id: "u1", name: "Test Crew" }],
      events: [{ id: "e1", title: "Test Event", description: compressed }],
    };
    persistCompressedSnapshotSync(tmpFile, source);
    assert.ok(fs.existsSync(tmpFile));

    const target = { users: [], events: [] };
    const loaded = loadCompressedSnapshot(tmpFile, target);
    assert.equal(loaded, true);
    assert.equal(target.users[0].name, "Test Crew");
    assert.equal(decompressValue(target.events[0].description), longBriefing);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

test("CORS preflight allows Cloudflare Workers domain and Bearer session fallback works without cookies", async () => {
  const origin = "https://sanagamevent.sangamevent.workers.dev";
  const preflight = await req("/api/v1/auth/signup", {
    method: "OPTIONS",
    headers: {
      Origin: origin,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "Content-Type, Authorization",
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  assert.equal(preflight.headers.get("access-control-allow-credentials"), "true");

  const signupRes = await req("/api/v1/auth/signup", {
    method: "POST",
    headers: { Origin: origin },
    body: {
      name: "Cloudflare Crew",
      email: `cf.crew.${Date.now()}@sangam.in`,
      password: "Password123!",
      role: "worker",
      phone: "9876543210",
    },
  });
  assert.equal(signupRes.status, 201);
  assert.equal(signupRes.headers.get("access-control-allow-origin"), origin);
  assert.ok(signupRes.data.sessionToken, "Expected sessionToken in auth response");

  // Verify lightweight /auth/session never returns 401 console noise for guests
  const guestSession = await req("/api/v1/auth/session", { headers: { Origin: origin } });
  assert.equal(guestSession.status, 200);
  assert.equal(guestSession.data.authenticated, false);

  // Authenticate with Bearer header only (simulating cross-site third-party cookie block)
  const authedSession = await req("/api/v1/auth/session", {
    headers: {
      Origin: origin,
      Authorization: `Bearer ${signupRes.data.sessionToken}`,
    },
  });
  assert.equal(authedSession.status, 200);
  assert.equal(authedSession.data.authenticated, true);
  assert.equal(authedSession.data.user.email.startsWith("cf.crew."), true);

  const meRes = await req("/api/v1/auth/me", {
    headers: {
      Origin: origin,
      Authorization: `Bearer ${signupRes.data.sessionToken}`,
    },
  });
  assert.equal(meRes.status, 200);
  assert.equal(meRes.data.user.email.startsWith("cf.crew."), true);

  // Profile edit allows name, email, avatarUrl, while locking registered UPI phone (403)
  const updatedEmail = `cf.crew.updated.${Date.now()}@sangam.in`;
  const profileEditRes = await req("/api/v1/auth/profile", {
    method: "PATCH",
    headers: { Authorization: `Bearer ${signupRes.data.sessionToken}` },
    body: {
      name: "Cloudflare Crew Updated",
      email: updatedEmail,
      avatarUrl: "https://example.com/avatar.webp",
    },
  });
  assert.equal(profileEditRes.status, 200);
  assert.equal(profileEditRes.data.user.name, "Cloudflare Crew Updated");
  assert.equal(profileEditRes.data.user.email, updatedEmail);
  assert.equal(profileEditRes.data.user.avatarUrl, "https://example.com/avatar.webp");

  const lockedPhoneRes = await req("/api/v1/auth/profile", {
    method: "PATCH",
    headers: { Authorization: `Bearer ${signupRes.data.sessionToken}` },
    body: { phone: "9000011111" },
  });
  assert.equal(lockedPhoneRes.status, 403);

  // Confirm organizer dashboard state includes worker's updated name, phone, and avatarUrl
  const orgCheckSignup = await req("/api/v1/auth/signup", {
    method: "POST",
    body: {
      name: "Roster Organizer Check",
      email: `org.roster.${Date.now()}@sangam.in`,
      password: "Password123!",
      role: "organizer",
      phone: "9811122233",
    },
  });
  assert.equal(orgCheckSignup.status, 201);
  const workerVisibleToOrg = orgCheckSignup.data.data.users.find(
    (u) => u.email === updatedEmail
  );
  assert.ok(workerVisibleToOrg, "Expected worker to appear in organizer's user directory");
  assert.equal(workerVisibleToOrg.name, "Cloudflare Crew Updated");
  assert.equal(workerVisibleToOrg.phone, "9876543210");
  assert.equal(workerVisibleToOrg.avatarUrl, "https://example.com/avatar.webp");

  const logoutRes = await req("/api/v1/auth/logout", {
    method: "POST",
    headers: {
      Origin: origin,
      Authorization: `Bearer ${signupRes.data.sessionToken}`,
    },
  });
  assert.equal(logoutRes.status, 204);

  const expiredMe = await req("/api/v1/auth/me", {
    headers: {
      Authorization: `Bearer ${signupRes.data.sessionToken}`,
    },
  });
  assert.equal(expiredMe.status, 401);

  // Verify helpful diagnostics on missing user vs wrong password and GET /auth/login
  const missingLogin = await req("/api/v1/auth/login", {
    method: "POST",
    body: { email: `nobody.${Date.now()}@sangam.in`, password: "Password123!" },
  });
  assert.equal(missingLogin.status, 401);
  assert.equal(missingLogin.data.reason, "account_not_found");

  const getLoginRes = await req("/api/v1/auth/login");
  assert.equal(getLoginRes.status, 405);
  assert.ok(getLoginRes.data.detail);
});

test("Duplicate prevention and database store deduplication preserve relationships", async () => {
  const { memoryStore, deduplicateMemoryStore } = await import("../src/db.js");

  // 1. Seed verified duplicates in memoryStore (same phone with whitespace/casing & duplicate event/shift/notif)
  memoryStore.users.push(
    {
      id: "dup-u-1",
      name: "Duplicate Tester",
      email: "DUP.TESTER@sangam.in",
      phone: "9988776655",
      role: "worker",
      password_salt: "s",
      password_hash: "h",
      available: false,
      available_dates: ["2026-12-20"],
      verified: false,
      email_verified: false,
      avatar_url: null,
    },
    {
      id: "dup-u-2",
      name: "Duplicate Tester",
      email: "dup.alt@sangam.in",
      phone: "+91 99887 76655",
      role: "worker",
      password_salt: "s",
      password_hash: "h",
      available: true,
      available_dates: ["2026-12-20", "2026-12-21"],
      verified: true,
      email_verified: true,
      supabase_auth_id: "auth-uuid-keep",
      avatar_url: "https://example.com/kept.webp",
    }
  );
  memoryStore.events.push({
    id: "dup-test-event-1",
    title: "Test Dedup Expo",
    venue: "Palace Grounds",
    address: "Jayamahal Road",
    date: "2027-03-14",
    time: "16:00",
    duty: "Ushering",
    required: 10,
    assigned: 1,
    status: "Published",
    owner_id: "dup-u-2",
  });
  memoryStore.shifts.push(
    {
      id: "dup-shift-1",
      worker_id: "dup-u-1",
      event_id: "dup-test-event-1",
      title: "Test Dedup Expo",
      venue: "Palace Grounds",
      address: "Jayamahal Road",
      date: "2027-03-14",
      reporting: "16:00",
      end_time: "22:00",
      duty: "Ushering",
      supervisor: "Lead",
      status: "Accepted",
      images: ["https://example.com/1.webp", "https://example.com/1.webp"],
    },
    {
      id: "dup-shift-2",
      worker_id: "dup-u-2",
      event_id: "dup-test-event-1",
      title: "Test Dedup Expo",
      venue: "Palace Grounds",
      address: "Jayamahal Road",
      date: "2027-03-14",
      reporting: "16:00",
      end_time: "22:00",
      duty: "Ushering",
      supervisor: "Lead",
      status: "Accepted",
      images: ["https://example.com/1.webp"],
    }
  );

  const report = deduplicateMemoryStore();
  assert.ok(report.detected >= 2);
  assert.ok(report.removed >= 2);

  // Only the complete user record survives with merged complementary availability dates
  const surviving = memoryStore.users.filter((u) => u.id === "dup-u-1" || u.id === "dup-u-2");
  assert.equal(surviving.length, 1);
  assert.equal(surviving[0].id, "dup-u-2");
  assert.deepEqual(surviving[0].available_dates, ["2026-12-20", "2026-12-21"]);
  assert.equal(surviving[0].avatar_url, "https://example.com/kept.webp");

  // Both shifts are now linked to dup-u-2 and duplicate (worker_id, event_id) active shift was removed
  const survivingShifts = memoryStore.shifts.filter((s) => s.worker_id === "dup-u-2" && s.event_id === "dup-test-event-1");
  assert.equal(survivingShifts.length, 1);

  // Clean synthetic test fixtures out of shared in-process memoryStore
  memoryStore.shifts = memoryStore.shifts.filter((s) => !s.id.startsWith("dup-shift-"));
  memoryStore.events = memoryStore.events.filter((e) => e.id !== "dup-test-event-1");
  memoryStore.users = memoryStore.users.filter((u) => !u.id.startsWith("dup-u-"));

  // 2. HTTP API rejects duplicate phone signup, duplicate event, and duplicate pending staffing request (409)
  const ts = Date.now();
  const orgSignup = await req("/api/v1/auth/signup", {
    method: "POST",
    body: {
      name: "Dup Guard Org",
      email: `dup.org.${ts}@sangam.test`,
      password: "Password123!",
      role: "organizer",
      phone: "9700011223",
    },
  });
  assert.equal(orgSignup.status, 201);

  const dupPhoneSignup = await req("/api/v1/auth/signup", {
    method: "POST",
    body: {
      name: "Second Org Same Phone",
      email: `dup.org2.${ts}@sangam.test`,
      password: "Password123!",
      role: "organizer",
      phone: "9700011223",
    },
  });
  assert.equal(dupPhoneSignup.status, 409);
  assert.equal(dupPhoneSignup.data.reason, "phone_exists");

  const orgCookie = orgSignup.cookie;
  const ev1 = await req("/api/v1/organizer/events", {
    method: "POST",
    cookie: orgCookie,
    body: {
      title: `Unique Expo ${ts}`,
      venue: "BIEC Bengaluru",
      date: "2027-02-10",
      time: "09:00",
      duty: "Ushering",
      required: 10,
    },
  });
  assert.equal(ev1.status, 201);

  const dupEv = await req("/api/v1/organizer/events", {
    method: "POST",
    cookie: orgCookie,
    body: {
      title: `  unique   expo ${ts}  `,
      venue: "biec bengaluru",
      date: "2027-02-10",
      time: "09:00",
      duty: "Ushering",
      required: 10,
    },
  });
  assert.equal(dupEv.status, 409);

  const sr1 = await req("/api/v1/organizer/requests", {
    method: "POST",
    cookie: orgCookie,
    body: { eventId: ev1.data.id, quantity: 5, duty: "Ushering" },
  });
  assert.equal(sr1.status, 201);

  const dupSr = await req("/api/v1/organizer/requests", {
    method: "POST",
    cookie: orgCookie,
    body: { eventId: ev1.data.id, quantity: 3, duty: "ushering" },
  });
  assert.equal(dupSr.status, 409);

  // 3. Signup rejects explicit unaccepted 18+ or policy agreements with 422
  const rejectUnder18 = await req("/api/v1/auth/signup", {
    method: "POST",
    body: {
      name: "Policy Check",
      email: `policy.age.${ts}@sangam.test`,
      password: "Password123!",
      role: "worker",
      phone: "9600011223",
      ageConfirmed: false,
      policyAccepted: true,
    },
  });
  assert.equal(rejectUnder18.status, 422);

  const rejectNoPolicy = await req("/api/v1/auth/signup", {
    method: "POST",
    body: {
      name: "Policy Check",
      email: `policy.terms.${ts}@sangam.test`,
      password: "Password123!",
      role: "worker",
      phone: "9600011224",
      ageConfirmed: true,
      policyAccepted: false,
    },
  });
  assert.equal(rejectNoPolicy.status, 422);
});

test("Real-time role & phone notifications, auto-enable cookie, and SSE stream", async () => {
  const ts = Date.now();
  const crewSignup = await req("/api/v1/auth/signup", {
    method: "POST",
    body: {
      name: "Notif Crew",
      email: `notif.crew.${ts}@sangam.test`,
      password: "Password123!",
      role: "worker",
      phone: "9511122233",
    },
  });
  assert.equal(crewSignup.status, 201);
  const rawSetCookie =
    typeof crewSignup.headers.getSetCookie === "function"
      ? crewSignup.headers.getSetCookie().join("; ")
      : crewSignup.headers.get("set-cookie") || "";
  assert.ok(rawSetCookie.includes("sangam_notif_prefs="), "Expected auto-enable notification cookie on signup");

  const orgSignup = await req("/api/v1/auth/signup", {
    method: "POST",
    body: {
      name: "Notif Organizer",
      email: `notif.org.${ts}@sangam.test`,
      password: "Password123!",
      role: "organizer",
      phone: "9511122244",
    },
  });
  assert.equal(orgSignup.status, 201);

  // Both accounts receive immediate welcome notifications tailored to registered phone & role with SANGAM logo
  const crewNotifsBefore = await req("/api/v1/notifications", { cookie: crewSignup.cookie });
  assert.equal(crewNotifsBefore.status, 200);
  const crewWelcome = crewNotifsBefore.data.find((n) => n.notification_type === "ACCOUNT_CREATED");
  assert.ok(crewWelcome, "Expected Crew welcome notification on account creation");
  assert.equal(crewWelcome.metadata?.targetRole, "worker");
  assert.equal(crewWelcome.metadata?.registeredPhone, "9511122233");
  assert.equal(crewWelcome.metadata?.logoUrl, "/images/sangam-logo.jpg");

  const orgNotifsBefore = await req("/api/v1/notifications", { cookie: orgSignup.cookie });
  assert.equal(orgNotifsBefore.status, 200);
  const orgWelcome = orgNotifsBefore.data.find((n) => n.notification_type === "ACCOUNT_CREATED");
  assert.ok(orgWelcome, "Expected Organizer welcome notification on account creation");
  assert.equal(orgWelcome.metadata?.targetRole, "organizer");
  assert.equal(orgWelcome.metadata?.registeredPhone, "9511122244");

  // Publishing a new event dispatches role-targeted alerts (Organizer confirmation + Crew opportunity)
  const createEvent = await req("/api/v1/organizer/events", {
    method: "POST",
    cookie: orgSignup.cookie,
    body: {
      title: `Notif Summit ${ts}`,
      venue: "KTPO Whitefield",
      date: "2027-03-12",
      time: "10:00",
      duty: "Registration & Check-in",
      required: 6,
    },
  });
  assert.equal(createEvent.status, 201);

  if (createEvent.data.status !== "Published") {
    const adminLogin = await req("/api/v1/auth/login", {
      method: "POST",
      body: { email: ENV.ADMIN_EMAIL, password: ENV.ADMIN_SEED_PASSWORD },
    });
    assert.equal(adminLogin.status, 200);
    const approveRes = await req(`/api/v1/admin/events/${createEvent.data.id}`, {
      method: "PATCH",
      cookie: adminLogin.cookie,
      body: { status: "Published" },
    });
    assert.equal(approveRes.status, 200);
  }

  // Wait briefly for fire-and-forget async event lifecycle notifications
  await new Promise((r) => setTimeout(r, 40));

  const orgNotifsAfter = await req("/api/v1/notifications", { cookie: orgSignup.cookie });
  assert.ok(
    orgNotifsAfter.data.some((n) => n.notification_type === "EVENT_SUBMITTED" || n.notification_type === "EVENT_PUBLISHED"),
    "Expected Organizer event notification"
  );

  const crewNotifsAfter = await req("/api/v1/notifications", { cookie: crewSignup.cookie });
  assert.equal(crewNotifsAfter.status, 200);
  const eventAlert = crewNotifsAfter.data.find((n) => n.notification_type === "NEW_EVENT_OPPORTUNITY");
  assert.ok(eventAlert, "Expected NEW_EVENT_OPPORTUNITY alert for Crew user");

  // SSE stream emits initial connected event when authenticated
  const controller = new AbortController();
  const streamRes = await fetch(`${baseUrl}/api/v1/notifications/stream`, {
    headers: { Cookie: crewSignup.cookie },
    signal: controller.signal,
  });
  assert.equal(streamRes.status, 200);
  assert.ok(String(streamRes.headers.get("content-type")).includes("text/event-stream"));
  const reader = streamRes.body.getReader();
  const { value } = await reader.read();
  const firstFrame = new TextDecoder().decode(value);
  assert.ok(firstFrame.includes("event: connected"), `Expected connected SSE frame, got: ${firstFrame}`);
  controller.abort();

  // Marking all notifications read clears unread state
  const readAll = await req("/api/v1/notifications/read-all", {
    method: "POST",
    cookie: crewSignup.cookie,
  });
  assert.equal(readAll.status, 200);
  const crewNotifsFinal = await req("/api/v1/notifications", { cookie: crewSignup.cookie });
  assert.ok(crewNotifsFinal.data.every((n) => n.is_read === true));
});

test("Admin login normalization, session persistence, RBAC isolation, and logout lifecycle", async () => {
  const ts = Date.now();
  // 1. Login with mixed-case and whitespace around configured ADMIN_EMAIL
  const adminLogin = await req("/api/v1/auth/login", {
    method: "POST",
    body: {
      email: `  ${ENV.ADMIN_EMAIL.toUpperCase()}  `,
      password: ENV.ADMIN_SEED_PASSWORD,
    },
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.data.user.role, "admin");
  assert.equal(adminLogin.data.user.email, ENV.ADMIN_EMAIL);
  assert.ok(adminLogin.data.sessionToken);

  // 2. Refresh / reload preserves authenticated admin session via cookie and Bearer
  const sessionCheck = await req("/api/v1/auth/session", { cookie: adminLogin.cookie });
  assert.equal(sessionCheck.status, 200);
  assert.equal(sessionCheck.data.authenticated, true);
  assert.equal(sessionCheck.data.user.role, "admin");

  const meBearer = await req("/api/v1/auth/me", {
    headers: { Authorization: `Bearer ${adminLogin.data.sessionToken}` },
  });
  assert.equal(meBearer.status, 200);
  assert.equal(meBearer.data.user.role, "admin");

  // 3. Admin can access admin-only dashboard endpoints
  const sysHealth = await req("/api/v1/admin/system-health", { cookie: adminLogin.cookie });
  assert.equal(sysHealth.status, 200);
  const payOverview = await req("/api/v1/admin/payments/overview", { cookie: adminLogin.cookie });
  assert.equal(payOverview.status, 200);
  const auditLogs = await req("/api/v1/admin/payments/audit-logs", { cookie: adminLogin.cookie });
  assert.equal(auditLogs.status, 200);

  // 4. Normal worker/organizer users are strictly blocked (403) from admin endpoints
  const workerSignup = await req("/api/v1/auth/signup", {
    method: "POST",
    body: {
      name: "Normal Crew",
      email: `normal.crew.${ts}@sangam.test`,
      password: "Password123!",
      role: "worker",
      phone: "9400011223",
    },
  });
  assert.equal(workerSignup.status, 201);
  assert.equal(workerSignup.data.user.role, "worker");
  const blockedSys = await req("/api/v1/admin/system-health", { cookie: workerSignup.cookie });
  assert.equal(blockedSys.status, 403);
  const blockedPay = await req("/api/v1/admin/payments/overview", { cookie: workerSignup.cookie });
  assert.equal(blockedPay.status, 403);

  // 5. Logout revokes admin session cleanly
  const logoutRes = await req("/api/v1/auth/logout", {
    method: "POST",
    cookie: adminLogin.cookie,
  });
  assert.equal(logoutRes.status, 204);

  const afterLogoutMe = await req("/api/v1/auth/me", { cookie: adminLogin.cookie });
  assert.equal(afterLogoutMe.status, 401);
  const afterLogoutSession = await req("/api/v1/auth/session", { cookie: adminLogin.cookie });
  assert.equal(afterLogoutSession.status, 200);
  assert.equal(afterLogoutSession.data.authenticated, false);
  const afterLogoutSys = await req("/api/v1/admin/system-health", {
    headers: { Authorization: `Bearer ${adminLogin.data.sessionToken}` },
  });
  assert.equal(afterLogoutSys.status, 401);
});

test("Newly created Crew and Organizer accounts persist and can log back in cleanly", async () => {
  const ts = Date.now();
  const crewEmail = `Persist.Crew.${ts}@sangam.test`;
  const orgEmail = `Persist.Org.${ts}@sangam.test`;

  const crewSignup = await req("/api/v1/auth/signup", {
    method: "POST",
    body: {
      name: "Persist Crew",
      email: crewEmail,
      password: "Password123!",
      role: "worker",
      phone: "9333344455",
    },
  });
  assert.equal(crewSignup.status, 201);

  const orgSignup = await req("/api/v1/auth/signup", {
    method: "POST",
    body: {
      name: "Persist Organizer",
      email: orgEmail,
      password: "Password123!",
      role: "organizer",
      phone: "9333344466",
    },
  });
  assert.equal(orgSignup.status, 201);

  await req("/api/v1/auth/logout", { method: "POST", cookie: crewSignup.cookie });
  await req("/api/v1/auth/logout", { method: "POST", cookie: orgSignup.cookie });

  const crewRelogin = await req("/api/v1/auth/login", {
    method: "POST",
    body: { email: `  ${crewEmail.toLowerCase()}  `, password: "Password123!" },
  });
  assert.equal(crewRelogin.status, 200);
  assert.equal(crewRelogin.data.user.role, "worker");

  const orgRelogin = await req("/api/v1/auth/login", {
    method: "POST",
    body: { email: orgEmail.toUpperCase(), password: "Password123!" },
  });
  assert.equal(orgRelogin.status, 200);
  assert.equal(orgRelogin.data.user.role, "organizer");

  // Admin dashboard state lists both newly created users
  const adminLogin = await req("/api/v1/auth/login", {
    method: "POST",
    body: { email: ENV.ADMIN_EMAIL, password: ENV.ADMIN_SEED_PASSWORD },
  });
  assert.equal(adminLogin.status, 200);
  const adminUsers = adminLogin.data.data?.users || [];
  assert.ok(adminUsers.some((u) => u.email === crewEmail.toLowerCase()), "Admin should see Persist Crew");
  assert.ok(adminUsers.some((u) => u.email === orgEmail.toLowerCase()), "Admin should see Persist Organizer");
});
