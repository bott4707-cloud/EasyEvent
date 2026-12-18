import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import {
  memoryStore,
  normalizePhone10,
  saveCompressedStore,
  supabase,
  isSupabaseConfigured,
} from "./db.js";
import { logger } from "./utils/logger.js";

const notificationBus = new EventEmitter();
notificationBus.setMaxListeners(500);

if (!memoryStore.paymentNotifications) {
  memoryStore.paymentNotifications = [];
}

/**
 * Analyzes a user's registered phone number & role to route notifications cleanly.
 */
export function analyzeUserNotificationChannel(user) {
  const registeredPhone = normalizePhone10(user?.phone);
  const maskedPhone = registeredPhone
    ? `+91 ••••••${registeredPhone.slice(-4)}`
    : null;
  const role = user?.role || "worker";
  const roleLabel =
    role === "organizer"
      ? "Event Organizer"
      : role === "admin"
        ? "Administrator"
        : "Event Crew";

  return {
    userId: user?.id,
    targetRole: role,
    roleLabel,
    registeredPhone: registeredPhone || null,
    maskedPhone,
    appName: "SANGAM",
    logoUrl: "/images/sangam-logo.jpg",
    deliveryMode: "AUTO_REALTIME_COOKIE",
  };
}

export function subscribeUserNotifications(userId, listener) {
  if (!userId || typeof listener !== "function") return () => {};
  const channel = `user:${userId}`;
  notificationBus.on(channel, listener);
  return () => {
    notificationBus.off(channel, listener);
  };
}

export function subscribeProgressUpdates(listener) {
  if (typeof listener !== "function") return () => {};
  notificationBus.on("progress:update", listener);
  return () => {
    notificationBus.off("progress:update", listener);
  };
}

export function emitProgressUpdate({
  eventType,
  eventId = null,
  targetUserIds = [],
  scope = "all",
}) {
  const payload = {
    eventType,
    eventId,
    targetUserIds: Array.isArray(targetUserIds) ? targetUserIds : [],
    scope,
    timestamp: new Date().toISOString(),
  };
  notificationBus.emit("progress:update", payload);
  return payload;
}

/**
 * Persists a deduplicated notification and pushes it immediately over SSE to the user's devices.
 */
export async function emitRolePhoneNotification({
  userId,
  user = null,
  eventId = null,
  notificationType,
  title,
  message,
  metadata = {},
}) {
  if (!userId) return null;
  const targetUser = user || memoryStore.users.find((u) => u.id === userId) || null;
  const analysis = analyzeUserNotificationChannel(targetUser || { id: userId });

  const existingUnread = memoryStore.paymentNotifications.find(
    (n) =>
      n.user_id === userId &&
      !n.is_read &&
      (n.event_id || null) === (eventId || null) &&
      n.notification_type === notificationType &&
      n.title === title &&
      n.message === message
  );
  if (existingUnread) {
    return existingUnread;
  }

  const notification = {
    id: `notif-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
    user_id: userId,
    event_id: eventId || null,
    notification_type: notificationType,
    title,
    message,
    is_read: false,
    metadata: {
      ...metadata,
      targetRole: analysis.targetRole,
      roleLabel: analysis.roleLabel,
      registeredPhone: analysis.registeredPhone,
      maskedPhone: analysis.maskedPhone,
      appName: analysis.appName,
      logoUrl: analysis.logoUrl,
    },
    created_at: new Date().toISOString(),
  };

  memoryStore.paymentNotifications.unshift(notification);
  if (memoryStore.paymentNotifications.length > 1000) {
    memoryStore.paymentNotifications = memoryStore.paymentNotifications.slice(0, 1000);
  }
  saveCompressedStore();

  notificationBus.emit(`user:${userId}`, notification);

  if (isSupabaseConfigured && supabase) {
    void Promise.resolve(
      supabase.from("payment_notifications").insert(notification)
    ).catch((err) => {
      logger.warn("Async notification Supabase sync skipped", { error: err?.message });
    });
  }

  return notification;
}

export async function dispatchAccountWelcomeNotification(user) {
  if (!user) return null;
  const analysis = analyzeUserNotificationChannel(user);
  const phoneNote = analysis.maskedPhone
    ? ` Verified mobile ${analysis.maskedPhone} is linked to ${analysis.roleLabel} alerts.`
    : "";

  const message =
    user.role === "organizer"
      ? `Your Organizer Studio account is active! Create Bengaluru events, review crew applications, and track live check-ins.${phoneNote}`
      : `Welcome to SANGAM Crew Hub! Browse verified shifts, set your weekly availability, and receive direct UPI payouts.${phoneNote}`;

  return emitRolePhoneNotification({
    userId: user.id,
    user,
    notificationType: "ACCOUNT_CREATED",
    title: `Welcome to SANGAM, ${user.name.split(" ")[0]}!`,
    message,
    metadata: { route: `/${user.role}`, category: "account" },
  });
}

export async function dispatchAccountUpdateNotification(user, updateKind = "PROFILE_UPDATED") {
  if (!user) return null;
  const isPassword = updateKind === "PASSWORD_UPDATED";
  return emitRolePhoneNotification({
    userId: user.id,
    user,
    notificationType: updateKind,
    title: isPassword ? "Password Updated Successfully" : "Profile Settings Saved",
    message: isPassword
      ? "Your SANGAM password was updated cleanly and older sessions were revoked."
      : "Your SANGAM profile details and roster preferences have been updated.",
    metadata: { route: `/${user.role}`, category: "account" },
  });
}

export async function dispatchEventLifecycleNotifications({ type, event, actor = null }) {
  if (!event) return;

  const organizer = event.owner_id
    ? memoryStore.users.find((u) => u.id === event.owner_id)
    : actor?.role === "organizer"
      ? actor
      : null;
  const admins = memoryStore.users.filter((u) => u.role === "admin");

  if (type === "created") {
    if (organizer) {
      await emitRolePhoneNotification({
        userId: organizer.id,
        user: organizer,
        eventId: event.id,
        notificationType: "EVENT_SUBMITTED",
        title: `Event Created: ${event.title}`,
        message: `"${event.title}" at ${event.venue} (${event.date}) is ${event.status}.`,
        metadata: { route: "/organizer", category: "event" },
      });
    }
    if (event.status !== "Published") {
      for (const admin of admins) {
        const orgPhone = normalizePhone10(organizer?.phone);
        await emitRolePhoneNotification({
          userId: admin.id,
          user: admin,
          eventId: event.id,
          notificationType: "EVENT_PENDING_APPROVAL",
          title: `New Event Awaiting Approval`,
          message: `${organizer?.name || "An organizer"}${orgPhone ? ` (${orgPhone})` : ""} submitted "${event.title}" for ${event.date}.`,
          metadata: { route: "/admin", category: "event" },
        });
      }
    }
  }

  if (type === "published" || (type === "created" && event.status === "Published")) {
    if (organizer) {
      await emitRolePhoneNotification({
        userId: organizer.id,
        user: organizer,
        eventId: event.id,
        notificationType: "EVENT_PUBLISHED",
        title: `Event Live: ${event.title}`,
        message: `"${event.title}" on ${event.date} at ${event.venue} is now live for Crew applications!`,
        metadata: { route: "/organizer", category: "event" },
      });
    }

    // Analyze registered Crew members (phone + role + matching availability dates) and notify
    const crewMembers = memoryStore.users.filter((u) => u.role === "worker");
    for (const crew of crewMembers) {
      const hasMatchingDate =
        Array.isArray(crew.available_dates) && crew.available_dates.includes(event.date);
      const crewPhone = normalizePhone10(crew.phone);
      if (!crewPhone && !crew.available) continue;

      await emitRolePhoneNotification({
        userId: crew.id,
        user: crew,
        eventId: event.id,
        notificationType: "NEW_EVENT_OPPORTUNITY",
        title: hasMatchingDate
          ? `Shift Match: ${event.title}`
          : `New Event Open: ${event.title}`,
        message: `${event.duty} · ${event.venue} on ${event.date} at ${event.time}. ${event.required} positions open${hasMatchingDate ? " — matches your available roster date!" : "."}`,
        metadata: { route: "/worker", category: "event", matchedDate: hasMatchingDate },
      });
    }
  }

  if (type === "rejected" && organizer) {
    await emitRolePhoneNotification({
      userId: organizer.id,
      user: organizer,
      eventId: event.id,
      notificationType: "EVENT_REJECTED",
      title: `Event Review Update: ${event.title}`,
      message: `"${event.title}" was marked as Rejected by Administration. Check Admin notes or contact support.`,
      metadata: { route: "/organizer", category: "event" },
    });
  }

  if (type === "updated") {
    const activeShifts = memoryStore.shifts.filter(
      (s) => s.event_id === event.id && s.status !== "Cancelled"
    );
    const notifiedWorkers = new Set();
    for (const shift of activeShifts) {
      if (!shift.worker_id || notifiedWorkers.has(shift.worker_id)) continue;
      notifiedWorkers.add(shift.worker_id);
      await emitRolePhoneNotification({
        userId: shift.worker_id,
        eventId: event.id,
        notificationType: "EVENT_UPDATED",
        title: `Event Updated: ${event.title}`,
        message: `Event details or on-site crew briefing for "${event.title}" (${event.date}) were updated. Review your shift brief.`,
        metadata: { route: "/worker", category: "event" },
      });
    }
  }
}

export async function dispatchStaffingRequestNotifications({
  type,
  request,
  organizer = null,
  event = null,
}) {
  if (!request) return;
  const resolvedEvent =
    event || memoryStore.events.find((e) => e.id === (request.event_id || request.eventId));
  const resolvedOrg =
    organizer ||
    memoryStore.users.find((u) => u.id === (request.organizer_id || request.organizerId));
  const eventTitle = resolvedEvent?.title || "Event";

  if (type === "created") {
    const admins = memoryStore.users.filter((u) => u.role === "admin");
    const orgPhone = normalizePhone10(resolvedOrg?.phone);
    for (const admin of admins) {
      await emitRolePhoneNotification({
        userId: admin.id,
        user: admin,
        eventId: resolvedEvent?.id || null,
        notificationType: "STAFFING_REQUEST_CREATED",
        title: `Extra Crew Requested (${request.quantity})`,
        message: `${resolvedOrg?.name || "Organizer"}${orgPhone ? ` (${orgPhone})` : ""} requested +${request.quantity} ${request.duty} crew for "${eventTitle}".`,
        metadata: { route: "/admin", category: "request" },
      });
    }
  }

  if ((type === "approved" || type === "rejected") && resolvedOrg) {
    await emitRolePhoneNotification({
      userId: resolvedOrg.id,
      user: resolvedOrg,
      eventId: resolvedEvent?.id || null,
      notificationType:
        type === "approved" ? "STAFFING_REQUEST_APPROVED" : "STAFFING_REQUEST_REJECTED",
      title: `Staffing Request ${type === "approved" ? "Approved" : "Declined"}`,
      message: `Your request for +${request.quantity} ${request.duty} crew on "${eventTitle}" was ${type}.`,
      metadata: { route: "/organizer", category: "request" },
    });

    if (type === "approved" && resolvedEvent) {
      const crewMembers = memoryStore.users.filter((u) => u.role === "worker" && u.phone);
      for (const crew of crewMembers) {
        await emitRolePhoneNotification({
          userId: crew.id,
          user: crew,
          eventId: resolvedEvent.id,
          notificationType: "NEW_SLOTS_OPENED",
          title: `Extra Slots Added: ${eventTitle}`,
          message: `+${request.quantity} ${request.duty} crew positions just opened at ${resolvedEvent.venue} (${resolvedEvent.date}).`,
          metadata: { route: "/worker", category: "event" },
        });
      }
    }
  }
}

export async function dispatchShiftLifecycleNotifications({
  type,
  shift,
  worker = null,
  event = null,
  extra = {},
}) {
  if (!shift) return;
  const resolvedEvent = event || memoryStore.events.find((e) => e.id === shift.event_id);
  const resolvedWorker =
    worker || memoryStore.users.find((u) => u.id === shift.worker_id);
  const organizer = resolvedEvent?.owner_id
    ? memoryStore.users.find((u) => u.id === resolvedEvent.owner_id)
    : null;

  const workerPhone = normalizePhone10(resolvedWorker?.phone);
  const workerDisplay = resolvedWorker?.name || "A crew member";
  const phoneLabel = workerPhone ? ` (Mob: ${workerPhone})` : "";

  if (type === "booked") {
    if (resolvedWorker) {
      await emitRolePhoneNotification({
        userId: resolvedWorker.id,
        user: resolvedWorker,
        eventId: shift.event_id,
        notificationType: "SHIFT_BOOKED",
        title: `Shift Booked: ${shift.title}`,
        message: `Confirmed for ${shift.duty} at ${shift.venue} on ${shift.date} (${shift.reporting}). Free cancel window: 4h prior.`,
        metadata: { route: "/worker", category: "shift" },
      });
    }
    if (organizer) {
      await emitRolePhoneNotification({
        userId: organizer.id,
        user: organizer,
        eventId: shift.event_id,
        notificationType: "CREW_JOINED_EVENT",
        title: `Crew Assigned: ${workerDisplay}`,
        message: `${workerDisplay}${phoneLabel} booked ${shift.duty} for "${shift.title}" (${shift.date}).`,
        metadata: { route: "/organizer", category: "shift" },
      });
    }
  }

  if (type === "cancelled") {
    if (resolvedWorker) {
      await emitRolePhoneNotification({
        userId: resolvedWorker.id,
        user: resolvedWorker,
        eventId: shift.event_id,
        notificationType: "SHIFT_CANCELLED",
        title: `Shift Cancelled: ${shift.title}`,
        message: `Your slot for "${shift.title}" on ${shift.date} has been released cleanly.`,
        metadata: { route: "/worker", category: "shift" },
      });
    }
    if (organizer) {
      await emitRolePhoneNotification({
        userId: organizer.id,
        user: organizer,
        eventId: shift.event_id,
        notificationType: "CREW_CANCELLED_SHIFT",
        title: `Shift Released: ${workerDisplay}`,
        message: `${workerDisplay}${phoneLabel} cancelled their ${shift.duty} slot on "${shift.title}". Slot is open again.`,
        metadata: { route: "/organizer", category: "shift" },
      });
    }
  }

  if ((type === "checkin" || type === "checkout") && organizer) {
    await emitRolePhoneNotification({
      userId: organizer.id,
      user: organizer,
      eventId: shift.event_id,
      notificationType: type === "checkin" ? "CREW_CHECKIN" : "CREW_CHECKOUT",
      title: type === "checkin" ? `Crew Checked In: ${workerDisplay}` : `Crew Checked Out: ${workerDisplay}`,
      message: `${workerDisplay}${phoneLabel} completed on-site ${type === "checkin" ? "check-in" : "check-out"} at "${shift.title}".`,
      metadata: { route: "/organizer", category: "attendance" },
    });
  }

  if (type === "attendance" && resolvedWorker) {
    const attended = Boolean(extra.attended);
    await emitRolePhoneNotification({
      userId: resolvedWorker.id,
      user: resolvedWorker,
      eventId: shift.event_id,
      notificationType: attended ? "ATTENDANCE_VERIFIED" : "ATTENDANCE_WARNING",
      title: attended
        ? `Attendance Verified: ${shift.title}`
        : `Attendance Alert: ${shift.title}`,
      message: attended
        ? `Your duty at "${shift.title}" is marked Completed. Verified UPI payout status: Credited.`
        : `Shift "${shift.title}" was marked Did Not Attend. Payout is under 48h review.`,
      metadata: { route: "/worker", category: "attendance" },
    });
  }

  if (type === "rated" && resolvedWorker) {
    await emitRolePhoneNotification({
      userId: resolvedWorker.id,
      user: resolvedWorker,
      eventId: shift.event_id,
      notificationType: "SHIFT_RATED",
      title: `New Shift Rating: ${extra.rating}/5 ★`,
      message: `Organizer rated your duty on "${shift.title}" ${extra.rating}/5 stars${extra.feedback ? ` — "${extra.feedback}"` : "."}`,
      metadata: { route: "/worker", category: "rating" },
    });
  }
}

export function getNotificationsForUser(userId) {
  const list = (memoryStore.paymentNotifications || []).filter((n) => n.user_id === userId);
  return [...list]
    .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
    .slice(0, 60);
}

export function markAllUserNotificationsRead(userId) {
  let updatedCount = 0;
  for (const n of memoryStore.paymentNotifications || []) {
    if (n.user_id === userId && !n.is_read) {
      n.is_read = true;
      updatedCount += 1;
    }
  }
  if (updatedCount > 0) {
    saveCompressedStore();
  }
  return updatedCount;
}
