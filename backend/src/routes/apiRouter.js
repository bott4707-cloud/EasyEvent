import express from "express";
import crypto from "node:crypto";
import {
  hashPassword,
  verifyPassword,
  getPublicEvents,
  findUserByEmail,
  findUserByPhone,
  createUser,
  createSession,
  deleteSession,
  getUserBySession,
  getDashboardState,
  createEvent,
  updateOrganizerEvent,
  createStaffingRequest,
  cancelStaffingRequest,
  updateShiftStatus,
  workerCheckInOut,
  updateWorkerAvailability,
  applyForEvent,
  cancelWorkerShift,
  verifyAttendance,
  rateCompletedShift,
  updateAdminEvent,
  deleteAdminEvent,
  updateAdminRequest,
  deleteAdminRequest,
  updateAdminUser,
  deleteAdminUser,
  requestPasswordReset,
  confirmPasswordReset,
  confirmPasswordResetByPhone,
  confirmPasswordResetWithSupabaseToken,
  confirmEmailVerification,
  updateUserProfile,
  getAuditLogs,
  getDatabaseStatus,
  authenticateViaSupabaseAuth,
  ensureConfiguredAdminProvisioned,
  findUserById,
  getUserAuthIdentities,
  linkAuthIdentityToUser,
  unlinkAuthIdentityFromUser,
  resolveOrCreateSocialUser,
  autoVerifyEligibleUsers,
  memoryStore,
} from "../db.js";
import {
  supabase,
  isSupabaseConfigured,
  STORAGE_BUCKET,
  ensureStorageBucket,
} from "../supabase.js";
import { isPgConfigured } from "../pg.js";
import { ENV } from "../config/env.js";
import {
  dispatchDatabaseWork,
  getN8nIntegrationStatus,
  sendN8nTestEvent,
  processPendingN8nOutbox,
} from "../n8n.js";
import {
  getOAuthProviderAvailability,
  generatePkcePair,
  setOAuthStateCookie,
  readAndClearOAuthStateCookie,
  resolveRedirectUri,
  buildGoogleAuthorizationUrl,
  buildFacebookAuthorizationUrl,
  verifyGoogleCallback,
  verifyFacebookCallback,
} from "../services/oauthService.js";
import {
  getGeminiStatus,
  generateEventDescriptionAssistant,
  generateEventPlanningAssistant,
  generateAdminReportSummary,
  generateNotificationDraft,
} from "../services/geminiService.js";
import {
  confirmEventAssignmentsAndCreateOrder,
  initiateOrganizerPayment,
  verifyOrganizerPayment,
  processPaymentWebhook,
  verifyWebhookSignature,
  getEventFinancialSummary,
  getEventWisePaymentOverview,
  getEventCrewPayoutDetails,
  getEventCollections,
  getOrganizerOwnPayments,
  confirmCrewPayout,
  upsertWorkerPayoutDestination,
  getWorkerPayoutDestinations,
  triggerAutomatedPayoutForShift,
  processPayoutWebhook,
  retryFailedPayout,
  getWorkerEarningsSummary,
  getUserNotifications,
  markNotificationRead,
  getWorkerPayoutHistory,
} from "../payments.js";
import {
  subscribeUserNotifications,
  dispatchAccountWelcomeNotification,
  dispatchAccountUpdateNotification,
  dispatchEventLifecycleNotifications,
  dispatchStaffingRequestNotifications,
  dispatchShiftLifecycleNotifications,
  getNotificationsForUser,
  markAllUserNotificationsRead,
  subscribeProgressUpdates,
  emitProgressUpdate,
} from "../notifications.js";
import {
  authenticateUser,
  requireRole,
  hashToken,
  extractSessionToken,
  setSessionCookie,
  setNotificationPreferenceCookie,
  clearSessionCookie,
} from "../middleware/auth.js";
import { authRateLimiter } from "../middleware/security.js";
import { validateBody } from "../middleware/validate.js";
import {
  signupSchema,
  loginSchema,
  passwordResetRequestSchema,
  passwordResetConfirmSchema,
  passwordResetByPhoneSchema,
  passwordResetSupabaseTokenSchema,
  emailVerificationConfirmSchema,
  profileUpdateSchema,
  createEventSchema,
  updateEventSchema,
  createRequestSchema,
  shiftStatusSchema,
  workerAvailabilitySchema,
  applyShiftSchema,
  cancelShiftSchema,
  workerCheckInOutSchema,
  attendanceSchema,
  ratingFeedbackSchema,
  adminRequestUpdateSchema,
  adminUserUpdateSchema,
  confirmAssignmentsSchema,
  workerDestinationSchema,
  initiatePaymentSchema,
  verifyPaymentSchema,
  webhookPaymentSchema,
  webhookPayoutSchema,
  confirmPayoutSchema,
  aiEventDescriptionSchema,
  aiEventPlanningSchema,
  aiAdminReportSchema,
  aiNotificationDraftSchema,
} from "../validators/schemas.js";
import { logger } from "../utils/logger.js";
import { getCompressedStoreStats } from "../utils/compressedStore.js";

export function createApiRouter() {
  const router = express.Router();

  // ==========================================
  // Public Health & Events Endpoints
  // ==========================================
  router.get("/health", (_req, res) => {
    const dbStatus = getDatabaseStatus();
    res.json({
      status: "ok",
      version: "v1",
      environment: ENV.NODE_ENV,
      database: dbStatus.mode,
      databaseStatus: dbStatus,
      compressedStore: getCompressedStoreStats(),
      maintenanceMode: ENV.MAINTENANCE_MODE,
      maintenanceMessage: ENV.MAINTENANCE_MESSAGE,
      timestamp: new Date().toISOString(),
    });
  });

  router.get("/events/public", async (req, res, next) => {
    try {
      const { search = "", duty = "all" } = req.query;
      const events = await getPublicEvents({
        search: String(search),
        duty: String(duty),
      });
      res.json(events);
    } catch (err) {
      next(err);
    }
  });

  // ==========================================
  // Authentication & Account Endpoints
  // ==========================================
  router.post("/auth/signup", authRateLimiter, validateBody(signupSchema), async (req, res, next) => {
    try {
      const { name, email, password, role, phone, ageConfirmed, policyAccepted } = req.validatedBody;
      const [existing, existingPhone] = await Promise.all([
        findUserByEmail(email),
        phone ? findUserByPhone(phone) : Promise.resolve(null),
      ]);
      if (existing) {
        return res.status(409).json({
          detail: "An account with this email already exists. Please Log In instead.",
          reason: "email_exists",
        });
      }
      if (existingPhone) {
        return res.status(409).json({
          detail:
            "An account with this UPI mobile number already exists. Please Log In or reset your password.",
          reason: "phone_exists",
        });
      }

      const { salt, hash } = hashPassword(password);
      const user = await createUser(
        {
          name,
          email,
          phone,
          role,
          password_salt: salt,
          password_hash: hash,
          rawPassword: password,
          ageConfirmed: ageConfirmed ?? true,
          policyAccepted: policyAccepted ?? true,
        },
        { skipDuplicateCheck: true }
      );

      const token = crypto.randomBytes(32).toString("base64url");
      const tokenHash = hashToken(token);
      const expiresAt = Math.floor(Date.now() / 1000) + ENV.SESSION_TTL_SECONDS;

      await createSession(tokenHash, user.id, expiresAt);
      setSessionCookie(res, token);

      await dispatchAccountWelcomeNotification(user);

      const state = await getDashboardState(user, { fastLocal: true });

      dispatchDatabaseWork({
        action: user.role === "organizer" ? "organizer.created" : "user.created",
        workType: user.role === "organizer" ? "ORGANIZER_ONBOARDING" : "USER_REGISTRATION",
        table: "users",
        operation: "INSERT",
        user,
        actor: user,
        payload: {
          userId: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          authProvider: "email",
        },
      });

      res.status(201).json({ ...state, sessionToken: token });
    } catch (err) {
      next(err);
    }
  });

  // ==========================================
  // Google & Facebook OAuth + Connected Accounts
  // ==========================================
  router.get("/auth/oauth/providers", (_req, res) => {
    res.json(getOAuthProviderAvailability());
  });

  const startOAuthFlow = async (req, res, provider) => {
    const availability = getOAuthProviderAvailability();
    if (provider === "google" && !availability.googleEnabled) {
      return res.status(503).json({
        detail: "Google OAuth is not configured on the backend yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.",
      });
    }
    if (provider === "facebook" && !availability.facebookEnabled) {
      return res.status(503).json({
        detail: "Facebook OAuth is not configured on the backend yet. Set FACEBOOK_APP_ID and FACEBOOK_APP_SECRET.",
      });
    }

    const mode = req.query.mode === "link" ? "link" : "login";
    let linkUserId = null;
    if (mode === "link") {
      const token = extractSessionToken(req);
      const authed = token ? await getUserBySession(hashToken(token)) : null;
      if (!authed) {
        return res.status(401).json({ detail: "Sign in first to link a social account." });
      }
      linkUserId = authed.id;
    }

    const requestedRole = req.query.role === "organizer" ? "organizer" : "worker";
    const state = crypto.randomBytes(24).toString("base64url");
    const nonce = crypto.randomBytes(16).toString("base64url");
    const { codeVerifier, codeChallenge } = generatePkcePair();
    const redirectUri = resolveRedirectUri(req, provider);

    setOAuthStateCookie(res, {
      provider,
      state,
      mode,
      linkUserId,
      role: requestedRole,
      codeVerifier,
      nonce,
      redirectUri,
    });

    const authUrl =
      provider === "google"
        ? buildGoogleAuthorizationUrl({ state, codeChallenge, nonce, redirectUri })
        : buildFacebookAuthorizationUrl({ state, redirectUri });

    if (req.query.format === "json") {
      return res.json({ authUrl, state });
    }
    return res.redirect(302, authUrl);
  };

  const handleOAuthCallback = async (req, res, provider) => {
    const frontendBase = (ENV.FRONTEND_URL || "http://localhost:5173").replace(/\/$/, "");
    const wantsJson =
      req.query.format === "json" ||
      (ENV.IS_TEST && String(req.headers.accept || "").includes("application/json"));

    const failOAuth = (statusCode, message, reason = "oauth_failed") => {
      if (wantsJson) {
        return res.status(statusCode).json({ detail: message, reason });
      }
      const errUrl = `${frontendBase}/auth?oauth_error=${encodeURIComponent(message)}&oauth_reason=${encodeURIComponent(reason)}`;
      return res.redirect(302, errUrl);
    };

    try {
      if (req.query.error) {
        return failOAuth(400, String(req.query.error_description || req.query.error), "provider_denied");
      }

      const stateParam = String(req.query.state || "");
      const codeParam = String(req.query.code || "");
      const savedState = readAndClearOAuthStateCookie(req, res);

      if (!savedState || savedState.provider !== provider || !stateParam || savedState.state !== stateParam) {
        return failOAuth(400, "Invalid or expired OAuth state. Please try again.", "invalid_oauth_state");
      }
      if (!codeParam) {
        return failOAuth(400, "Missing authorization code from provider.", "missing_oauth_code");
      }

      const profile =
        provider === "google"
          ? await verifyGoogleCallback({
              code: codeParam,
              codeVerifier: savedState.codeVerifier,
              expectedNonce: savedState.nonce,
              redirectUri: savedState.redirectUri,
            })
          : await verifyFacebookCallback({
              code: codeParam,
              redirectUri: savedState.redirectUri,
            });

      if (savedState.mode === "link" && savedState.linkUserId) {
        const existingUser = await findUserById(savedState.linkUserId);
        if (!existingUser) {
          return failOAuth(404, "Authenticated user not found for linking.", "user_not_found");
        }
        await linkAuthIdentityToUser({
          userId: existingUser.id,
          provider,
          providerUserId: profile.providerUserId,
          providerEmail: profile.email,
          providerEmailVerified: profile.emailVerified,
          profileName: profile.name,
          avatarUrl: profile.avatarUrl,
        });
        if (wantsJson) {
          return res.json({ linked: true, provider });
        }
        const target = existingUser.role === "admin" ? "/admin" : existingUser.role === "organizer" ? "/organizer" : "/worker";
        return res.redirect(302, `${frontendBase}${target}?linked=${encodeURIComponent(provider)}`);
      }

      const { user, isNewUser } = await resolveOrCreateSocialUser({
        provider,
        providerUserId: profile.providerUserId,
        email: profile.email,
        emailVerified: profile.emailVerified,
        name: profile.name,
        avatarUrl: profile.avatarUrl,
        requestedRole: savedState.role,
      });

      const token = crypto.randomBytes(32).toString("base64url");
      const tokenHash = hashToken(token);
      const expiresAt = Math.floor(Date.now() / 1000) + ENV.SESSION_TTL_SECONDS;
      await createSession(tokenHash, user.id, expiresAt);
      setSessionCookie(res, token);

      if (isNewUser) {
        await dispatchAccountWelcomeNotification(user);
        dispatchDatabaseWork({
          action: user.role === "organizer" ? "organizer.created" : "user.created",
          workType: user.role === "organizer" ? "ORGANIZER_ONBOARDING" : "USER_REGISTRATION",
          table: "users",
          operation: "INSERT",
          user,
          actor: user,
          payload: {
            userId: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            authProvider: provider,
          },
        });
      }

      if (wantsJson) {
        const state = await getDashboardState(user, { fastLocal: true });
        return res.status(isNewUser ? 201 : 200).json({ ...state, isNewUser, sessionToken: token });
      }

      const dashboardPath =
        user.role === "admin" ? "/admin" : user.role === "organizer" ? "/organizer" : "/worker";
      return res.redirect(
        302,
        `${frontendBase}${dashboardPath}?oauth=${encodeURIComponent(provider)}&newUser=${isNewUser ? "1" : "0"}`
      );
    } catch (err) {
      return failOAuth(err.statusCode || 400, err.message || "Social authentication failed.", err.reason || "oauth_error");
    }
  };

  router.get("/auth/oauth/google", authRateLimiter, (req, res) => startOAuthFlow(req, res, "google"));
  router.get("/auth/oauth/google/callback", authRateLimiter, (req, res) => handleOAuthCallback(req, res, "google"));
  router.get("/auth/oauth/facebook", authRateLimiter, (req, res) => startOAuthFlow(req, res, "facebook"));
  router.get("/auth/oauth/facebook/callback", authRateLimiter, (req, res) => handleOAuthCallback(req, res, "facebook"));

  router.get("/auth/identities", authenticateUser, async (req, res, next) => {
    try {
      const identities = await getUserAuthIdentities(req.user.id);
      res.json({
        identities: identities.map((i) => ({
          id: i.id,
          provider: i.provider,
          providerEmail: i.provider_email,
          providerEmailVerified: Boolean(i.provider_email_verified),
          profileName: i.profile_name,
          avatarUrl: i.avatar_url,
          connectedAt: i.created_at,
        })),
        providers: getOAuthProviderAvailability(),
      });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/auth/identities/:provider", authenticateUser, async (req, res, next) => {
    try {
      const provider = String(req.params.provider || "").toLowerCase();
      if (!["google", "facebook"].includes(provider)) {
        return res.status(400).json({ detail: "Provider must be google or facebook." });
      }
      const result = await unlinkAuthIdentityFromUser(req.user.id, provider);
      res.json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  router.get("/auth/login", (_req, res) => {
    res.status(405).json({
      detail: "Use POST /api/v1/auth/login with your email and password from the SANGAM Sign In page.",
    });
  });

  router.post("/auth/login", authRateLimiter, validateBody(loginSchema), async (req, res, next) => {
    try {
      const { email, password } = req.validatedBody;
      if (email === ENV.ADMIN_EMAIL) {
        await ensureConfiguredAdminProvisioned();
      }
      let user = await findUserByEmail(email);

      if (!user) {
        user = await authenticateViaSupabaseAuth(email, password);
      }

      if (!user) {
        const dbStatus = getDatabaseStatus();
        return res.status(401).json({
          detail: "No SANGAM account found for this email. Please Sign Up first.",
          reason: "account_not_found",
          schemaMissing: dbStatus.missingTables.includes("users"),
        });
      }

      if (!verifyPassword(password, user.password_salt, user.password_hash)) {
        const supaVerifiedUser =
          user.supabase_auth_id || user.role === "admin"
            ? await authenticateViaSupabaseAuth(email, password)
            : null;
        if (!supaVerifiedUser) {
          return res.status(401).json({
            detail: "Incorrect password. Please try again or reset your password.",
            reason: "invalid_password",
          });
        }
        user = supaVerifiedUser;
      }

      const token = crypto.randomBytes(32).toString("base64url");
      const tokenHash = hashToken(token);
      const expiresAt = Math.floor(Date.now() / 1000) + ENV.SESSION_TTL_SECONDS;

      await createSession(tokenHash, user.id, expiresAt);
      setSessionCookie(res, token);

      const state = await getDashboardState(user);
      res.json({ ...state, sessionToken: token });
    } catch (err) {
      next(err);
    }
  });

  router.get("/auth/session", async (req, res, next) => {
    try {
      const token = extractSessionToken(req);
      if (!token) {
        return res.json({ authenticated: false });
      }
      const user = await getUserBySession(hashToken(token));
      if (!user) {
        clearSessionCookie(res);
        return res.json({ authenticated: false });
      }
      if (!req.cookies?.sangam_notif_prefs) {
        setNotificationPreferenceCookie(res, true);
      }
      const state = await getDashboardState(user);
      return res.json({ authenticated: true, ...state });
    } catch (err) {
      next(err);
    }
  });

  router.get("/auth/me", authenticateUser, async (req, res, next) => {
    try {
      const state = await getDashboardState(req.user);
      res.json(state);
    } catch (err) {
      next(err);
    }
  });

  router.post("/auth/logout", async (req, res) => {
    const token = extractSessionToken(req);
    if (token) {
      await deleteSession(hashToken(token));
    }
    clearSessionCookie(res);
    res.status(204).end();
  });

  router.post(
    "/auth/password-reset/request",
    authRateLimiter,
    validateBody(passwordResetRequestSchema),
    async (req, res, next) => {
      try {
        const rawOrigin =
          typeof req.headers.origin === "string" && req.headers.origin.startsWith("http")
            ? req.headers.origin.replace(/\/+$/, "")
            : "https://sanagamevent.sangamevent.workers.dev";
        const result = await requestPasswordReset(req.validatedBody.email, {
          redirectTo: `${rawOrigin}/auth/reset-callback`,
        });
        res.json({
          message: result.accountFound
            ? result.emailSent
              ? "Password recovery link sent to your email. You can also verify your registered 10-digit mobile below for an instant reset."
              : "Account verified. Verify your registered 10-digit UPI mobile below to set a new password immediately."
            : "No SANGAM account was found for that email address.",
          ...result,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/auth/password-reset/confirm",
    authRateLimiter,
    validateBody(passwordResetConfirmSchema),
    async (req, res, next) => {
      try {
        const result = await confirmPasswordReset(
          req.validatedBody.token,
          req.validatedBody.newPassword
        );
        const resetUser = result?.email ? await findUserByEmail(result.email) : null;
        if (resetUser) {
          void dispatchAccountUpdateNotification(resetUser, "PASSWORD_UPDATED");
        }
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/auth/password-reset/verify-phone",
    authRateLimiter,
    validateBody(passwordResetByPhoneSchema),
    async (req, res, next) => {
      try {
        const result = await confirmPasswordResetByPhone(
          req.validatedBody.email,
          req.validatedBody.phone,
          req.validatedBody.newPassword
        );
        const resetUser = result?.email ? await findUserByEmail(result.email) : null;
        if (resetUser) {
          void dispatchAccountUpdateNotification(resetUser, "PASSWORD_UPDATED");
        }
        res.json({
          message: "Password updated successfully. Please sign in with your new password.",
          ...result,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/auth/password-reset/supabase-callback",
    authRateLimiter,
    validateBody(passwordResetSupabaseTokenSchema),
    async (req, res, next) => {
      try {
        const result = await confirmPasswordResetWithSupabaseToken(
          req.validatedBody.accessToken,
          req.validatedBody.newPassword
        );
        res.json({
          message: "Password updated via recovery link. Please sign in with your new password.",
          ...result,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/auth/verify-email",
    validateBody(emailVerificationConfirmSchema),
    async (req, res, next) => {
      try {
        const user = await confirmEmailVerification(req.validatedBody.token);
        res.json({ verified: true, user });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    "/auth/profile",
    authenticateUser,
    validateBody(profileUpdateSchema),
    async (req, res, next) => {
      try {
        const updatedUser = await updateUserProfile(req.user.id, req.validatedBody);
        await dispatchAccountUpdateNotification(req.user, "PROFILE_UPDATED");
        res.json({ user: updatedUser });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get("/state", authenticateUser, async (req, res, next) => {
    try {
      const state = await getDashboardState(req.user);
      res.json(state);
    } catch (err) {
      next(err);
    }
  });

  // ==========================================
  // Notifications & Real-Time Device SSE Stream (All Authenticated Roles)
  // ==========================================
  router.get("/notifications", authenticateUser, (req, res) => {
    const list = getNotificationsForUser(req.user.id);
    res.json(list.length > 0 ? list : getUserNotifications(req.user.id));
  });

  router.get("/notifications/stream", authenticateUser, (req, res) => {
    setNotificationPreferenceCookie(res, true);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    if (typeof res.flushHeaders === "function") {
      res.flushHeaders();
    }

    res.write(`event: connected\ndata: ${JSON.stringify({ userId: req.user.id, autoEnabled: true })}\n\n`);

    const unsubscribe = subscribeUserNotifications(req.user.id, (notification) => {
      try {
        res.write(`event: notification\ndata: ${JSON.stringify(notification)}\n\n`);
      } catch {
        // Ignore closed stream write
      }
    });

    const unsubscribeProgress = subscribeProgressUpdates((progress) => {
      try {
        const isTarget =
          progress.scope === "all" ||
          req.user.role === "admin" ||
          (Array.isArray(progress.targetUserIds) && progress.targetUserIds.includes(req.user.id));
        if (isTarget) {
          res.write(`event: progress\ndata: ${JSON.stringify(progress)}\n\n`);
        }
      } catch {
        // Ignore closed stream write
      }
    });

    const heartbeat = setInterval(() => {
      try {
        res.write(`: heartbeat ${Date.now()}\n\n`);
      } catch {
        // Ignore
      }
    }, 25000);

    req.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
      unsubscribeProgress();
      res.end();
    });
  });

  router.post("/notifications/read-all", authenticateUser, (req, res) => {
    const updatedCount = markAllUserNotificationsRead(req.user.id);
    res.json({ ok: true, updatedCount });
  });

  router.post("/notifications/preferences", authenticateUser, (req, res) => {
    const enabled = req.body?.enabled !== false;
    setNotificationPreferenceCookie(res, enabled);
    res.json({ ok: true, enabled });
  });

  router.patch("/notifications/:id/read", authenticateUser, (req, res) => {
    const updated = markNotificationRead(req.user.id, req.params.id);
    if (!updated) {
      return res.status(404).json({ detail: "Notification not found." });
    }
    res.json(updated);
  });

  // ==========================================
  // Worker Actions
  // ==========================================
  router.patch(
    "/worker/shifts/:id",
    authenticateUser,
    requireRole("worker", "admin"),
    validateBody(shiftStatusSchema),
    async (req, res, next) => {
      try {
        await updateShiftStatus(req.params.id, req.validatedBody.status, req.user);
        res.status(204).end();
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/worker/checkin",
    authenticateUser,
    requireRole("worker"),
    validateBody(workerCheckInOutSchema),
    async (req, res, next) => {
      try {
        const shift = await workerCheckInOut(
          req.user.id,
          req.validatedBody.shiftId,
          "in",
          req.validatedBody.checkinCode
        );
        void dispatchShiftLifecycleNotifications({ type: "checkin", shift, worker: req.user });
        res.json(shift);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/worker/checkout",
    authenticateUser,
    requireRole("worker"),
    validateBody(workerCheckInOutSchema),
    async (req, res, next) => {
      try {
        const shift = await workerCheckInOut(
          req.user.id,
          req.validatedBody.shiftId,
          "out"
        );
        void dispatchShiftLifecycleNotifications({ type: "checkout", shift, worker: req.user });
        res.json(shift);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/worker/payout-destinations",
    authenticateUser,
    requireRole("worker"),
    (req, res) => {
      res.json(getWorkerPayoutDestinations(req.user.id));
    }
  );

  router.post(
    "/worker/payout-destinations",
    authenticateUser,
    requireRole("worker"),
    validateBody(workerDestinationSchema),
    async (req, res, next) => {
      try {
        const dest = await upsertWorkerPayoutDestination({
          workerId: req.user.id,
          ...req.validatedBody,
        });
        res.status(201).json(dest);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/worker/earnings",
    authenticateUser,
    requireRole("worker"),
    async (req, res, next) => {
      try {
        const earnings = await getWorkerEarningsSummary(req.user.id);
        res.json(earnings);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    "/worker/availability",
    authenticateUser,
    requireRole("worker"),
    validateBody(workerAvailabilitySchema),
    async (req, res, next) => {
      try {
        await updateWorkerAvailability(req.user.id, req.validatedBody);
        res.status(204).end();
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/worker/apply",
    authenticateUser,
    requireRole("worker"),
    validateBody(applyShiftSchema),
    async (req, res, next) => {
      try {
        const { eventId, duty } = req.validatedBody;
        const shift = await applyForEvent(req.user.id, eventId, duty);

        await dispatchShiftLifecycleNotifications({
          type: "booked",
          shift,
          worker: req.user,
        });

        dispatchDatabaseWork({
          action: "shift.booked",
          workType: "SHIFT_BOOKING",
          table: "shifts",
          operation: "INSERT",
          user: req.user,
          actor: req.user,
          payload: {
            shiftId: shift.id,
            eventId: shift.event_id,
            title: shift.title,
            duty: shift.duty,
            date: shift.date,
            status: shift.status,
          },
        });

        res.status(201).json(shift);
      } catch (err) {
        res.status(400).json({ detail: err.message || "Could not apply for shift." });
      }
    }
  );

  router.post(
    "/worker/cancel-shift",
    authenticateUser,
    requireRole("worker"),
    validateBody(cancelShiftSchema),
    async (req, res, next) => {
      try {
        const { shiftId } = req.validatedBody;
        const result = await cancelWorkerShift(req.user.id, shiftId);

        const cancelledShift = memoryStore.shifts.find((s) => s.id === shiftId);
        if (cancelledShift) {
          void dispatchShiftLifecycleNotifications({
            type: "cancelled",
            shift: cancelledShift,
            worker: req.user,
          });
        }

        dispatchDatabaseWork({
          action: "shift.cancelled",
          workType: "SHIFT_CANCELLATION",
          table: "shifts",
          operation: "UPDATE",
          user: req.user,
          actor: req.user,
          payload: {
            shiftId,
            eventId: result.eventId,
            status: "Cancelled",
          },
        });

        res.json(result);
      } catch (err) {
        if (err.statusCode) return next(err);
        res.status(400).json({ detail: err.message || "Shift could not be cancelled." });
      }
    }
  );

  router.get("/worker/payouts", authenticateUser, requireRole("worker"), (req, res) => {
    res.json(getWorkerPayoutHistory(req.user.id));
  });

  // ==========================================
  // Image Upload Endpoint
  // ==========================================
  router.post("/upload/image", authenticateUser, async (req, res, next) => {
    try {
      const { image } = req.body;
      if (!image || typeof image !== "string") {
        return res.status(422).json({ detail: "Image data is required." });
      }

      const matches = image.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      let mimeType = "image/webp";
      let buffer;

      if (matches && matches.length === 3) {
        mimeType = matches[1];
        buffer = Buffer.from(matches[2], "base64");
      } else {
        buffer = Buffer.from(image, "base64");
      }

      if (buffer.length > 12 * 1024 * 1024) {
        return res.status(422).json({ detail: "Image size exceeds 12MB limit." });
      }

      const ext = mimeType.includes("webp")
        ? "webp"
        : mimeType.includes("png")
          ? "png"
          : "jpg";
      const safeFolder = req.body?.folder === "avatars" ? "avatars" : "events";
      const contentHash = crypto.createHash("sha256").update(buffer).digest("hex").slice(0, 20);
      const objectPath = `${safeFolder}/${contentHash}.${ext}`;

      if (isSupabaseConfigured && supabase) {
        await ensureStorageBucket(STORAGE_BUCKET);
        const { error } = await supabase.storage
          .from(STORAGE_BUCKET)
          .upload(objectPath, buffer, {
            contentType: mimeType,
            upsert: true,
          });

        if (!error) {
          const { data: pubData } = supabase.storage
            .from(STORAGE_BUCKET)
            .getPublicUrl(objectPath);

          return res.json({
            url: pubData.publicUrl,
            storage: "supabase",
            path: objectPath,
            size: buffer.length,
            mimeType,
          });
        }
        logger.warn("Supabase storage upload fallback", { error: error.message });
      }

      res.json({
        url: image,
        storage: "inline-optimized",
        size: buffer.length,
        mimeType,
      });
    } catch (err) {
      next(err);
    }
  });

  // ==========================================
  // Organizer Actions
  // ==========================================
  router.post(
    "/organizer/events",
    authenticateUser,
    requireRole("organizer", "admin"),
    validateBody(createEventSchema),
    async (req, res, next) => {
      try {
        const created = await createEvent(req.validatedBody, req.user.id);

        void dispatchEventLifecycleNotifications({
          type: "created",
          event: created,
          actor: req.user,
        });

        dispatchDatabaseWork({
          action: "event.created",
          workType: "EVENT_CREATION",
          table: "events",
          operation: "INSERT",
          user: req.user,
          actor: req.user,
          payload: {
            eventId: created.id,
            title: created.title,
            venue: created.venue,
            date: created.date,
            time: created.time,
            required: created.required,
            duty: created.duty,
          },
        });

        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    "/organizer/events/:id",
    authenticateUser,
    requireRole("organizer", "admin"),
    validateBody(updateEventSchema),
    async (req, res, next) => {
      try {
        const updated = await updateOrganizerEvent(
          req.params.id,
          req.validatedBody,
          req.user
        );
        void dispatchEventLifecycleNotifications({
          type: "updated",
          event: updated,
          actor: req.user,
        });
        res.json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/organizer/requests",
    authenticateUser,
    requireRole("organizer", "admin"),
    validateBody(createRequestSchema),
    async (req, res, next) => {
      try {
        const request = await createStaffingRequest(
          req.validatedBody,
          req.user.id,
          req.user.role
        );

        void dispatchStaffingRequestNotifications({
          type: "created",
          request,
          organizer: req.user,
        });

        dispatchDatabaseWork({
          action: "request.created",
          workType: "STAFFING_REQUEST",
          table: "requests",
          operation: "INSERT",
          user: req.user,
          actor: req.user,
          payload: {
            requestId: request.id,
            eventId: request.event_id,
            quantity: request.quantity,
            duty: request.duty,
          },
        });

        res.status(201).json(request);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    "/organizer/requests/:id",
    authenticateUser,
    requireRole("organizer", "admin"),
    async (req, res, next) => {
      try {
        await cancelStaffingRequest(req.params.id, req.user.id, req.user.role);
        res.status(204).end();
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/organizer/attendance",
    authenticateUser,
    requireRole("organizer", "admin"),
    validateBody(attendanceSchema),
    async (req, res, next) => {
      try {
        const { shiftId, attended } = req.validatedBody;
        const result = await verifyAttendance(shiftId, attended, req.user);

        let payoutAttempt = null;
        if (attended) {
          payoutAttempt = await triggerAutomatedPayoutForShift(shiftId, {
            actorId: req.user.id,
          }).catch((err) => ({ triggered: false, reason: err?.message }));
        }

        if (result?.shift) {
          void dispatchShiftLifecycleNotifications({
            type: "attendance",
            shift: result.shift,
            extra: { attended },
          });
        }

        dispatchDatabaseWork({
          action: attended ? "attendance.verified_attended" : "attendance.verified_unattended",
          workType: "ATTENDANCE_VERIFICATION",
          table: "shifts",
          operation: "UPDATE",
          user: result.worker || null,
          actor: req.user,
          targetUser: result.worker || null,
          payload: {
            shiftId,
            title: result.shift?.title,
            attended,
            status: result.shift?.status,
            paymentDelayed: result.shift?.payment_delayed,
            payoutStatus: result.shift?.payout_status,
            workerWarnings: result.worker?.warnings || 0,
            warningReason: result.worker?.warningReason || null,
            suspendedUntil: result.worker?.suspendedUntil || null,
          },
        });

        res.json({ ...result, payoutAttempt });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/organizer/rate-shift",
    authenticateUser,
    requireRole("organizer", "admin"),
    validateBody(ratingFeedbackSchema),
    async (req, res, next) => {
      try {
        const { shiftId, rating, feedback } = req.validatedBody;
        const shift = await rateCompletedShift(shiftId, rating, feedback, req.user);
        void dispatchShiftLifecycleNotifications({
          type: "rated",
          shift,
          extra: { rating, feedback },
        });
        res.json(shift);
      } catch (err) {
        next(err);
      }
    }
  );

  // ==========================================
  // Organizer Payment Collection Endpoints
  // ==========================================
  router.get(
    "/organizer/payments",
    authenticateUser,
    requireRole("organizer", "admin"),
    async (req, res, next) => {
      try {
        const payments = await getOrganizerOwnPayments(req.user.id);
        res.json(payments);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/organizer/events/:eventId/financials",
    authenticateUser,
    requireRole("organizer", "admin"),
    async (req, res, next) => {
      try {
        const event = memoryStore.events.find((e) => e.id === req.params.eventId);
        if (!event) return res.status(404).json({ detail: "Event not found." });
        if (req.user.role !== "admin" && event.owner_id && event.owner_id !== req.user.id) {
          return res.status(403).json({ detail: "Forbidden: Not your event." });
        }
        const [summary, collections, crew] = await Promise.all([
          getEventFinancialSummary(req.params.eventId),
          getEventCollections(req.params.eventId),
          getEventCrewPayoutDetails(req.params.eventId),
        ]);
        res.json({ summary, collections, crew });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/organizer/assignments/confirm",
    authenticateUser,
    requireRole("organizer", "admin"),
    validateBody(confirmAssignmentsSchema),
    async (req, res, next) => {
      try {
        const result = await confirmEventAssignmentsAndCreateOrder({
          organizerId: req.user.id,
          eventId: req.validatedBody.eventId,
          shiftIds: req.validatedBody.shiftIds,
          paymentMethod: req.validatedBody.paymentMethod,
        });
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/organizer/payments/initiate",
    authenticateUser,
    requireRole("organizer", "admin"),
    validateBody(initiatePaymentSchema),
    async (req, res, next) => {
      try {
        const payment = await initiateOrganizerPayment({
          organizerId: req.user.id,
          eventId: req.validatedBody.eventId,
          shiftIds: req.validatedBody.shiftIds,
          amount: req.validatedBody.amount,
          paymentMethod: req.validatedBody.paymentMethod,
          metadata: req.validatedBody.notes ? { notes: req.validatedBody.notes } : {},
        });
        res.status(201).json(payment);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/organizer/payments/:id/verify",
    authenticateUser,
    requireRole("admin"),
    validateBody(verifyPaymentSchema),
    async (req, res, next) => {
      try {
        const payment = await verifyOrganizerPayment({
          paymentId: req.params.id,
          providerReferenceId: req.validatedBody.providerReferenceId,
          adminId: req.user.id,
          changeSource: "MANUAL_ADMIN",
          notes: req.validatedBody.notes,
        });
        res.json(payment);
      } catch (err) {
        next(err);
      }
    }
  );

  // Authoritative Payment Provider Webhooks (Collection + Payout)
  router.post(
    ["/payments/webhook", "/webhooks/payments/collection"],
    validateBody(webhookPaymentSchema),
    async (req, res, next) => {
      try {
        const signature =
          req.headers["x-webhook-signature"] ||
          req.headers["x-sangam-signature"] ||
          req.headers["x-razorpay-signature"];
        const rawBody = req.rawBody || JSON.stringify(req.body);
        if (!verifyWebhookSignature(rawBody, signature)) {
          return res.status(401).json({ detail: "Invalid webhook signature." });
        }
        const result = await processPaymentWebhook(req.validatedBody);
        if (!result.deduplicated && result.payment?.status === "VERIFIED") {
          emitProgressUpdate({
            eventType: "payment.verified",
            eventId: result.payment.event_id,
            scope: "all",
          });
          dispatchDatabaseWork({
            eventId: `col-verified-${result.payment.id}`,
            action: "collection.verified",
            workType: "COLLECTION_VERIFIED",
            table: "organizer_payments",
            operation: "UPDATE",
            payload: {
              paymentId: result.payment.id,
              eventId: result.payment.event_id,
              amountPaise: result.payment.amount_paise,
              crewSubtotalPaise: result.payment.crew_subtotal_paise,
              platformFeePaise: result.payment.platform_fee_paise,
            },
          });
        }
        res.json({ received: true, deduplicated: result.deduplicated, payment: result.payment });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/webhooks/payments/payout",
    validateBody(webhookPayoutSchema),
    async (req, res, next) => {
      try {
        const signature =
          req.headers["x-webhook-signature"] ||
          req.headers["x-sangam-signature"] ||
          req.headers["x-razorpay-signature"];
        const rawBody = req.rawBody || JSON.stringify(req.body);
        if (!verifyWebhookSignature(rawBody, signature)) {
          return res.status(401).json({ detail: "Invalid payout webhook signature." });
        }
        const result = await processPayoutWebhook(req.validatedBody);
        if (!result.deduplicated && result.payout?.status === "PAID") {
          emitProgressUpdate({
            eventType: "payout.verified",
            eventId: result.payout.event_id,
            targetUserIds: result.payout.crew_user_id ? [result.payout.crew_user_id] : [],
            scope: "targeted",
          });
          dispatchDatabaseWork({
            eventId: `payout-verified-${result.payout.id}`,
            action: "payout.verified",
            workType: "PAYOUT_VERIFIED",
            table: "crew_payouts",
            operation: "UPDATE",
            payload: {
              payoutId: result.payout.id,
              eventId: result.payout.event_id,
              amountPaise: result.payout.amount_paise,
              providerPayoutId: result.payout.provider_payout_id,
            },
          });
        }
        res.json({ received: true, deduplicated: result.deduplicated, payout: result.payout });
      } catch (err) {
        next(err);
      }
    }
  );

  // ==========================================
  // Admin Management & Payment Oversight Endpoints
  // ==========================================
  router.patch(
    "/admin/events/:id",
    authenticateUser,
    requireRole("admin"),
    validateBody(updateEventSchema),
    async (req, res, next) => {
      try {
        const updated = await updateAdminEvent(req.params.id, req.validatedBody);
        const notifType =
          req.validatedBody.status === "Published"
            ? "published"
            : req.validatedBody.status === "Rejected"
              ? "rejected"
              : "updated";
        void dispatchEventLifecycleNotifications({
          type: notifType,
          event: updated,
          actor: req.user,
        });
        emitProgressUpdate({
          eventType: `event.${notifType}`,
          eventId: updated.id,
          scope: "all",
        });
        if (notifType === "published") {
          dispatchDatabaseWork({
            eventId: `evt-published-${updated.id}`,
            action: "event.published",
            workType: "EVENT_CREATION",
            table: "events",
            operation: "UPDATE",
            actor: req.user,
            payload: {
              eventId: updated.id,
              title: updated.title,
              venue: updated.venue,
              date: updated.date,
              requiredCrew: updated.required_crew,
            },
          });
        }
        res.json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    "/admin/events/:id",
    authenticateUser,
    requireRole("admin"),
    async (req, res, next) => {
      try {
        await deleteAdminEvent(req.params.id);
        res.status(204).end();
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    "/admin/requests/:id",
    authenticateUser,
    requireRole("admin"),
    validateBody(adminRequestUpdateSchema),
    async (req, res, next) => {
      try {
        const updated = await updateAdminRequest(
          req.params.id,
          req.validatedBody.status
        );
        if (updated) {
          void dispatchStaffingRequestNotifications({
            type:
              req.validatedBody.status === "Approved"
                ? "approved"
                : req.validatedBody.status === "Rejected"
                  ? "rejected"
                  : "updated",
            request: updated,
          });
        }
        res.json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    "/admin/requests/:id",
    authenticateUser,
    requireRole("admin"),
    async (req, res, next) => {
      try {
        await deleteAdminRequest(req.params.id);
        res.status(204).end();
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    "/admin/users/:id",
    authenticateUser,
    requireRole("admin"),
    validateBody(adminUserUpdateSchema),
    async (req, res, next) => {
      try {
        const updated = await updateAdminUser(req.params.id, req.validatedBody);
        res.json(updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete(
    "/admin/users/:id",
    authenticateUser,
    requireRole("admin"),
    async (req, res, next) => {
      try {
        await deleteAdminUser(req.params.id);
        res.status(204).end();
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/admin/payments/overview",
    authenticateUser,
    requireRole("admin"),
    async (req, res, next) => {
      try {
        const overview = await getEventWisePaymentOverview(req.query);
        res.json(overview);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/admin/payments/events/:eventId",
    authenticateUser,
    requireRole("admin"),
    async (req, res, next) => {
      try {
        const { eventId } = req.params;
        const [summary, collections, crewPayouts] = await Promise.all([
          getEventFinancialSummary(eventId),
          getEventCollections(eventId),
          getEventCrewPayoutDetails(eventId),
        ]);
        res.json({ summary, collections, crewPayouts });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/admin/payouts/confirm",
    authenticateUser,
    requireRole("admin"),
    validateBody(confirmPayoutSchema),
    async (req, res, next) => {
      try {
        const payout = await confirmCrewPayout({
          ...req.validatedBody,
          adminId: req.user.id,
        });
        res.status(201).json(payout);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/admin/payouts/:payoutId/retry",
    authenticateUser,
    requireRole("admin"),
    async (req, res, next) => {
      try {
        const result = await retryFailedPayout(req.params.payoutId, req.user.id);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/admin/users/auto-verify",
    authenticateUser,
    requireRole("admin"),
    async (req, res, next) => {
      try {
        const result = await autoVerifyEligibleUsers({ actorId: req.user.id });
        if (result.verifiedCount > 0) {
          emitProgressUpdate({
            eventType: "users.auto_verified",
            targetUserIds: result.verifiedUserIds,
            scope: "targeted",
          });
        }
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    "/admin/payments/audit-logs",
    authenticateUser,
    requireRole("admin"),
    (_req, res) => {
      res.json(getAuditLogs());
    }
  );

  router.get(
    "/admin/system-health",
    authenticateUser,
    requireRole("admin"),
    (_req, res) => {
      res.json({
        status: "healthy",
        uptimeSeconds: Math.round(process.uptime()),
        databaseMode: isSupabaseConfigured
          ? "Supabase"
          : isPgConfigured
            ? "PostgreSQL"
            : "Local Memory Store",
        counts: {
          users: memoryStore.users.length,
          events: memoryStore.events.length,
          requests: memoryStore.requests.length,
          shifts: memoryStore.shifts.length,
          organizerPayments: memoryStore.organizerPayments.length,
          crewPayouts: memoryStore.crewPayouts.length,
          auditLogs: memoryStore.paymentAuditLogs.length,
        },
        n8n: getN8nIntegrationStatus(),
        gemini: getGeminiStatus(),
        timestamp: new Date().toISOString(),
      });
    }
  );

  // ==========================================
  // Google Gemini AI Assistant Endpoints
  // ==========================================
  router.get("/ai/status", authenticateUser, (_req, res) => {
    res.json(getGeminiStatus());
  });

  router.post(
    "/ai/organizer/event-description",
    authenticateUser,
    requireRole("organizer", "admin"),
    validateBody(aiEventDescriptionSchema),
    async (req, res, next) => {
      try {
        const result = await generateEventDescriptionAssistant(req.user.id, req.validatedBody);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/ai/organizer/event-planning",
    authenticateUser,
    requireRole("organizer", "admin"),
    validateBody(aiEventPlanningSchema),
    async (req, res, next) => {
      try {
        const result = await generateEventPlanningAssistant(req.user.id, req.validatedBody);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/ai/organizer/notification-draft",
    authenticateUser,
    requireRole("organizer", "admin"),
    validateBody(aiNotificationDraftSchema),
    async (req, res, next) => {
      try {
        const result = await generateNotificationDraft(req.user.id, req.validatedBody);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    "/ai/admin/report-summary",
    authenticateUser,
    requireRole("admin"),
    validateBody(aiAdminReportSchema),
    async (req, res, next) => {
      try {
        const overview = await getEventWisePaymentOverview({});
        const aggregatedReport = {
          totals: overview.totals,
          eventCount: overview.events.length,
          eventsSummary: overview.events.slice(0, 20).map((e) => ({
            title: e.title,
            date: e.date,
            status: e.status,
            requiredCrew: e.requiredCrew,
            confirmedCrew: e.confirmedCrew,
            crewWagesInr: e.crewWagesInr,
            platformCommissionInr: e.platformCommissionInr,
            totalCollectedInr: e.totalCollectedInr,
            collectionStatus: e.collectionStatus,
            payoutsPaid: e.payoutsPaid,
            payoutsPending: e.payoutsPending,
            payoutsFailed: e.payoutsFailed,
          })),
        };
        const summary = await generateAdminReportSummary(req.user.id, {
          aggregatedReport,
          question: req.validatedBody.question,
        });
        res.json({ aggregatedReport: overview.totals, summary });
      } catch (err) {
        next(err);
      }
    }
  );

  // ==========================================
  // n8n Automation Endpoints (Admin Protected)
  // ==========================================
  router.get("/n8n/status", authenticateUser, requireRole("admin"), (_req, res) => {
    res.json(getN8nIntegrationStatus());
  });

  router.post("/n8n/test", authenticateUser, requireRole("admin"), async (req, res, next) => {
    try {
      const result = await sendN8nTestEvent(req.body);
      res.json({
        success: true,
        message: "Test database work with user identification dispatched to n8n.",
        event: result,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/n8n/retry", authenticateUser, requireRole("admin"), async (_req, res, next) => {
    try {
      const retried = await processPendingN8nOutbox({ force: true });
      res.json({
        success: true,
        processedCount: retried.length,
        results: retried.map((r) => ({ eventId: r.event_id, status: r.status, attempts: r.attempts })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/n8n/daily-summary", async (req, res, next) => {
    try {
      // Allow either authenticated Admin session OR valid backend n8n service secret
      const providedSecret = String(req.headers["x-easyevent-service-secret"] || "");
      const hasValidSecret =
        Boolean(ENV.N8N_WEBHOOK_SECRET) &&
        providedSecret.length === ENV.N8N_WEBHOOK_SECRET.length &&
        crypto.timingSafeEqual(Buffer.from(providedSecret), Buffer.from(ENV.N8N_WEBHOOK_SECRET));

      if (!hasValidSecret) {
        const token = extractSessionToken(req);
        const authed = token ? await getUserBySession(hashToken(token)) : null;
        if (!authed || authed.role !== "admin") {
          return res.status(401).json({ detail: "Unauthorized. Provide Admin session or service secret." });
        }
      }

      const overview = await getEventWisePaymentOverview({});
      res.json({
        generatedAt: new Date().toISOString(),
        totals: overview.totals,
        eventCount: overview.events.length,
        note: "Commission revenue (5% gross) is tracked separately from crew wage liabilities and provider processing expenses.",
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
