import crypto from "node:crypto";
import { ENV } from "../config/env.js";

const OAUTH_STATE_COOKIE = "easyevent_oauth_state";
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

let googleJwksCache = { keys: [], expiresAt: 0 };
let testAdapter = null;

/**
 * Allows automated tests (NODE_ENV=test ONLY) to inject deterministic provider responses.
 */
export function setOAuthTestAdapter(adapter) {
  if (!ENV.IS_TEST) {
    throw new Error("OAuth test adapter is strictly forbidden outside test environment.");
  }
  testAdapter = adapter;
}

export function getOAuthProviderAvailability() {
  return {
    googleEnabled: Boolean(
      (ENV.GOOGLE_CLIENT_ID && ENV.GOOGLE_CLIENT_SECRET) || (ENV.IS_TEST && testAdapter?.google)
    ),
    facebookEnabled: Boolean(
      (ENV.FACEBOOK_APP_ID && ENV.FACEBOOK_APP_SECRET) || (ENV.IS_TEST && testAdapter?.facebook)
    ),
  };
}

export function generatePkcePair() {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");
  return { codeVerifier, codeChallenge };
}

function signStatePayload(payloadObj) {
  const encoded = Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", ENV.SESSION_SECRET)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

function verifyStatePayload(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac("sha256", ENV.SESSION_SECRET)
    .update(encoded)
    .digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!parsed || !parsed.exp || Date.now() > Number(parsed.exp)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function setOAuthStateCookie(res, payload) {
  const signed = signStatePayload({
    ...payload,
    exp: Date.now() + OAUTH_STATE_TTL_MS,
  });
  res.cookie(OAUTH_STATE_COOKIE, signed, {
    httpOnly: true,
    secure: ENV.SESSION_COOKIE_SECURE,
    sameSite: "lax",
    maxAge: OAUTH_STATE_TTL_MS,
    path: "/",
  });
  return signed;
}

export function readAndClearOAuthStateCookie(req, res) {
  const raw = req.cookies?.[OAUTH_STATE_COOKIE];
  res.clearCookie(OAUTH_STATE_COOKIE, {
    httpOnly: true,
    secure: ENV.SESSION_COOKIE_SECURE,
    sameSite: "lax",
    path: "/",
  });
  return verifyStatePayload(raw);
}

export function resolveRedirectUri(req, provider) {
  if (provider === "google" && ENV.GOOGLE_REDIRECT_URI) {
    return ENV.GOOGLE_REDIRECT_URI;
  }
  if (provider === "facebook" && ENV.FACEBOOK_REDIRECT_URI) {
    return ENV.FACEBOOK_REDIRECT_URI;
  }
  const proto = req.headers["x-forwarded-proto"] || req.protocol || "http";
  const host = req.headers["x-forwarded-host"] || req.get("host");
  return `${proto}://${host}/api/v1/auth/oauth/${provider}/callback`;
}

export function buildGoogleAuthorizationUrl({ state, codeChallenge, nonce, redirectUri }) {
  const clientId = ENV.GOOGLE_CLIENT_ID || (ENV.IS_TEST ? "test-google-client-id" : "");
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export function buildFacebookAuthorizationUrl({ state, redirectUri }) {
  const appId = ENV.FACEBOOK_APP_ID || (ENV.IS_TEST ? "test-facebook-app-id" : "");
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "public_profile,email",
    state,
  });
  return `https://www.facebook.com/v21.0/dialog/oauth?${params.toString()}`;
}

async function fetchGoogleJwks() {
  if (googleJwksCache.keys.length > 0 && Date.now() < googleJwksCache.expiresAt) {
    return googleJwksCache.keys;
  }
  const resp = await fetch("https://www.googleapis.com/oauth2/v3/certs");
  if (!resp.ok) {
    throw new Error(`Failed to fetch Google JWKS (${resp.status})`);
  }
  const body = await resp.json();
  const keys = Array.isArray(body?.keys) ? body.keys : [];
  googleJwksCache = { keys, expiresAt: Date.now() + 60 * 60 * 1000 };
  return keys;
}

export async function verifyGoogleIdToken(idToken, { expectedNonce, expectedAudience }) {
  if (!idToken || typeof idToken !== "string") {
    throw new Error("Missing Google ID token.");
  }
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed Google ID token.");
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8"));
  const claims = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));

  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("Unsupported Google ID token signature algorithm.");
  }

  const keys = await fetchGoogleJwks();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    throw new Error("Google signing key not found for ID token.");
  }

  const publicKey = crypto.createPublicKey({ key: jwk, format: "jwk" });
  const verified = crypto.verify(
    "RSA-SHA256",
    Buffer.from(`${headerB64}.${payloadB64}`),
    publicKey,
    Buffer.from(sigB64, "base64url")
  );
  if (!verified) {
    throw new Error("Invalid Google ID token signature.");
  }

  const validIssuers = new Set(["https://accounts.google.com", "accounts.google.com"]);
  if (!validIssuers.has(claims.iss)) {
    throw new Error("Invalid Google ID token issuer.");
  }
  if (claims.aud !== expectedAudience) {
    throw new Error("Google ID token audience mismatch.");
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (!claims.exp || Number(claims.exp) <= nowSec) {
    throw new Error("Google ID token has expired.");
  }
  if (expectedNonce && claims.nonce !== expectedNonce) {
    throw new Error("Google ID token nonce mismatch.");
  }
  if (!claims.sub) {
    throw new Error("Google ID token missing subject identifier.");
  }

  return {
    provider: "google",
    providerUserId: String(claims.sub),
    email: claims.email ? String(claims.email).trim().toLowerCase() : null,
    emailVerified: Boolean(claims.email_verified),
    name: claims.name ? String(claims.name).trim() : null,
    avatarUrl: claims.picture ? String(claims.picture) : null,
  };
}

export async function verifyGoogleCallback({ code, codeVerifier, expectedNonce, redirectUri }) {
  if (ENV.IS_TEST && testAdapter?.google) {
    return await testAdapter.google({ code, codeVerifier, expectedNonce, redirectUri });
  }
  if (!ENV.GOOGLE_CLIENT_ID || !ENV.GOOGLE_CLIENT_SECRET) {
    throw new Error("Google OAuth is not configured on the server.");
  }

  const tokenResp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: ENV.GOOGLE_CLIENT_ID,
      client_secret: ENV.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      code_verifier: codeVerifier,
    }).toString(),
  });

  const tokenData = await tokenResp.json().catch(() => ({}));
  if (!tokenResp.ok || !tokenData.id_token) {
    throw new Error(tokenData.error_description || "Failed to exchange Google authorization code.");
  }

  return await verifyGoogleIdToken(tokenData.id_token, {
    expectedNonce,
    expectedAudience: ENV.GOOGLE_CLIENT_ID,
  });
}

export async function verifyFacebookCallback({ code, redirectUri }) {
  if (ENV.IS_TEST && testAdapter?.facebook) {
    return await testAdapter.facebook({ code, redirectUri });
  }
  if (!ENV.FACEBOOK_APP_ID || !ENV.FACEBOOK_APP_SECRET) {
    throw new Error("Facebook OAuth is not configured on the server.");
  }

  const tokenParams = new URLSearchParams({
    client_id: ENV.FACEBOOK_APP_ID,
    client_secret: ENV.FACEBOOK_APP_SECRET,
    redirect_uri: redirectUri,
    code,
  });
  const tokenResp = await fetch(
    `https://graph.facebook.com/v21.0/oauth/access_token?${tokenParams.toString()}`
  );
  const tokenData = await tokenResp.json().catch(() => ({}));
  if (!tokenResp.ok || !tokenData.access_token) {
    throw new Error(tokenData.error?.message || "Failed to exchange Facebook authorization code.");
  }

  const userToken = tokenData.access_token;
  const appAccessToken = `${ENV.FACEBOOK_APP_ID}|${ENV.FACEBOOK_APP_SECRET}`;
  const debugParams = new URLSearchParams({
    input_token: userToken,
    access_token: appAccessToken,
  });
  const debugResp = await fetch(
    `https://graph.facebook.com/debug_token?${debugParams.toString()}`
  );
  const debugJson = await debugResp.json().catch(() => ({}));
  const inspectData = debugJson?.data;
  if (!debugResp.ok || !inspectData?.is_valid || String(inspectData.app_id) !== ENV.FACEBOOK_APP_ID) {
    throw new Error("Facebook access token verification failed.");
  }

  const meParams = new URLSearchParams({
    fields: "id,name,email,picture.type(large)",
    access_token: userToken,
  });
  const meResp = await fetch(`https://graph.facebook.com/v21.0/me?${meParams.toString()}`);
  const meData = await meResp.json().catch(() => ({}));
  if (!meResp.ok || !meData.id) {
    throw new Error(meData.error?.message || "Failed to retrieve Facebook profile.");
  }

  return {
    provider: "facebook",
    providerUserId: String(meData.id),
    email: meData.email ? String(meData.email).trim().toLowerCase() : null,
    emailVerified: Boolean(meData.email),
    name: meData.name ? String(meData.name).trim() : null,
    avatarUrl: meData.picture?.data?.url || null,
  };
}
