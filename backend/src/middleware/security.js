import { ENV } from "../config/env.js";

/**
 * Sets baseline HTTP security headers across all responses.
 */
export function securityHeaders(_req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-XSS-Protection", "1; mode=block");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(self), payment=(self)"
  );
  if (ENV.IS_PRODUCTION) {
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains"
    );
  }
  next();
}

const SANGAM_WORKERS_ORIGIN_RE = /^https:\/\/([a-z0-9-]+\.)*sangamevent\.workers\.dev$/i;
const MOBILE_APP_ORIGIN_RE = /^(capacitor|ionic|app):\/\/localhost$/i;

/**
 * Checks whether an HTTP Origin is permitted for CORS requests.
 */
export function isOriginAllowed(origin) {
  if (!origin) return true;
  const cleanOrigin = origin.replace(/\/$/, "");
  if (ENV.ALLOWED_ORIGINS.includes(cleanOrigin)) {
    return true;
  }
  if (SANGAM_WORKERS_ORIGIN_RE.test(cleanOrigin) || MOBILE_APP_ORIGIN_RE.test(cleanOrigin)) {
    return true;
  }
  return !ENV.IS_PRODUCTION;
}

/**
 * Strict CORS origin verifier: permits configured origins in ENV.ALLOWED_ORIGINS,
 * Sangam Cloudflare Workers domains, and local dev origins when not in production.
 */
export function corsOriginChecker(origin, callback) {
  return callback(null, isOriginAllowed(origin));
}

/**
 * Sliding-window in-memory rate limiter.
 */
export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 20,
  keyPrefix = "rl",
  message = "Too many requests. Please wait a few minutes and try again.",
} = {}) {
  const buckets = new Map();

  // Periodic cleanup every 5 minutes to prevent unbounded memory growth
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets.entries()) {
      if (now > entry.resetAt) buckets.delete(key);
    }
  }, 5 * 60 * 1000);
  if (cleanup.unref) cleanup.unref();

  return (req, res, next) => {
    if (ENV.IS_TEST && process.env.ENABLE_RATE_LIMIT_IN_TEST !== "true") {
      return next();
    }
    const ip =
      req.ip ||
      req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
      "unknown";
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    let entry = buckets.get(key);

    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }

    entry.count += 1;
    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(Math.max(0, max - entry.count)));

    if (entry.count > max) {
      const retryAfterSec = Math.ceil((entry.resetAt - now) / 1000);
      res.setHeader("Retry-After", String(Math.max(1, retryAfterSec)));
      return res.status(429).json({
        detail: message,
        retryAfterSeconds: Math.max(1, retryAfterSec),
      });
    }

    next();
  };
}

export const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  keyPrefix: "auth",
  message: "Too many authentication attempts. Please wait before trying again.",
});

export const apiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 200,
  keyPrefix: "api",
  message: "Rate limit exceeded. Please slow down.",
});
