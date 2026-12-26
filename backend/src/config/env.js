import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config();

const NODE_ENV = process.env.NODE_ENV || "development";
const IS_PRODUCTION = NODE_ENV === "production";

export const ENV = {
  PORT: Number(process.env.PORT) || 8000,
  NODE_ENV,
  IS_PRODUCTION,
  IS_TEST: NODE_ENV === "test",
  SESSION_COOKIE: "easyevent_session",
  SESSION_TTL_SECONDS: 7 * 24 * 60 * 60, // 7 days
  SESSION_SECRET:
    process.env.SESSION_SECRET || "easyevent-dev-session-secret-change-in-production",
  SESSION_COOKIE_SECURE:
    process.env.SESSION_COOKIE_SECURE === "true" || IS_PRODUCTION,
  COOKIE_SAMESITE: IS_PRODUCTION ? "none" : "lax",
  FRONTEND_URL: (process.env.FRONTEND_URL || "").replace(/\/$/, ""),
  ALLOWED_ORIGINS: Array.from(
    new Set([
      "http://localhost:5173",
      "http://127.0.0.1:5173",
      "http://localhost:4173",
      "http://127.0.0.1:4173",
      "https://sanagamevent.sangamevent.workers.dev",
      "https://sangamevent.sangamevent.workers.dev",
      ...(process.env.FRONTEND_URL
        ? [process.env.FRONTEND_URL.replace(/\/$/, "")]
        : []),
      ...(process.env.CORS_ALLOWED_ORIGINS
        ? process.env.CORS_ALLOWED_ORIGINS.split(",")
            .map((s) => s.trim().replace(/\/$/, ""))
            .filter(Boolean)
        : []),
    ])
  ),
  SUPABASE_URL: process.env.SUPABASE_URL || "",
  SUPABASE_KEY:
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_KEY ||
    "",
  PAYMENT_WEBHOOK_SECRET:
    process.env.PAYMENT_WEBHOOK_SECRET || "easyevent-webhook-dev-secret",
  ADMIN_EMAIL: (process.env.ADMIN_EMAIL || "admin@easyevent.in").trim().toLowerCase(),
  ADMIN_SEED_PASSWORD:
    process.env.ADMIN_PASSWORD ||
    process.env.ADMIN_SEED_PASSWORD ||
    "AdminPassword2026!",
  ENABLE_DEMO_ACCOUNTS:
    process.env.ENABLE_DEMO_ACCOUNTS === "true" || !IS_PRODUCTION,

  // Google OAuth (separate from Gemini AI)
  GOOGLE_CLIENT_ID: (process.env.GOOGLE_CLIENT_ID || "").trim(),
  GOOGLE_CLIENT_SECRET: (process.env.GOOGLE_CLIENT_SECRET || "").trim(),
  GOOGLE_REDIRECT_URI: (process.env.GOOGLE_REDIRECT_URI || "").trim(),

  // Facebook OAuth
  FACEBOOK_APP_ID: (process.env.FACEBOOK_APP_ID || "").trim(),
  FACEBOOK_APP_SECRET: (process.env.FACEBOOK_APP_SECRET || "").trim(),
  FACEBOOK_REDIRECT_URI: (process.env.FACEBOOK_REDIRECT_URI || "").trim(),

  // Google Gemini AI (Google AI Studio)
  GEMINI_API_KEY: (process.env.GEMINI_API_KEY || "").trim(),
  GEMINI_MODEL: (process.env.GEMINI_MODEL || "gemini-2.5-flash").trim(),

  // n8n Automation
  N8N_WEBHOOK_URL: (process.env.N8N_WEBHOOK_URL || "").trim(),
  N8N_WEBHOOK_SECRET: (process.env.N8N_WEBHOOK_SECRET || "").trim(),
  N8N_ENABLED: process.env.N8N_ENABLED === "true",

  // Field-level AES-256-GCM encryption key for payout destinations & sensitive fields
  DATA_ENCRYPTION_KEY: (process.env.DATA_ENCRYPTION_KEY || "").trim(),

  // Maintenance / Updating popup toggle (dynamic via backend env)
  MAINTENANCE_MODE: process.env.MAINTENANCE_MODE === "true",
  MAINTENANCE_MESSAGE: (
    process.env.MAINTENANCE_MESSAGE ||
    "We're currently updating EasyEvent with new improvements. Please check back in a few moments."
  ).trim(),
};

export function validateEnvironment() {
  const warnings = [];
  if (ENV.IS_PRODUCTION) {
    if (
      !process.env.SESSION_SECRET ||
      process.env.SESSION_SECRET.includes("dev") ||
      process.env.SESSION_SECRET.length < 24
    ) {
      warnings.push("SESSION_SECRET should be a strong 24+ char secret in production.");
    }
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      warnings.push("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are recommended in production.");
    }
    if (!process.env.PAYMENT_WEBHOOK_SECRET) {
      warnings.push("PAYMENT_WEBHOOK_SECRET should be set in production.");
    }
    if (!process.env.DATA_ENCRYPTION_KEY) {
      warnings.push("DATA_ENCRYPTION_KEY should be set in production for dedicated AES-256-GCM field encryption.");
    }
  }
  return warnings;
}
