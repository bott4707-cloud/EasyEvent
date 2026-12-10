import { ENV } from "../config/env.js";
import { logger } from "../utils/logger.js";

const GEMINI_TIMEOUT_MS = 15000;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_REQUESTS = 25;

const userRateBuckets = new Map();
let totalUsageCount = 0;
let lastErrorMessage = null;
let testAdapter = null;

/**
 * Test-only hook (strictly blocked outside NODE_ENV=test).
 */
export function setGeminiTestAdapter(adapter) {
  if (!ENV.IS_TEST) {
    throw new Error("Gemini test adapter is strictly forbidden outside test environment.");
  }
  testAdapter = adapter;
}

export function resetGeminiRateLimitsForTest() {
  if (!ENV.IS_TEST) return;
  userRateBuckets.clear();
  totalUsageCount = 0;
  lastErrorMessage = null;
}

export function getGeminiStatus() {
  return {
    configured: Boolean(ENV.GEMINI_API_KEY) || (ENV.IS_TEST && Boolean(testAdapter)),
    model: ENV.GEMINI_MODEL || "gemini-2.5-flash",
    provider: "google-ai-studio",
    totalRequestsInSession: totalUsageCount,
    lastError: lastErrorMessage,
  };
}

/**
 * Redacts sensitive personal data, payment credentials, tokens, and secrets before sending to Gemini.
 */
export function sanitizeTextForGemini(input) {
  if (input === null || input === undefined) return "";
  let text = String(input);
  // Emails
  text = text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]");
  // UPI handles
  text = text.replace(/\b[a-zA-Z0-9._-]+@[a-zA-Z]{2,20}\b/g, "[REDACTED_UPI]");
  // Indian mobile numbers / long digit sequences (bank accounts, Aadhaar, tokens)
  text = text.replace(/\b(?:\+?91[\s-]?)?[6-9]\d{9}\b/g, "[REDACTED_PHONE]");
  text = text.replace(/\b\d{9,18}\b/g, "[REDACTED_NUMBER]");
  // Bearer / API keys / secrets
  text = text.replace(/\b(Bearer\s+[A-Za-z0-9._-]+|AIza[0-9A-Za-z\-_]{20,}|AQ\.[0-9A-Za-z\-_]{20,}|sb_(?:secret|publishable)_[A-Za-z0-9\-_]+)\b/gi, "[REDACTED_SECRET]");
  return text.trim();
}

export function sanitizeObjectForGemini(obj) {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === "string") return sanitizeTextForGemini(obj);
  if (typeof obj === "number" || typeof obj === "boolean") return obj;
  if (Array.isArray(obj)) return obj.map(sanitizeObjectForGemini);
  if (typeof obj === "object") {
    const blockedKeys = new Set([
      "password",
      "password_hash",
      "password_salt",
      "session",
      "cookie",
      "token",
      "access_token",
      "refresh_token",
      "authorization",
      "api_key",
      "secret",
      "upi_vpa",
      "bank_account",
      "ifsc",
      "phone",
      "email",
    ]);
    const clean = {};
    for (const [k, v] of Object.entries(obj)) {
      if (blockedKeys.has(k.toLowerCase())) continue;
      clean[k] = sanitizeObjectForGemini(v);
    }
    return clean;
  }
  return undefined;
}

function checkRateLimit(userId) {
  const key = String(userId || "anonymous");
  const now = Date.now();
  const bucket = (userRateBuckets.get(key) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (bucket.length >= RATE_MAX_REQUESTS) {
    const err = new Error("AI assistant rate limit reached. Please wait a few minutes and try again.");
    err.statusCode = 429;
    throw err;
  }
  bucket.push(now);
  userRateBuckets.set(key, bucket);
}

function extractJsonFromGeminiText(rawText) {
  if (!rawText || typeof rawText !== "string") {
    throw new Error("Gemini returned an empty response.");
  }
  const stripped = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(stripped);
  } catch {
    const start = stripped.indexOf("{");
    const end = stripped.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(stripped.slice(start, end + 1));
    }
    throw new Error("Gemini response was not valid structured JSON.");
  }
}

async function callGeminiJson({ userId, systemInstruction, promptPayload }) {
  checkRateLimit(userId);

  const model = ENV.GEMINI_MODEL || "gemini-2.5-flash";
  if (!model || !/^[a-zA-Z0-9._-]+$/.test(model)) {
    const err = new Error("Invalid GEMINI_MODEL configuration.");
    err.statusCode = 500;
    throw err;
  }

  const sanitizedPayload = sanitizeObjectForGemini(promptPayload);

  if (!ENV.IS_TEST && !ENV.GEMINI_API_KEY) {
    const err = new Error("Gemini AI is not configured. Set GEMINI_API_KEY in backend environment.");
    err.statusCode = 503;
    throw err;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  try {
    if (ENV.IS_TEST && testAdapter) {
      totalUsageCount += 1;
      const raw = await testAdapter({ model, systemInstruction, promptPayload: sanitizedPayload });
      return typeof raw === "string" ? extractJsonFromGeminiText(raw) : raw;
    }

    if (!ENV.GEMINI_API_KEY) {
      const err = new Error("Gemini AI is not configured. Set GEMINI_API_KEY in backend environment.");
      err.statusCode = 503;
      throw err;
    }
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": ENV.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemInstruction }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: JSON.stringify(sanitizedPayload) }],
          },
        ],
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 1200,
          responseMimeType: "application/json",
        },
      }),
      signal: controller.signal,
    });

    if (response.status === 429) {
      const err = new Error("Gemini API rate limit exceeded. Please try again shortly.");
      err.statusCode = 429;
      lastErrorMessage = err.message;
      throw err;
    }

    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const msg = body?.error?.message || `Gemini API request failed (${response.status})`;
      const err = new Error(msg);
      err.statusCode = response.status >= 500 ? 502 : 400;
      lastErrorMessage = msg;
      throw err;
    }

    const candidateText = body?.candidates?.[0]?.content?.parts?.[0]?.text;
    const parsed = extractJsonFromGeminiText(candidateText);
    totalUsageCount += 1;
    lastErrorMessage = null;
    logger.info("Gemini AI request completed", { model, userId });
    return parsed;
  } catch (err) {
    if (err.name === "AbortError") {
      const timeoutErr = new Error("Gemini AI request timed out. Please try again.");
      timeoutErr.statusCode = 504;
      lastErrorMessage = timeoutErr.message;
      throw timeoutErr;
    }
    lastErrorMessage = err.message;
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function generateEventDescriptionAssistant(userId, input) {
  const result = await callGeminiJson({
    userId,
    systemInstruction:
      "You are EasyEvent's Event Staffing Copywriter. Generate a concise, professional JSON response with keys: description (string), summary (string), checklist (array of 4-6 short strings), requirements (array of 3-5 short strings), promotionalText (string). Never invent payment confirmations or financial guarantees.",
    promptPayload: {
      title: input.title,
      category: input.category,
      venue: input.venue,
      date: input.date,
      objectives: input.objectives,
      requiredInfo: input.requiredInfo,
    },
  });

  if (!result || typeof result.description !== "string" || !result.description.trim()) {
    const err = new Error("AI response was incomplete. Please try again.");
    err.statusCode = 502;
    throw err;
  }

  return {
    description: result.description.trim(),
    summary: typeof result.summary === "string" ? result.summary.trim() : "",
    checklist: Array.isArray(result.checklist) ? result.checklist.map(String).slice(0, 8) : [],
    requirements: Array.isArray(result.requirements) ? result.requirements.map(String).slice(0, 8) : [],
    promotionalText: typeof result.promotionalText === "string" ? result.promotionalText.trim() : "",
  };
}

export async function generateEventPlanningAssistant(userId, input) {
  const result = await callGeminiJson({
    userId,
    systemInstruction:
      "You are EasyEvent's Operations Planning Assistant. Return JSON with keys: preparationChecklist (array of strings), crewRoleDescriptions (array of { role, responsibilities }), setupRequirements (array of strings), reportingInstructions (string), operationalRecommendations (array of strings). Keep suggestions practical for Indian event crew operations.",
    promptPayload: {
      title: input.title,
      category: input.category,
      venue: input.venue,
      date: input.date,
      duties: input.duties,
      requiredCrew: input.requiredCrew,
      notes: input.notes,
    },
  });

  if (!result || !Array.isArray(result.preparationChecklist)) {
    const err = new Error("AI planning response was invalid.");
    err.statusCode = 502;
    throw err;
  }

  return {
    preparationChecklist: result.preparationChecklist.map(String).slice(0, 10),
    crewRoleDescriptions: Array.isArray(result.crewRoleDescriptions)
      ? result.crewRoleDescriptions.slice(0, 8).map((r) => ({
          role: String(r?.role || "Event Crew"),
          responsibilities: String(r?.responsibilities || ""),
        }))
      : [],
    setupRequirements: Array.isArray(result.setupRequirements)
      ? result.setupRequirements.map(String).slice(0, 8)
      : [],
    reportingInstructions:
      typeof result.reportingInstructions === "string" ? result.reportingInstructions.trim() : "",
    operationalRecommendations: Array.isArray(result.operationalRecommendations)
      ? result.operationalRecommendations.map(String).slice(0, 8)
      : [],
  };
}

export async function generateAdminReportSummary(userId, { aggregatedReport, question }) {
  const result = await callGeminiJson({
    userId,
    systemInstruction:
      "You are EasyEvent's Financial & Operations Analyst. Analyze ONLY the provided aggregated metrics. Distinguish clearly between gross platform commission revenue (5%) and crew wage liabilities. Return JSON with keys: executiveSummary (string), highlights (array of strings), riskAlerts (array of strings), recommendations (array of strings).",
    promptPayload: {
      question: question || "Summarize collections, liabilities, payouts, and operational risks.",
      metrics: aggregatedReport,
    },
  });

  if (!result || typeof result.executiveSummary !== "string") {
    const err = new Error("AI report summary was invalid.");
    err.statusCode = 502;
    throw err;
  }

  return {
    executiveSummary: result.executiveSummary.trim(),
    highlights: Array.isArray(result.highlights) ? result.highlights.map(String).slice(0, 8) : [],
    riskAlerts: Array.isArray(result.riskAlerts) ? result.riskAlerts.map(String).slice(0, 6) : [],
    recommendations: Array.isArray(result.recommendations)
      ? result.recommendations.map(String).slice(0, 6)
      : [],
  };
}

export async function generateNotificationDraft(userId, input) {
  const result = await callGeminiJson({
    userId,
    systemInstruction:
      "You are EasyEvent's Communications Assistant. Draft a clear, polite notification for event crew or organizers. NEVER claim a bank transfer, UPI payout, or payment collection has succeeded. Return JSON with keys: title (string), message (string), toneNote (string).",
    promptPayload: {
      audience: input.audience,
      topic: input.topic,
      eventTitle: input.eventTitle,
      eventDate: input.eventDate,
      venue: input.venue,
      reportingTime: input.reportingTime,
      extraContext: input.extraContext,
    },
  });

  if (!result || typeof result.title !== "string" || typeof result.message !== "string") {
    const err = new Error("AI notification draft was invalid.");
    err.statusCode = 502;
    throw err;
  }

  // Guardrail: never allow AI to fabricate payment confirmation language
  const combined = `${result.title} ${result.message}`.toLowerCase();
  if (
    combined.includes("payout credited") ||
    combined.includes("transfer successful") ||
    combined.includes("payment confirmed")
  ) {
    result.message = `${result.message.trim()} (Note: Official payment statuses are confirmed only via verified payment provider records.)`;
  }

  return {
    title: result.title.trim(),
    message: result.message.trim(),
    toneNote: typeof result.toneNote === "string" ? result.toneNote.trim() : "",
  };
}
