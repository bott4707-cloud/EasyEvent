import crypto from "node:crypto";
import { ENV } from "../config/env.js";
import { getUserBySession } from "../db.js";

export function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function setSessionCookie(res, token) {
  res.cookie(ENV.SESSION_COOKIE, token, {
    maxAge: ENV.SESSION_TTL_SECONDS * 1000,
    httpOnly: true,
    secure: ENV.SESSION_COOKIE_SECURE,
    sameSite: ENV.COOKIE_SAMESITE,
    path: "/",
  });
  setNotificationPreferenceCookie(res, true);
}

export function setNotificationPreferenceCookie(res, enabled = true) {
  res.cookie("sangam_notif_prefs", enabled ? "auto:1" : "auto:0", {
    maxAge: 365 * 24 * 60 * 60 * 1000,
    httpOnly: false,
    secure: ENV.SESSION_COOKIE_SECURE,
    sameSite: ENV.COOKIE_SAMESITE,
    path: "/",
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(ENV.SESSION_COOKIE, {
    httpOnly: true,
    secure: ENV.SESSION_COOKIE_SECURE,
    sameSite: ENV.COOKIE_SAMESITE,
    path: "/",
  });
}

/**
 * Extracts session token from HTTP-only cookie or Authorization Bearer header.
 */
export function extractSessionToken(req) {
  const cookieToken = req.cookies?.[ENV.SESSION_COOKIE];
  if (cookieToken) return cookieToken;
  const authHeader = req.headers?.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  return null;
}

export async function authenticateUser(req, res, next) {
  try {
    const token = extractSessionToken(req);
    if (!token) {
      return res.status(401).json({ detail: "Sign in to continue." });
    }

    const tokenHash = hashToken(token);
    const user = await getUserBySession(tokenHash);

    if (!user) {
      clearSessionCookie(res);
      return res.status(401).json({ detail: "Your session expired. Sign in again." });
    }

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res
        .status(403)
        .json({ detail: "You do not have permission to perform this action." });
    }
    next();
  };
}
