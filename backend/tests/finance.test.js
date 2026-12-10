import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "";
process.env.SUPABASE_SERVICE_ROLE_KEY = "";
process.env.PAYMENT_WEBHOOK_SECRET = "test-finance-webhook-secret";

const { calculateCollectionBreakdown, formatPaiseINR } = await import(
  "../src/finance/calculator.js"
);
const { createApp } = await import("../src/server.js");
const { ENV } = await import("../src/config/env.js");

let server;
let baseUrl;

function signPayload(payloadObj) {
  const raw = JSON.stringify(payloadObj);
  return crypto
    .createHmac("sha256", ENV.PAYMENT_WEBHOOK_SECRET)
    .update(raw)
    .digest("hex");
}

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
  return { status: res.status, data, cookie: nextCookie };
}

test.before(async () => {
  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

test("Mandatory Calculation Tests: 20 crew, 12 crew, and single worker paise-exact 5% commission", () => {
  // Test 1: 20 crew * ₹550 = ₹11,000, Commission = ₹550, Collection = ₹11,550
  const t1 = calculateCollectionBreakdown({
    wagesPaise: Array.from({ length: 20 }, () => 55000),
    commissionBps: 500,
  });
  assert.equal(t1.crewSubtotalPaise, 1100000);
  assert.equal(t1.platformFeePaise, 55000);
  assert.equal(t1.collectionAmountPaise, 1155000);
  assert.equal(formatPaiseINR(t1.collectionAmountPaise), "₹11,550");

  // Test 2: 12 confirmed crew * ₹550 = ₹6,600, Commission = ₹330, Collection = ₹6,930
  const t2 = calculateCollectionBreakdown({
    wagesPaise: Array.from({ length: 12 }, () => 55000),
    commissionBps: 500,
  });
  assert.equal(t2.crewSubtotalPaise, 660000);
  assert.equal(t2.platformFeePaise, 33000);
  assert.equal(t2.collectionAmountPaise, 693000);
  assert.equal(formatPaiseINR(t2.collectionAmountPaise), "₹6,930");

  // Test 3: 1 confirmed worker * ₹550 = ₹550, Commission = ₹27.50, Collection = ₹577.50
  const t3 = calculateCollectionBreakdown({
    wagesPaise: [55000],
    commissionBps: 500,
  });
  assert.equal(t3.crewSubtotalPaise, 55000);
  assert.equal(t3.platformFeePaise, 2750);
  assert.equal(t3.collectionAmountPaise, 57750);
  assert.equal(formatPaiseINR(t3.platformFeePaise), "₹27.50");
  assert.equal(formatPaiseINR(t3.collectionAmountPaise), "₹577.50");
});

test("Automated Financial Lifecycle: assignment confirmation, webhooks, payouts, RBAC, and integrity guards", async () => {
  const ts = Date.now();

  const org1 = await req("/api/v1/auth/signup", {
    method: "POST",
    body: {
      name: "Fin Org 1",
      email: `fin.org1.${ts}@sangam.test`,
      password: "Password123!",
      role: "organizer",
      phone: "9111100001",
    },
  });
  const org2 = await req("/api/v1/auth/signup", {
    method: "POST",
    body: {
      name: "Fin Org 2",
      email: `fin.org2.${ts}@sangam.test`,
      password: "Password123!",
      role: "organizer",
      phone: "9111100002",
    },
  });
  const w1 = await req("/api/v1/auth/signup", {
    method: "POST",
    body: {
      name: "Fin Worker 1",
      email: `fin.w1.${ts}@sangam.test`,
      password: "Password123!",
      role: "worker",
      phone: "9111100003",
    },
  });
  const w2 = await req("/api/v1/auth/signup", {
    method: "POST",
    body: {
      name: "Fin Worker 2",
      email: `fin.w2.${ts}@sangam.test`,
      password: "Password123!",
      role: "worker",
      phone: "9111100004",
    },
  });
  const admin = await req("/api/v1/auth/login", {
    method: "POST",
    body: { email: ENV.ADMIN_EMAIL, password: ENV.ADMIN_SEED_PASSWORD },
  });
  assert.equal(org1.status, 201);
  assert.equal(w1.status, 201);
  assert.equal(admin.status, 200);

  // Create event for 20 crew at ₹550/worker (only confirmed crew will be charged)
  const ev = await req("/api/v1/organizer/events", {
    method: "POST",
    cookie: org1.cookie,
    body: {
      title: `Bengaluru Grand Exhibition ${ts}`,
      venue: "BIEC Bengaluru",
      date: "2027-05-20",
      time: "09:00",
      endTime: "18:00",
      duty: "Guest relations",
      required: 20,
      ratePerWorkerInr: 550,
    },
  });
  assert.equal(ev.status, 201);
  const eventId = ev.data.id;
  assert.equal(ev.data.default_crew_rate_paise, 55000);

  // Workers apply -> stored as PENDING & UNFUNDED
  const app1 = await req("/api/v1/worker/apply", {
    method: "POST",
    cookie: w1.cookie,
    body: { eventId, duty: "Guest relations" },
  });
  const app2 = await req("/api/v1/worker/apply", {
    method: "POST",
    cookie: w2.cookie,
    body: { eventId, duty: "Guest relations" },
  });
  assert.equal(app1.status, 201);
  assert.equal(app2.status, 201);
  assert.equal(app1.data.assignment_status, "PENDING");
  assert.equal(app1.data.funding_status, "UNFUNDED");
  assert.equal(app1.data.agreed_wage_paise, 55000);

  // Guard: Another organizer cannot confirm org1's assignments
  const hijackAttempt = await req("/api/v1/organizer/assignments/confirm", {
    method: "POST",
    cookie: org2.cookie,
    body: { eventId, shiftIds: [app1.data.id], paymentMethod: "UPI_QR" },
  });
  assert.equal(hijackAttempt.status, 403);

  // Org1 confirms ONLY worker 1 (18 unfilled + worker 2 unselected are NOT charged)
  const confirmOrder = await req("/api/v1/organizer/assignments/confirm", {
    method: "POST",
    cookie: org1.cookie,
    body: { eventId, shiftIds: [app1.data.id], paymentMethod: "UPI_QR" },
  });
  assert.equal(confirmOrder.status, 201);
  assert.equal(confirmOrder.data.breakdown.confirmedCrewCount, 1);
  assert.equal(confirmOrder.data.breakdown.crewSubtotalPaise, 55000);
  assert.equal(confirmOrder.data.breakdown.platformFeePaise, 2750);
  assert.equal(confirmOrder.data.breakdown.collectionAmountPaise, 57750);

  // Unpaid collection does NOT fund assignment yet
  const w1EarningsBeforePay = await req("/api/v1/worker/earnings", { cookie: w1.cookie });
  assert.equal(w1EarningsBeforePay.status, 200);
  assert.equal(w1EarningsBeforePay.data.assignments[0].fundingStatus, "AWAITING_FUNDING");

  // Worker 2 cannot see Worker 1's assignments/payouts
  const w2Earnings = await req("/api/v1/worker/earnings", { cookie: w2.cookie });
  assert.equal(w2Earnings.status, 200);
  assert.ok(w2Earnings.data.assignments.every((a) => a.shiftId !== app1.data.id));

  // Guard: Editing event default rate does NOT change agreed wage on confirmed/selected shift
  const editRate = await req(`/api/v1/organizer/events/${eventId}`, {
    method: "PATCH",
    cookie: org1.cookie,
    body: { ratePerWorkerInr: 900 },
  });
  assert.equal(editRate.status, 200);

  // Invalid webhook signature is rejected (401)
  const colWebhookBody = {
    webhookEventId: `wh_col_${ts}`,
    transactionId: confirmOrder.data.payment.provider_transaction_id,
    providerOrderId: confirmOrder.data.payment.provider_order_id,
    providerReferenceId: `UTR_COL_${ts}`,
    status: "VERIFIED",
    amountPaise: 57750,
  };
  const badSigRes = await req("/api/v1/webhooks/payments/collection", {
    method: "POST",
    headers: { "x-webhook-signature": "invalid-signature" },
    body: colWebhookBody,
  });
  assert.equal(badSigRes.status, 401);

  // Valid signed webhook verifies collection and funds ONLY Worker 1
  const validSig = signPayload(colWebhookBody);
  const okWebhook = await req("/api/v1/webhooks/payments/collection", {
    method: "POST",
    headers: { "x-webhook-signature": validSig },
    body: colWebhookBody,
  });
  assert.equal(okWebhook.status, 200);
  assert.equal(okWebhook.data.payment.status, "VERIFIED");

  // Repeated webhook is deduplicated and does not create duplicate collections
  const dupWebhook = await req("/api/v1/webhooks/payments/collection", {
    method: "POST",
    headers: { "x-webhook-signature": validSig },
    body: colWebhookBody,
  });
  assert.equal(dupWebhook.status, 200);
  assert.equal(dupWebhook.data.deduplicated, true);

  // Synthetic placeholder UPI ID is rejected by destination verification
  const badDest = await req("/api/v1/worker/payout-destinations", {
    method: "POST",
    cookie: w1.cookie,
    body: {
      destinationType: "UPI",
      accountHolderName: "Fin Worker 1",
      upiVpa: "9111100003@upi",
    },
  });
  assert.equal(badDest.status, 422);

  // Attendance verification BEFORE worker has a verified destination blocks transfer (status FAILED, not PAID)
  const attend1 = await req("/api/v1/organizer/attendance", {
    method: "POST",
    cookie: org1.cookie,
    body: { shiftId: app1.data.id, attended: true },
  });
  assert.equal(attend1.status, 200);
  assert.equal(attend1.data.shift.status, "Completed");
  assert.equal(attend1.data.payoutAttempt.payout.status, "FAILED");
  assert.equal(attend1.data.payoutAttempt.payout.failure_code, "MISSING_VERIFIED_DESTINATION");

  // No-show worker (worker 2) gets NOT_ELIGIBLE and cannot receive payout
  const attend2NoShow = await req("/api/v1/organizer/attendance", {
    method: "POST",
    cookie: org1.cookie,
    body: { shiftId: app2.data.id, attended: false },
  });
  assert.equal(attend2NoShow.status, 200);
  assert.equal(attend2NoShow.data.shift.status, "Did Not Attend");
  assert.equal(attend2NoShow.data.shift.payout_status, "NOT_ELIGIBLE");

  // Worker 1 saves genuine verified UPI destination & Admin retries failed payout
  const okDest = await req("/api/v1/worker/payout-destinations", {
    method: "POST",
    cookie: w1.cookie,
    body: {
      destinationType: "UPI",
      accountHolderName: "Fin Worker 1",
      upiVpa: "finworker1@okicici",
    },
  });
  assert.equal(okDest.status, 201);

  const payoutId = attend1.data.payoutAttempt.payout.id;
  const retryRes = await req(`/api/v1/admin/payouts/${payoutId}/retry`, {
    method: "POST",
    cookie: admin.cookie,
  });
  assert.equal(retryRes.status, 200);
  assert.equal(retryRes.data.payout.status, "PROCESSING");

  // Confirmed wage remained 55000 paise even after event rate was edited to 900 INR
  assert.equal(retryRes.data.payout.amount_paise, 55000);

  // Authoritative payout webhook transitions payout to PAID (and deduplicates repeats)
  const poutWebhookBody = {
    webhookEventId: `wh_pout_${ts}`,
    payoutId,
    providerPayoutId: retryRes.data.payout.provider_payout_id,
    status: "PAID",
    paymentReference: `UTR_POUT_${ts}`,
  };
  const poutSig = signPayload(poutWebhookBody);
  const poutOk = await req("/api/v1/webhooks/payments/payout", {
    method: "POST",
    headers: { "x-webhook-signature": poutSig },
    body: poutWebhookBody,
  });
  assert.equal(poutOk.status, 200);
  assert.equal(poutOk.data.payout.status, "PAID");

  const poutRepeat = await req("/api/v1/webhooks/payments/payout", {
    method: "POST",
    headers: { "x-webhook-signature": poutSig },
    body: poutWebhookBody,
  });
  assert.equal(poutRepeat.status, 200);
  assert.equal(poutRepeat.data.deduplicated, true);

  // Admin overview reflects exact gross 5% commission (2750 paise), crew liabilities (55000), and paid payouts (55000)
  const overview = await req(`/api/v1/admin/payments/overview?search=${encodeURIComponent(`Exhibition ${ts}`)}`, {
    cookie: admin.cookie,
  });
  assert.equal(overview.status, 200);
  const evRow = overview.data.events.find((e) => e.eventId === eventId);
  assert.ok(evRow);
  assert.equal(evRow.grossCommissionPaise, 2750);
  assert.equal(evRow.confirmedCrewWagesPaise, 55000);
  assert.equal(evRow.totalCrewPaidPaise, 55000);

  // Refund webhook reconciles collection & allocation status cleanly
  const refundBody = {
    webhookEventId: `wh_ref_${ts}`,
    transactionId: confirmOrder.data.payment.provider_transaction_id,
    status: "REFUNDED",
  };
  const refRes = await req("/api/v1/webhooks/payments/collection", {
    method: "POST",
    headers: { "x-webhook-signature": signPayload(refundBody) },
    body: refundBody,
  });
  assert.equal(refRes.status, 200);
  assert.equal(refRes.data.payment.status, "REFUNDED");
});
