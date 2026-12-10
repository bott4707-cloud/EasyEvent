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
} from "../n8n.js";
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
        action: "user.signup",
        workType: "USER_REGISTRATION",
        table: "users",
        operation: "INSERT",
        user,
        actor: user,
        payload: {
          userId: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
        },
      });

      res.status(201).json({ ...state, sessionToken: token });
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
        timestamp: new Date().toISOString(),
      });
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

  return router;
}
