const SENSITIVE_KEYS = new Set([
  "password",
  "password_hash",
  "password_salt",
  "token",
  "token_hash",
  "authorization",
  "cookie",
  "supabase_service_role_key",
]);

function redact(value) {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(redact);
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      out[k] = "[REDACTED]";
    } else if (v && typeof v === "object") {
      out[k] = redact(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export const logger = {
  info(message, meta = {}) {
    if (process.env.NODE_ENV === "test" && process.env.TEST_VERBOSE !== "true") return;
    console.log(
      JSON.stringify({
        level: "info",
        timestamp: new Date().toISOString(),
        message,
        ...redact(meta),
      })
    );
  },
  warn(message, meta = {}) {
    console.warn(
      JSON.stringify({
        level: "warn",
        timestamp: new Date().toISOString(),
        message,
        ...redact(meta),
      })
    );
  },
  error(message, meta = {}) {
    console.error(
      JSON.stringify({
        level: "error",
        timestamp: new Date().toISOString(),
        message,
        ...redact(meta),
      })
    );
  },
};
