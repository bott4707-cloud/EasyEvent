import crypto from "node:crypto";
import { memoryStore, supabase, isSupabaseConfigured, saveCompressedStore } from "./db.js";
import {
  getDutyHourlyRate,
  parseShiftHours,
  computeShiftPayoutPaise,
} from "./constants/duties.js";
import { ENV } from "./config/env.js";
import { logger } from "./utils/logger.js";

if (!memoryStore.organizerPayments) memoryStore.organizerPayments = [];
if (!memoryStore.crewPayouts) memoryStore.crewPayouts = [];
if (!memoryStore.paymentAuditLogs) memoryStore.paymentAuditLogs = [];
if (!memoryStore.paymentNotifications) memoryStore.paymentNotifications = [];

function generateTxnId(prefix = "TXN") {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

/**
 * Immutable audit trail logger
 */
export async function logPaymentAudit({
  transactionType,
  transactionId,
  previousStatus,
  newStatus,
  changedBy,
  changeSource = "API",
  metadata = {},
}) {
  const auditRecord = {
    id: `audit-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
    transaction_type: transactionType,
    transaction_id: transactionId,
    previous_status: previousStatus,
    new_status: newStatus,
    changed_by: changedBy,
    change_source: changeSource,
    metadata,
    created_at: new Date().toISOString(),
  };

  memoryStore.paymentAuditLogs.unshift(auditRecord);
  saveCompressedStore();

  if (isSupabaseConfigured) {
    try {
      await supabase.from("payment_audit_logs").insert(auditRecord);
    } catch (err) {
      logger.warn("Failed to write payment audit log to Supabase", { error: err?.message });
    }
  }

  return auditRecord;
}

/**
 * In-app notifications dispatcher
 */
export async function createPaymentNotification({
  userId,
  eventId,
  notificationType,
  title,
  message,
  metadata = {},
}) {
  // Prevent duplicate identical unread notifications for the same user and event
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
    metadata,
    created_at: new Date().toISOString(),
  };

  memoryStore.paymentNotifications.unshift(notification);
  saveCompressedStore();

  if (isSupabaseConfigured) {
    try {
      await supabase.from("payment_notifications").insert(notification);
    } catch (err) {
      logger.warn("Failed to write notification to Supabase", { error: err?.message });
    }
  }

  return notification;
}

/**
 * Verify HMAC-SHA256 webhook signature (when signature header is present or required in production)
 */
export function verifyWebhookSignature(rawBodyString, signatureHeader) {
  if (!signatureHeader) {
    return !ENV.IS_PRODUCTION;
  }
  const expected = crypto
    .createHmac("sha256", ENV.PAYMENT_WEBHOOK_SECRET)
    .update(rawBodyString)
    .digest("hex");
  try {
    return crypto.timingSafeEqual(
      Buffer.from(String(signatureHeader).trim()),
      Buffer.from(expected)
    );
  } catch {
    return false;
  }
}

/**
 * 1. Initiate Organizer Payment with UPI QR payload
 */
export async function initiateOrganizerPayment({
  organizerId,
  eventId,
  amount,
  paymentMethod = "UPI_QR",
  metadata = {},
}) {
  const cleanAmount = Math.round(Number(amount));
  if (!Number.isInteger(cleanAmount) || cleanAmount <= 0) {
    throw new Error("Payment amount must be a positive integer in INR.");
  }
  const amountPaise = cleanAmount * 100;

  const event = memoryStore.events.find((e) => e.id === eventId);
  if (!event) {
    const err = new Error(`Event ${eventId} not found.`);
    err.statusCode = 404;
    throw err;
  }

  const organizer = memoryStore.users.find((u) => u.id === organizerId);
  if (!organizer) {
    const err = new Error(`Organizer user ${organizerId} not found.`);
    err.statusCode = 404;
    throw err;
  }

  if (
    organizer.role !== "admin" &&
    event.owner_id &&
    event.owner_id !== organizerId
  ) {
    const err = new Error("Forbidden: Organizers can only pay collections for their own events.");
    err.statusCode = 403;
    throw err;
  }

  // Idempotency guard: return active PENDING collection if same organizer + event + amount already exists
  const existingPending = memoryStore.organizerPayments.find(
    (p) =>
      p.organizer_id === organizerId &&
      p.event_id === eventId &&
      p.amount === cleanAmount &&
      p.status === "PENDING"
  );
  if (existingPending) {
    return existingPending;
  }

  const txnId = generateTxnId("TXN-ORG");
  const companyVpa = "easyevent.ops@icici";
  const payeeName = "EasyEvent Bengaluru Crew Hub";
  const note = encodeURIComponent(`Event Collection: ${event.title}`);
  const qrPayload = `upi://pay?pa=${companyVpa}&pn=${encodeURIComponent(
    payeeName
  )}&am=${cleanAmount}&cu=INR&tr=${txnId}&tn=${note}`;

  const paymentRecord = {
    id: `org-pay-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
    organizer_id: organizerId,
    event_id: eventId,
    provider_transaction_id: txnId,
    provider_reference_id: null,
    amount: cleanAmount,
    amount_paise: amountPaise,
    currency: "INR",
    payment_method: paymentMethod,
    qr_payload: qrPayload,
    status: "PENDING",
    metadata: {
      ...metadata,
      eventTitle: event.title,
      organizerName: organizer.name,
      organizerEmail: organizer.email,
    },
    verified_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  memoryStore.organizerPayments.unshift(paymentRecord);

  if (isSupabaseConfigured) {
    try {
      const { amount_paise: _paise, ...supabaseRow } = paymentRecord;
      await supabase.from("organizer_payments").insert(supabaseRow);
    } catch (err) {
      logger.warn("Failed to save organizer payment to Supabase", { error: err?.message });
    }
  }

  await logPaymentAudit({
    transactionType: "ORGANIZER_COLLECTION",
    transactionId: paymentRecord.id,
    previousStatus: null,
    newStatus: "PENDING",
    changedBy: organizerId,
    changeSource: "API",
    metadata: { txnId, amount: cleanAmount, amountPaise, eventId },
  });

  const admins = memoryStore.users.filter((u) => u.role === "admin");
  for (const admin of admins) {
    await createPaymentNotification({
      userId: admin.id,
      eventId,
      notificationType: "ORGANIZER_PAYMENT_INITIATED",
      title: "New Event Payment Initiated",
      message: `${organizer.name} initiated payment of ₹${cleanAmount.toLocaleString("en-IN")} for "${event.title}".`,
      metadata: { paymentId: paymentRecord.id, amount: cleanAmount },
    });
  }

  return paymentRecord;
}

/**
 * 2. Verify Organizer Payment (Authoritative Webhook or Admin Reconciliation)
 */
export async function verifyOrganizerPayment({
  paymentId,
  providerReferenceId,
  adminId,
  changeSource = "API",
  notes = "",
  expectedAmount,
}) {
  const payment = memoryStore.organizerPayments.find(
    (p) => p.id === paymentId || p.provider_transaction_id === paymentId
  );

  if (!payment) {
    const err = new Error(`Organizer payment ${paymentId} not found.`);
    err.statusCode = 404;
    throw err;
  }

  if (expectedAmount !== undefined && Number(expectedAmount) !== payment.amount) {
    const err = new Error("Amount mismatch detected during payment verification.");
    err.statusCode = 422;
    throw err;
  }

  if (payment.status === "VERIFIED") {
    return payment;
  }

  if (providerReferenceId) {
    const duplicateRef = memoryStore.organizerPayments.find(
      (p) =>
        p.id !== payment.id &&
        p.status === "VERIFIED" &&
        p.provider_reference_id === providerReferenceId.trim()
    );
    if (duplicateRef) {
      const err = new Error(
        `Duplicate UTR reference ${providerReferenceId} already verified on another payment.`
      );
      err.statusCode = 409;
      throw err;
    }
  }

  const previousStatus = payment.status;
  const verifiedAt = new Date().toISOString();
  const utrRef =
    providerReferenceId?.trim() ||
    `UTR-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

  payment.status = "VERIFIED";
  payment.provider_reference_id = utrRef;
  payment.verified_at = verifiedAt;
  payment.updated_at = verifiedAt;
  if (notes || adminId) {
    payment.metadata = {
      ...(payment.metadata || {}),
      ...(notes ? { verificationNotes: notes } : {}),
      ...(adminId ? { confirmedBy: adminId } : {}),
    };
  }

  if (isSupabaseConfigured) {
    try {
      await supabase
        .from("organizer_payments")
        .update({
          status: "VERIFIED",
          provider_reference_id: utrRef,
          verified_at: verifiedAt,
          updated_at: verifiedAt,
          metadata: payment.metadata,
        })
        .eq("id", payment.id);
    } catch (err) {
      logger.warn("Failed to verify organizer payment on Supabase", { error: err?.message });
    }
  }

  await logPaymentAudit({
    transactionType: "ORGANIZER_COLLECTION",
    transactionId: payment.id,
    previousStatus,
    newStatus: "VERIFIED",
    changedBy: adminId || null,
    changeSource,
    metadata: { utrRef, amount: payment.amount, eventId: payment.event_id },
  });

  await createPaymentNotification({
    userId: payment.organizer_id,
    eventId: payment.event_id,
    notificationType: "ORGANIZER_PAYMENT_VERIFIED",
    title: "Event Payment Verified ✓",
    message: `Your payment of ₹${payment.amount.toLocaleString("en-IN")} has been verified. Reference: ${utrRef}.`,
    metadata: { paymentId: payment.id, amount: payment.amount, utr: utrRef },
  });

  return payment;
}

/**
 * Process authoritative payment provider webhook updates (VERIFIED / FAILED / CANCELLED / REFUNDED)
 */
export async function processPaymentWebhook({
  transactionId,
  providerReferenceId,
  status,
  amount,
}) {
  const payment = memoryStore.organizerPayments.find(
    (p) => p.provider_transaction_id === transactionId || p.id === transactionId
  );
  if (!payment) {
    const err = new Error(`Payment transaction ${transactionId} not found.`);
    err.statusCode = 404;
    throw err;
  }

  if (status === "VERIFIED") {
    return verifyOrganizerPayment({
      paymentId: payment.id,
      providerReferenceId,
      changeSource: "WEBHOOK",
      expectedAmount: amount,
    });
  }

  const previousStatus = payment.status;
  if (previousStatus === "VERIFIED" && status !== "REFUNDED") {
    return payment;
  }

  payment.status = status;
  payment.updated_at = new Date().toISOString();
  if (providerReferenceId) {
    payment.provider_reference_id = providerReferenceId;
  }

  await logPaymentAudit({
    transactionType: "ORGANIZER_COLLECTION",
    transactionId: payment.id,
    previousStatus,
    newStatus: status,
    changedBy: null,
    changeSource: "WEBHOOK",
    metadata: { transactionId, providerReferenceId },
  });

  return payment;
}

/**
 * 3. Calculate Financial Summary for an Event (integer paise precision)
 */
export async function getEventFinancialSummary(eventId) {
  const event = memoryStore.events.find((e) => e.id === eventId);
  if (!event) {
    const err = new Error(`Event ${eventId} not found.`);
    err.statusCode = 404;
    throw err;
  }

  const collections = memoryStore.organizerPayments.filter((p) => p.event_id === eventId);
  const verifiedCollections = collections.filter((p) => p.status === "VERIFIED");
  const totalVerifiedCollectedPaise = verifiedCollections.reduce(
    (sum, p) => sum + (p.amount_paise || p.amount * 100),
    0
  );

  const shifts = memoryStore.shifts.filter(
    (s) => s.event_id === eventId && s.status !== "Cancelled"
  );
  const payouts = memoryStore.crewPayouts.filter((p) => p.event_id === eventId);

  let totalCrewPayoutBudgetPaise = 0;
  for (const shift of shifts) {
    totalCrewPayoutBudgetPaise += computeShiftPayoutPaise(
      shift.reporting,
      shift.end_time || shift.endTime || "05:00 PM",
      shift.duty
    );
  }

  const completedPayouts = payouts.filter((p) => p.status === "PAID");
  const totalCrewPaidPaise = completedPayouts.reduce(
    (sum, p) => sum + (p.amount_paise || p.amount * 100),
    0
  );

  const totalCrewPendingPaise = Math.max(0, totalCrewPayoutBudgetPaise - totalCrewPaidPaise);
  const remainingCollectionBalancePaise = totalVerifiedCollectedPaise - totalCrewPaidPaise;

  const organizer = memoryStore.users.find((u) => u.id === event.owner_id);

  return {
    eventId,
    eventTitle: event.title,
    eventDate: event.date,
    eventVenue: event.venue,
    organizerId: event.owner_id,
    organizerName: organizer?.name || "EasyEvent Organizer",
    organizerContact: organizer?.phone || "+91 98450 11223",
    organizerEmail: organizer?.email || "organizer@easyevent.in",
    registeredCrewCount: shifts.length,
    totalVerifiedCollected: Math.round(totalVerifiedCollectedPaise / 100),
    totalCrewPayoutBudget: Math.round(totalCrewPayoutBudgetPaise / 100),
    totalCrewPaid: Math.round(totalCrewPaidPaise / 100),
    totalCrewPending: Math.round(totalCrewPendingPaise / 100),
    remainingCollectionBalance: Math.round(remainingCollectionBalancePaise / 100),
    totalVerifiedCollectedPaise,
    totalCrewPayoutBudgetPaise,
    totalCrewPaidPaise,
    totalCrewPendingPaise,
    remainingCollectionBalancePaise,
    collectionsCount: collections.length,
    verifiedCollectionsCount: verifiedCollections.length,
    payoutsCount: payouts.length,
    completedPayoutsCount: completedPayouts.length,
  };
}

/**
 * 4. Aggregated Event-Wise Payment Table & Dashboard KPI Metrics
 */
export async function getEventWisePaymentOverview({
  search = "",
  status = "all",
  dateFrom,
  dateTo,
  page = 1,
  limit = 10,
} = {}) {
  const events = memoryStore.events || [];
  const overviewList = [];

  let grandTotalCollections = 0;
  let grandTotalVerifiedAmount = 0;
  let grandTotalRegisteredCrew = 0;
  let grandTotalCrewPayoutsCompleted = 0;
  let grandTotalPendingCrewPayouts = 0;

  for (const event of events) {
    const summary = await getEventFinancialSummary(event.id);
    const eventCollections = memoryStore.organizerPayments.filter(
      (p) => p.event_id === event.id
    );
    const allInitiatedTotal = eventCollections.reduce((s, p) => s + p.amount, 0);

    grandTotalCollections += allInitiatedTotal || summary.totalVerifiedCollected;
    grandTotalVerifiedAmount += summary.totalVerifiedCollected;
    grandTotalRegisteredCrew += summary.registeredCrewCount;
    grandTotalCrewPayoutsCompleted += summary.totalCrewPaid;
    grandTotalPendingCrewPayouts += summary.totalCrewPending;

    let collectionStatus = "UNPAID";
    if (
      summary.totalVerifiedCollected >= summary.totalCrewPayoutBudget &&
      (summary.totalCrewPayoutBudget > 0 || summary.totalVerifiedCollected > 0)
    ) {
      collectionStatus = "FULLY_COLLECTED";
    } else if (summary.totalVerifiedCollected > 0) {
      collectionStatus = "PARTIALLY_COLLECTED";
    }

    overviewList.push({
      ...summary,
      collectionStatus,
    });
  }

  let filtered = overviewList;
  if (search.trim()) {
    const q = search.toLowerCase().trim();
    filtered = filtered.filter(
      (r) =>
        r.eventTitle.toLowerCase().includes(q) ||
        r.eventVenue.toLowerCase().includes(q) ||
        r.organizerName.toLowerCase().includes(q) ||
        r.organizerContact.includes(q) ||
        r.eventId.toLowerCase().includes(q)
    );
  }

  if (status && status !== "all") {
    filtered = filtered.filter(
      (r) => r.collectionStatus.toLowerCase() === status.toLowerCase()
    );
  }

  if (dateFrom) {
    filtered = filtered.filter((r) => r.eventDate >= dateFrom);
  }
  if (dateTo) {
    filtered = filtered.filter((r) => r.eventDate <= dateTo);
  }

  filtered.sort((a, b) => b.eventDate.localeCompare(a.eventDate));

  const totalItems = filtered.length;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const pageSize = Math.max(1, parseInt(limit, 10) || 10);
  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const paginatedRows = filtered.slice((pageNum - 1) * pageSize, pageNum * pageSize);

  return {
    kpis: {
      totalEvents: events.length,
      totalOrganizerCollections: grandTotalCollections,
      totalVerifiedAmountCollected: grandTotalVerifiedAmount,
      totalRegisteredCrewMembers: grandTotalRegisteredCrew,
      totalCrewPayoutsCompleted: grandTotalCrewPayoutsCompleted,
      totalPendingCrewPayouts: grandTotalPendingCrewPayouts,
    },
    pagination: {
      page: pageNum,
      limit: pageSize,
      totalItems,
      totalPages,
    },
    events: paginatedRows,
  };
}

/**
 * 5. Fetch Full Event Payment Details: Collections + Crew Member Payouts
 */
export async function getEventCrewPayoutDetails(eventId) {
  const event = memoryStore.events.find((e) => e.id === eventId);
  if (!event) {
    const err = new Error(`Event ${eventId} not found.`);
    err.statusCode = 404;
    throw err;
  }

  const shifts = memoryStore.shifts.filter((s) => s.event_id === eventId);
  const crewDetails = [];

  for (const shift of shifts) {
    const worker = memoryStore.users.find((u) => u.id === shift.worker_id);
    const existingPayout = memoryStore.crewPayouts.find(
      (p) => p.registration_id === shift.id
    );

    const hours = parseShiftHours(
      shift.reporting,
      shift.end_time || shift.endTime || "05:00 PM"
    );
    const rate = getDutyHourlyRate(shift.duty);
    const computedPaise = computeShiftPayoutPaise(
      shift.reporting,
      shift.end_time || shift.endTime || "05:00 PM",
      shift.duty
    );
    const individualAmount = existingPayout
      ? existingPayout.amount
      : Math.round(computedPaise / 100);

    const workerPhone = worker?.phone || "";
    const upiId = workerPhone ? `${workerPhone.replace(/\D/g, "")}@upi` : "worker@upi";

    let payoutStatus = existingPayout ? existingPayout.status : "PENDING";
    if (shift.status === "Cancelled" || shift.status === "Did Not Attend") {
      payoutStatus = "NOT_ELIGIBLE";
    }

    crewDetails.push({
      payoutId: existingPayout?.id || null,
      registrationId: shift.id,
      shiftId: shift.id,
      crewUserId: worker?.id || shift.worker_id,
      crewName: worker?.name || "Crew Member",
      crewContact: workerPhone || "N/A",
      crewEmail: worker?.email || "crew@easyevent.in",
      upiId,
      duty: shift.duty,
      hoursWorked: hours,
      hourlyRate: rate,
      shiftDate: shift.date,
      reportingTime: shift.reporting,
      endTime: shift.end_time || shift.endTime || "05:00 PM",
      attended: shift.attended,
      shiftStatus: shift.status,
      individualPayoutAmount: individualAmount,
      payoutStatus,
      paymentMethod: existingPayout?.payment_method || "UPI",
      paymentReference: existingPayout?.payment_reference || null,
      paidAt: existingPayout?.paid_at || null,
      confirmedByAdminId: existingPayout?.confirmed_by_admin_id || null,
    });
  }

  return crewDetails;
}

export async function getEventCollections(eventId) {
  return memoryStore.organizerPayments.filter((p) => p.event_id === eventId);
}

export async function getOrganizerOwnPayments(organizerId) {
  return memoryStore.organizerPayments.filter((p) => p.organizer_id === organizerId);
}

/**
 * 6. Confirm / Record Individual Crew Payout (Admin Action with Mandatory Reference Number)
 */
export async function confirmCrewPayout({
  registrationId,
  amount,
  paymentMethod = "UPI",
  paymentReference,
  adminId,
  notes = "",
}) {
  if (!paymentReference || !paymentReference.trim()) {
    throw new Error("Payment reference number / UTR is strictly required to confirm a payout.");
  }

  const shift = memoryStore.shifts.find((s) => s.id === registrationId);
  if (!shift) {
    const err = new Error(`Crew registration shift ${registrationId} not found.`);
    err.statusCode = 404;
    throw err;
  }

  if (shift.status === "Cancelled" || shift.status === "Did Not Attend") {
    const err = new Error(`Cannot pay a shift marked as "${shift.status}".`);
    err.statusCode = 400;
    throw err;
  }

  const worker = memoryStore.users.find((u) => u.id === shift.worker_id);
  const payoutAmount = Math.round(Number(amount));
  if (!Number.isInteger(payoutAmount) || payoutAmount <= 0) {
    throw new Error("Payout amount must be a positive integer.");
  }
  const payoutAmountPaise = payoutAmount * 100;

  const cleanRef = paymentReference.trim();
  const duplicateRef = memoryStore.crewPayouts.find(
    (p) =>
      p.registration_id !== registrationId &&
      p.status === "PAID" &&
      p.payment_reference === cleanRef
  );
  if (duplicateRef) {
    const err = new Error(`UTR / reference ${cleanRef} has already been used for another payout.`);
    err.statusCode = 409;
    throw err;
  }

  const workerPhone = worker?.phone || "";
  const upiId = workerPhone ? `${workerPhone.replace(/\D/g, "")}@upi` : "worker@upi";
  const paidAt = new Date().toISOString();

  let payoutRecord = memoryStore.crewPayouts.find((p) => p.registration_id === registrationId);
  if (payoutRecord && payoutRecord.status === "PAID") {
    return payoutRecord;
  }

  const previousStatus = payoutRecord?.status || "PENDING";

  if (payoutRecord) {
    payoutRecord.amount = payoutAmount;
    payoutRecord.amount_paise = payoutAmountPaise;
    payoutRecord.payment_method = paymentMethod;
    payoutRecord.payment_reference = cleanRef;
    payoutRecord.status = "PAID";
    payoutRecord.confirmed_by_admin_id = adminId;
    payoutRecord.paid_at = paidAt;
    payoutRecord.updated_at = paidAt;
  } else {
    payoutRecord = {
      id: `payout-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      crew_user_id: shift.worker_id,
      event_id: shift.event_id,
      registration_id: registrationId,
      amount: payoutAmount,
      amount_paise: payoutAmountPaise,
      currency: "INR",
      payment_method: paymentMethod,
      upi_id: upiId,
      provider_transaction_id: `PAYOUT-TXN-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
      payment_reference: cleanRef,
      status: "PAID",
      confirmed_by_admin_id: adminId,
      paid_at: paidAt,
      created_at: paidAt,
      updated_at: paidAt,
    };
    memoryStore.crewPayouts.unshift(payoutRecord);
  }

  shift.status = "Completed";
  shift.attended = true;
  shift.payment_delayed = false;
  shift.payout_status = "Credited";

  if (isSupabaseConfigured) {
    try {
      const { amount_paise: _paise, ...supabaseRow } = payoutRecord;
      await supabase.from("crew_payouts").upsert(supabaseRow, { onConflict: "registration_id" });
      await supabase
        .from("shifts")
        .update({ status: "Completed", payment_delayed: false, payout_status: "Credited" })
        .eq("id", shift.id);
    } catch (err) {
      logger.warn("Failed to save crew payout to Supabase", { error: err?.message });
    }
  }

  await logPaymentAudit({
    transactionType: "CREW_PAYOUT",
    transactionId: payoutRecord.id,
    previousStatus,
    newStatus: "PAID",
    changedBy: adminId,
    changeSource: "MANUAL_ADMIN",
    metadata: {
      paymentReference: cleanRef,
      amount: payoutAmount,
      amountPaise: payoutAmountPaise,
      registrationId,
      workerId: shift.worker_id,
      notes,
    },
  });

  if (worker) {
    await createPaymentNotification({
      userId: worker.id,
      eventId: shift.event_id,
      notificationType: "CREW_PAYOUT_COMPLETED",
      title: "Shift Payout Credited! 💸",
      message: `₹${payoutAmount.toLocaleString("en-IN")} has been paid for "${shift.title}". Reference: ${cleanRef}.`,
      metadata: { payoutId: payoutRecord.id, amount: payoutAmount, reference: cleanRef },
    });
  }

  return payoutRecord;
}

export function getUserNotifications(userId) {
  return memoryStore.paymentNotifications
    .filter((n) => n.user_id === userId)
    .slice(0, 50);
}

export function markNotificationRead(userId, notificationId) {
  const n = memoryStore.paymentNotifications.find(
    (item) => item.id === notificationId && item.user_id === userId
  );
  if (n) {
    n.is_read = true;
    saveCompressedStore();
  }
  return n || null;
}

export function getWorkerPayoutHistory(workerId) {
  return memoryStore.crewPayouts.filter((p) => p.crew_user_id === workerId);
}
