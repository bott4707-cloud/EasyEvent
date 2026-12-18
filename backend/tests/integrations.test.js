import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

process.env.NODE_ENV = "test";
process.env.PORT = "0";
process.env.SESSION_SECRET = "test-integrations-secret-key-at-least-32-chars";
process.env.PAYMENT_WEBHOOK_SECRET = "test-webhook-secret-key";
process.env.N8N_WEBHOOK_SECRET = "test-n8n-webhook-secret-key";

const { createApp } = await import("../src/server.js");
const { memoryStore } = await import("../src/db.js");
const { setOAuthTestAdapter } = await import("../src/services/oauthService.js");
const {
  setGeminiTestAdapter,
  resetGeminiRateLimitsForTest,
  sanitizeTextForGemini,
  sanitizeObjectForGemini,
} = await import("../src/services/geminiService.js");
const {
  setN8nDeliveryTestAdapter,
  resetN8nOutboxForTest,
  dispatchDatabaseWork,
  processPendingN8nOutbox,
  verifyN8nSignature,
} = await import("../src/n8n.js");
const { ENV } = await import("../src/config/env.js");
const {
  encryptField,
  decryptField,
  sanitizeDestinationForClient,
  redactSecretsFromText,
} = await import("../src/utils/cryptoVault.js");

function createClient(baseUrl) {
  const cookies = new Map();

  async function req(path, options = {}) {
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(options.headers || {}),
    };
    if (cookies.size > 0) {
      headers.Cookie = Array.from(cookies.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
    }
    const res = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers,
      redirect: "manual",
    });

    const setCookies =
      typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : res.headers.get("set-cookie")
          ? [res.headers.get("set-cookie")]
          : [];

    for (const raw of setCookies) {
      if (!raw) continue;
      const [pair] = raw.split(";");
      const eqIdx = pair.indexOf("=");
      if (eqIdx > 0) {
        const k = pair.slice(0, eqIdx).trim();
        const v = pair.slice(eqIdx + 1).trim();
        if (!v) cookies.delete(k);
        else cookies.set(k, v);
      }
    }

    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }
    return { status: res.status, headers: res.headers, json };
  }

  return { req, cookies };
}

test("Social Auth: Google & Facebook OAuth flows, identity linking, state validation, suspension & admin guard", async () => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    setOAuthTestAdapter({
      google: async ({ code }) => {
        if (code === "google-new-worker") {
          return {
            provider: "google",
            providerUserId: "google-sub-1001",
            email: "gworker@example.com",
            emailVerified: true,
            name: "Google Worker",
            avatarUrl: "https://example.com/g.png",
          };
        }
        if (code === "google-second-user") {
          return {
            provider: "google",
            providerUserId: "google-sub-2002",
            email: "gsecond@example.com",
            emailVerified: true,
            name: "Second Google User",
            avatarUrl: null,
          };
        }
        throw new Error("Invalid Google code");
      },
      facebook: async ({ code }) => {
        if (code === "fb-no-email") {
          return {
            provider: "facebook",
            providerUserId: "fb-id-9001",
            email: null, // User did not share email
            emailVerified: false,
            name: "Facebook Crew Member",
            avatarUrl: null,
          };
        }
        throw new Error("Invalid Facebook code");
      },
    });

    // 1. New Google registration (even if requestedRole=admin, must downgrade to worker)
    const gClient = createClient(baseUrl);
    const startG = await gClient.req("/api/v1/auth/oauth/google?role=admin&format=json");
    assert.equal(startG.status, 200);
    assert.ok(startG.json.state);

    // Invalid state must fail
    const badState = await gClient.req("/api/v1/auth/oauth/google/callback?code=google-new-worker&state=tampered");
    assert.equal(badState.status, 400);
    assert.equal(badState.json.reason, "invalid_oauth_state");

    // Restart with valid state
    const startG2 = await gClient.req("/api/v1/auth/oauth/google?role=admin&format=json");
    const cbG1 = await gClient.req(
      `/api/v1/auth/oauth/google/callback?code=google-new-worker&state=${encodeURIComponent(startG2.json.state)}`
    );
    assert.equal(cbG1.status, 201);
    assert.equal(cbG1.json.isNewUser, true);
    assert.equal(cbG1.json.user.role, "worker"); // Admin privilege protection
    assert.ok(gClient.cookies.get("easyevent_session"));
    const createdUserId = cbG1.json.user.id;

    // 2. Returning Google login -> same user, no duplicate
    const gReturn = createClient(baseUrl);
    const startGRet = await gReturn.req("/api/v1/auth/oauth/google?format=json");
    const cbGRet = await gReturn.req(
      `/api/v1/auth/oauth/google/callback?code=google-new-worker&state=${encodeURIComponent(startGRet.json.state)}`
    );
    assert.equal(cbGRet.status, 200);
    assert.equal(cbGRet.json.isNewUser, false);
    assert.equal(cbGRet.json.user.id, createdUserId);

    // 3. Suspended account rejection
    const storedUser = memoryStore.users.find((u) => u.id === createdUserId);
    storedUser.suspended_until = new Date(Date.now() + 86400000).toISOString();
    const gSusp = createClient(baseUrl);
    const startGSusp = await gSusp.req("/api/v1/auth/oauth/google?format=json");
    const cbGSusp = await gSusp.req(
      `/api/v1/auth/oauth/google/callback?code=google-new-worker&state=${encodeURIComponent(startGSusp.json.state)}`
    );
    assert.equal(cbGSusp.status, 403);
    assert.equal(cbGSusp.json.reason, "account_suspended");
    storedUser.suspended_until = null;

    // 4. New Facebook registration without email + returning Facebook login
    const fbClient = createClient(baseUrl);
    const startFb = await fbClient.req("/api/v1/auth/oauth/facebook?role=organizer&format=json");
    const cbFb = await fbClient.req(
      `/api/v1/auth/oauth/facebook/callback?code=fb-no-email&state=${encodeURIComponent(startFb.json.state)}`
    );
    assert.equal(cbFb.status, 201);
    assert.equal(cbFb.json.user.role, "organizer");
    const fbUserId = cbFb.json.user.id;

    const fbReturn = createClient(baseUrl);
    const startFbRet = await fbReturn.req("/api/v1/auth/oauth/facebook?format=json");
    const cbFbRet = await fbReturn.req(
      `/api/v1/auth/oauth/facebook/callback?code=fb-no-email&state=${encodeURIComponent(startFbRet.json.state)}`
    );
    assert.equal(cbFbRet.status, 200);
    assert.equal(cbFbRet.json.user.id, fbUserId);

    // 5. Duplicate identity rejection when another user tries to link already-linked Google sub
    const startLinkDup = await fbClient.req("/api/v1/auth/oauth/google?mode=link&format=json");
    const cbLinkDup = await fbClient.req(
      `/api/v1/auth/oauth/google/callback?code=google-new-worker&state=${encodeURIComponent(startLinkDup.json.state)}`
    );
    assert.equal(cbLinkDup.status, 409);
    assert.equal(cbLinkDup.json.reason, "identity_already_linked");

    // 6. Valid linking & unlinking on fbClient
    const startLinkOk = await fbClient.req("/api/v1/auth/oauth/google?mode=link&format=json");
    const cbLinkOk = await fbClient.req(
      `/api/v1/auth/oauth/google/callback?code=google-second-user&state=${encodeURIComponent(startLinkOk.json.state)}`
    );
    assert.equal(cbLinkOk.status, 200);
    assert.equal(cbLinkOk.json.linked, true);

    const listIdent = await fbClient.req("/api/v1/auth/identities");
    assert.equal(listIdent.status, 200);
    assert.equal(listIdent.json.identities.length, 2);

    const unlinkRes = await fbClient.req("/api/v1/auth/identities/google", { method: "DELETE" });
    assert.equal(unlinkRes.status, 200);
  } finally {
    setOAuthTestAdapter(null);
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Gemini AI: structured responses, PII redaction, missing key, invalid model, rate limit, timeout, and RBAC", async () => {
  // 1. Sensitive information filtering
  const redactedText = sanitizeTextForGemini(
    "Contact ravi@gmail.com, phone 9876543210, UPI ravi@okicici, key AQ.Ab8RN6Kj8U3VyoOkLVOH3GeO123456"
  );
  assert.ok(!redactedText.includes("ravi@gmail.com"));
  assert.ok(!redactedText.includes("9876543210"));
  assert.ok(!redactedText.includes("AQ.Ab8RN6Kj8U3VyoOkLVOH3GeO123456"));

  const redactedObj = sanitizeObjectForGemini({
    title: "Expo",
    password: "secret",
    token: "tok_123",
    email: "secret@example.com",
  });
  assert.equal(redactedObj.password, undefined);
  assert.equal(redactedObj.token, undefined);
  assert.equal(redactedObj.email, undefined);
  assert.equal(redactedObj.title, "Expo");

  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const savedKey = ENV.GEMINI_API_KEY;
  const savedModel = ENV.GEMINI_MODEL;

  try {
    // Sign up organizer & worker
    const org = createClient(baseUrl);
    await org.req("/api/v1/auth/signup", {
      method: "POST",
      body: JSON.stringify({
        name: "AI Org",
        email: "ai.org@example.com",
        phone: "9000112233",
        password: "Password123!",
        role: "organizer",
        ageConfirmed: true,
        policyAccepted: true,
      }),
    });

    const worker = createClient(baseUrl);
    await worker.req("/api/v1/auth/signup", {
      method: "POST",
      body: JSON.stringify({
        name: "AI Worker",
        email: "ai.worker@example.com",
        phone: "9000112244",
        password: "Password123!",
        role: "worker",
        ageConfirmed: true,
        policyAccepted: true,
      }),
    });

    // Unauthenticated & RBAC enforcement
    const unauth = createClient(baseUrl);
    const unauthRes = await unauth.req("/api/v1/ai/organizer/event-description", {
      method: "POST",
      body: JSON.stringify({ title: "Expo" }),
    });
    assert.equal(unauthRes.status, 401);

    const workerForbidden = await worker.req("/api/v1/ai/organizer/event-description", {
      method: "POST",
      body: JSON.stringify({ title: "Expo" }),
    });
    assert.equal(workerForbidden.status, 403);

    // Missing API key when no test adapter
    setGeminiTestAdapter(null);
    ENV.GEMINI_API_KEY = "";
    const missingKeyRes = await org.req("/api/v1/ai/organizer/event-description", {
      method: "POST",
      body: JSON.stringify({ title: "Bengaluru Tech Expo" }),
    });
    assert.equal(missingKeyRes.status, 503);

    // Invalid model configuration
    ENV.GEMINI_MODEL = "bad model / !";
    const badModelRes = await org.req("/api/v1/ai/organizer/event-description", {
      method: "POST",
      body: JSON.stringify({ title: "Bengaluru Tech Expo" }),
    });
    assert.equal(badModelRes.status, 500);
    ENV.GEMINI_MODEL = "gemini-2.5-flash";

    // Valid AI request
    resetGeminiRateLimitsForTest();
    setGeminiTestAdapter(async () => ({
      description: "Join Bengaluru Tech Expo as part of our hospitality crew.",
      summary: "Full-day hospitality & registration support.",
      checklist: ["Arrive 30m early", "Carry ID card"],
      requirements: ["Formal black attire"],
      promotionalText: "Apply now for confirmed event shifts!",
    }));
    const validRes = await org.req("/api/v1/ai/organizer/event-description", {
      method: "POST",
      body: JSON.stringify({ title: "Bengaluru Tech Expo", venue: "BIEC" }),
    });
    assert.equal(validRes.status, 200);
    assert.ok(validRes.json.description.includes("Bengaluru Tech Expo"));

    // Invalid AI response
    setGeminiTestAdapter(async () => "not-valid-json");
    const invalidRes = await org.req("/api/v1/ai/organizer/event-description", {
      method: "POST",
      body: JSON.stringify({ title: "Bengaluru Tech Expo" }),
    });
    assert.equal(invalidRes.status, 500);

    // Timeout simulation
    setGeminiTestAdapter(async () => {
      const e = new Error("aborted");
      e.name = "AbortError";
      throw e;
    });
    const timeoutRes = await org.req("/api/v1/ai/organizer/event-description", {
      method: "POST",
      body: JSON.stringify({ title: "Bengaluru Tech Expo" }),
    });
    assert.equal(timeoutRes.status, 504);

    // Rate limit simulation (429)
    setGeminiTestAdapter(async () => {
      const e = new Error("Rate limit exceeded");
      e.statusCode = 429;
      throw e;
    });
    const rateRes = await org.req("/api/v1/ai/organizer/event-description", {
      method: "POST",
      body: JSON.stringify({ title: "Bengaluru Tech Expo" }),
    });
    assert.equal(rateRes.status, 429);
  } finally {
    ENV.GEMINI_API_KEY = savedKey;
    ENV.GEMINI_MODEL = savedModel;
    setGeminiTestAdapter(null);
    await new Promise((resolve) => server.close(resolve));
  }
});

test("n8n Automation: HMAC signature, outbox persistence, duplicate rejection, retries, and fail-safe when disabled/unavailable", async () => {
  resetN8nOutboxForTest();
  const prevEnabled = process.env.N8N_ENABLED;

  try {
    // 1. Disabled mode -> persists SKIPPED in outbox without throwing
    process.env.N8N_ENABLED = "false";
    const skipped = await dispatchDatabaseWork({
      eventId: "evt-skip-1",
      action: "user.created",
      workType: "USER_REGISTRATION",
      table: "users",
      payload: { userId: "u1", password: "should-be-redacted" },
      awaitDelivery: true,
    });
    assert.equal(skipped.eventId, "evt-skip-1");
    assert.equal(skipped.databaseWork.payload.password, undefined);
    const outboxSkipped = memoryStore.n8nOutbox.find((o) => o.event_id === "evt-skip-1");
    assert.equal(outboxSkipped.status, "SKIPPED");

    // 2. Duplicate event rejection
    const dup = await dispatchDatabaseWork({
      eventId: "evt-skip-1",
      action: "user.created",
      workType: "USER_REGISTRATION",
      table: "users",
      payload: { userId: "u1" },
    });
    assert.equal(dup.duplicate, true);

    // 3. Enabled & temporary failure -> FAILED in outbox, then retry succeeds with valid HMAC signature
    process.env.N8N_ENABLED = "true";
    let shouldFail = true;
    let capturedHeaders = null;
    let capturedRawBody = null;

    setN8nDeliveryTestAdapter(async ({ headers, rawBody }) => {
      capturedHeaders = headers;
      capturedRawBody = rawBody;
      if (shouldFail) {
        return { status: 503, ok: false }; // n8n temporarily unavailable
      }
      return { status: 200, ok: true };
    });

    const failedFirst = await dispatchDatabaseWork({
      eventId: "evt-retry-1",
      action: "collection.verified",
      workType: "COLLECTION_VERIFIED",
      table: "organizer_payments",
      payload: { paymentId: "pay-1", amountPaise: 1155000 },
      awaitDelivery: true,
    });
    assert.equal(failedFirst.outboxStatus, "FAILED");

    shouldFail = false;
    const retried = await processPendingN8nOutbox({ force: true });
    assert.equal(retried.length, 1);
    assert.equal(retried[0].status, "DELIVERED");
    assert.equal(retried[0].attempts, 2);

    // Verify HMAC signature & invalid signature rejection
    const sigValid = verifyN8nSignature({
      rawBody: capturedRawBody,
      timestamp: capturedHeaders["X-EasyEvent-Timestamp"],
      eventId: capturedHeaders["X-EasyEvent-Event-Id"],
      signature: capturedHeaders["X-EasyEvent-Signature"],
      secret: process.env.N8N_WEBHOOK_SECRET,
    });
    assert.equal(sigValid, true);

    const sigTampered = verifyN8nSignature({
      rawBody: capturedRawBody,
      timestamp: capturedHeaders["X-EasyEvent-Timestamp"],
      eventId: capturedHeaders["X-EasyEvent-Event-Id"],
      signature: "tampered-signature",
      secret: process.env.N8N_WEBHOOK_SECRET,
    });
    assert.equal(sigTampered, false);
  } finally {
    process.env.N8N_ENABLED = prevEnabled;
    setN8nDeliveryTestAdapter(null);
  }
});

test("Crypto Vault: AES-256-GCM field encryption, tamper rejection, destination masking, and secret redaction", async () => {
  const secretUpi = "mehul.crew@okicici";
  const encrypted = encryptField(secretUpi);
  assert.ok(encrypted.startsWith("enc:v1:"));
  assert.ok(!encrypted.includes(secretUpi));
  assert.equal(decryptField(encrypted), secretUpi);

  // Tampering with ciphertext must fail authentication tag check
  const parts = encrypted.split(":");
  const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:${parts[3]}:AAAA${parts[4].slice(4)}`;
  assert.throws(() => decryptField(tampered));

  // Client sanitization must never expose raw upi_vpa or bank_ifsc
  const sanitized = sanitizeDestinationForClient({
    id: "dest-1",
    worker_id: "w-1",
    destination_type: "UPI",
    account_holder_name: "Mehul",
    upi_vpa: encrypted,
    bank_ifsc: encryptField("HDFC0001234"),
    masked_label: "me***@okicici",
    verification_status: "VERIFIED",
    is_default: true,
    created_at: new Date().toISOString(),
  });
  assert.equal(sanitized.upi_vpa, undefined);
  assert.equal(sanitized.bank_ifsc, undefined);
  assert.equal(sanitized.encryptedAtRest, true);
  assert.equal(sanitized.masked_label, "me***@okicici");

  // Error/log secret redaction
  const leaked = redactSecretsFromText(
    "Error connecting postgresql://user:pass@host:5432/db with AQ.Ab8RN6Kj8U3VyoOkLVOH3GeO12345 and Bearer tok_abc123"
  );
  assert.ok(!leaked.includes("pass@host"));
  assert.ok(!leaked.includes("AQ.Ab8RN6Kj8U3VyoOkLVOH3GeO12345"));
  assert.ok(!leaked.includes("tok_abc123"));
});
