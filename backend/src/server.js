import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ENV, validateEnvironment } from "./config/env.js";
import {
  securityHeaders,
  corsOriginChecker,
  apiRateLimiter,
} from "./middleware/security.js";
import { createApiRouter } from "./routes/apiRouter.js";
import { isSupabaseConfigured } from "./supabase.js";
import { isPgConfigured } from "./pg.js";
import { logger } from "./utils/logger.js";
import { redactSecretsFromText } from "./utils/cryptoVault.js";

export function createApp() {
  const app = express();

  // Trust reverse proxy load balancer
  app.set("trust proxy", 1);

  // Baseline Security & CORS (handle preflight OPTIONS before rate limiting)
  const corsOptions = {
    origin: corsOriginChecker,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Requested-With",
      "x-sangam-signature",
      "x-razorpay-signature",
      "x-webhook-signature",
    ],
  };
  app.use(securityHeaders);
  app.use(cors(corsOptions));
  app.options("*", cors(corsOptions));
  app.use(cookieParser());
  app.use(
    express.json({
      limit: "15mb",
      verify: (req, _res, buf) => {
        req.rawBody = buf.toString("utf8");
      },
    })
  );
  app.use(express.urlencoded({ limit: "15mb", extended: true }));
  app.use(apiRateLimiter);

  // Versioned API (/api/v1) and backwards-compatible alias (/api)
  const apiRouter = createApiRouter();
  app.use("/api/v1", apiRouter);
  app.use("/api", apiRouter);

  // Centralized Error Handler
  app.use((err, req, res, _next) => {
    const statusCode = err?.statusCode || err?.status || 500;
    const rawMsg = err?.message || "An unexpected error occurred.";
    const safeMsg = redactSecretsFromText(rawMsg);
    const message =
      statusCode >= 500 && ENV.IS_PRODUCTION
        ? "An unexpected server error occurred."
        : safeMsg;

    if (statusCode >= 500) {
      logger.error("Unhandled request error", {
        method: req.method,
        path: req.originalUrl,
        statusCode,
        error: safeMsg,
      });
    }

    res.status(statusCode).json({ detail: message });
  });

  return app;
}

const app = createApp();

// Start listener when executed directly (not imported in unit tests)
const currentFile = fileURLToPath(import.meta.url);
const executedFile = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (currentFile === executedFile && !ENV.IS_TEST) {
  const envWarnings = validateEnvironment();
  for (const w of envWarnings) {
    logger.warn("Environment configuration warning", { detail: w });
  }

  app.listen(ENV.PORT, () => {
    console.log(`[EasyEvent] Node.js backend server listening on http://127.0.0.1:${ENV.PORT}`);
    console.log(
      `[EasyEvent] Database Mode: ${
        isSupabaseConfigured
          ? "Connected (Supabase)"
          : isPgConfigured
            ? "Connected (Render PostgreSQL)"
            : "Local Fallback Store"
      }`
    );
  });
}

export default app;
