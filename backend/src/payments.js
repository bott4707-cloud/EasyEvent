import crypto from "node:crypto";
import { memoryStore, supabase, isSupabaseConfigured, saveCompressedStore } from "./db.js";
import { computeShiftPayoutPaise } from "./constants/duties.js";
import {
  DEFAULT_COMMISSION_BPS,
  calculateCollectionBreakdown,
  formatPaiseINR,
} from "./finance/calculator.js";
import { getPaymentProvider, verifyHmacSha256Signature } from "./finance/providerAdapter.js";
import { ENV } from "./config/env.js";
import { logger } from "./utils/logger.js";
import {
  encryptField,
  decryptField,
  sanitizeDestinationForClient,
} from "./utils/cryptoVault.js";
import { emitRolePhoneNotification } from "./notifications.js";

if (!memoryStore.organizerPayments) memoryStore.organizerPayments = [];
if (!memoryStore.crewPayouts) memoryStore.crewPayouts = [];
if (!memoryStore.paymentAllocations) memoryStore.paymentAllocations = [];
if (!memoryStore.workerDestinations) memoryStore.workerDestinations = [];
if (!memoryStore.webhookEvents) memoryStore.webhookEvents = [];
if (!memoryStore.paymentJobs) memoryStore.paymentJobs = [];
if (!memoryStore.ledgerEntries) memoryStore.ledgerEntries = [];
if (!memoryStore.paymentAuditLogs) memoryStore.paymentAuditLogs = [];
if (!memoryStore.paymentNotifications) memoryStore.paymentNotifications = [];

function generateTxnId(prefix = "TXN") {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

function getShiftAgreedWagePaise(shift, event = null) {
  if (Number(shift?.agreed_wage_paise) > 0) {
    return Math.trunc(Number(shift.agreed_wage_paise));
  }
  if (Number(event?.default_crew_rate_paise) > 0) {
    return Math.trunc(Number(event.default_crew_rate_paise));
  }
  return computeShiftPayoutPaise(
    shift?.reporting || "09:00 AM",
    shift?.end_time || shift?.endTime || "05:00 PM",
    shift?.duty || event?.duty || ""
  );
}

async function recordLedgerEntry({
  entryType,
  eventId = null,
  referenceId,
  amountPaise,
  direction,
  metadata = {},
}) {
  const entry = {
    id: `led-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
    entry_type: entryType,
    event_id: eventId,
    reference_id: referenceId,
    amount_paise: Math.max(0, Math.trunc(Number(amountPaise) || 0)),
    direction,
    currency: "INR",
    metadata,
    created_at: new Date().toISOString(),
  };
  memoryStore.ledgerEntries.unshift(entry);
  saveCompressedStore();
  if (isSupabaseConfigured) {
    try {
      await supabase.from("financial_ledger_entries").insert(entry);
    } catch {
      // Non-fatal fallback
    }
  }
  return entry;
}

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

export async function createPaymentNotification({
  userId,
  eventId,
  notificationType,
  title,
  message,
  metadata = {},
}) {
  return emitRolePhoneNotification({
    userId,
    eventId,
    notificationType,
    title,
    message,
    metadata,
  });
}

export function verifyWebhookSignature(rawBodyString, signatureHeader) {
  if (!signatureHeader) {
    return !ENV.IS_PRODUCTION;
  }
  return verifyHmacSha256Signature(rawBodyString, signatureHeader, ENV.PAYMENT_WEBHOOK_SECRET);
}

/**
 * Confirm selected crew applicants in a batch and create a server-calculated collection order.
 * Never trusts client-supplied amounts.
 */
export async function confirmEventAssignmentsAndCreateOrder({
  organizerId,
  eventId,
  shiftIds = [],
  paymentMethod = "UPI_QR",
}) {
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

  if (organizer.role !== "admin" && event.owner_id && event.owner_id !== organizerId) {
    const err = new Error("Forbidden: You can only confirm assignments for your own events.");
    err.statusCode = 403;
    throw err;
  }

  const uniqueShiftIds = Array.from(new Set(shiftIds.filter(Boolean)));
  if (uniqueShiftIds.length === 0) {
    const err = new Error("Select at least one crew applicant to confirm.");
    err.statusCode = 422;
    throw err;
  }

  const selectedShifts = [];
  for (const sid of uniqueShiftIds) {
    const shift = memoryStore.shifts.find((s) => s.id === sid && s.event_id === eventId);
    if (!shift) {
      const err = new Error(`Shift ${sid} does not belong to event ${eventId}.`);
      err.statusCode = 404;
      throw err;
    }
    if (shift.status === "Cancelled" || shift.status === "Did Not Attend") {
      const err = new Error(`Shift ${sid} is ${shift.status} and cannot be confirmed.`);
      err.statusCode = 400;
      throw err;
    }
    if (shift.funding_status === "FUNDED") {
      const err = new Error(`Shift ${sid} is already funded and confirmed.`);
      err.statusCode = 409;
      throw err;
    }
    selectedShifts.push(shift);
  }

  const commissionBps = Number(event.commission_bps_snapshot) || DEFAULT_COMMISSION_BPS;
  const wagesPaise = selectedShifts.map((s) => getShiftAgreedWagePaise(s, event));
  const breakdown = calculateCollectionBreakdown({
    wagesPaise,
    commissionBps,
  });

  // Idempotency key deterministic over sorted shiftIds + amount
  const sortedKeyPart = uniqueShiftIds.slice().sort().join(",");
  const idempotencyKey = crypto
    .createHash("sha256")
    .update(`collect:${organizerId}:${eventId}:${sortedKeyPart}:${breakdown.collectionAmountPaise}`)
    .digest("hex");

  const existingOrder = memoryStore.organizerPayments.find(
    (p) => p.idempotency_key === idempotencyKey && p.status === "PENDING"
  );
  if (existingOrder) {
    return {
      payment: existingOrder,
      breakdown,
      allocations: memoryStore.paymentAllocations.filter(
        (a) => a.organizer_payment_id === existingOrder.id
      ),
    };
  }

  const provider = getPaymentProvider();
  const orderResult = await provider.createCollectionOrder({
    amountPaise: breakdown.collectionAmountPaise,
    currency: "INR",
    receipt: `rcpt_${eventId}_${Date.now()}`,
    eventId,
    organizerId,
    idempotencyKey,
  });

  const nowIso = new Date().toISOString();
  const paymentRecord = {
    id: `org-pay-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
    organizer_id: organizerId,
    event_id: eventId,
    provider_transaction_id: orderResult.providerTransactionId,
    provider_order_id: orderResult.providerOrderId,
    provider_payment_id: null,
    provider_reference_id: null,
    idempotency_key: idempotencyKey,
    amount: Math.round(breakdown.collectionAmountPaise / 100),
    amount_paise: breakdown.collectionAmountPaise,
    amount_paise_exact: breakdown.collectionAmountPaise,
    crew_subtotal_paise: breakdown.crewSubtotalPaise,
    platform_fee_paise: breakdown.platformFeePaise,
    provider_fee_paise: breakdown.providerFeePaise,
    tax_paise: breakdown.taxPaise,
    commission_bps_snapshot: commissionBps,
    currency: "INR",
    payment_method: paymentMethod,
    qr_payload: orderResult.qrPayload,
    status: "PENDING",
    metadata: {
      eventTitle: event.title,
      organizerName: organizer.name,
      organizerEmail: organizer.email,
      confirmedCrewCount: selectedShifts.length,
      shiftIds: uniqueShiftIds,
      breakdown,
    },
    verified_at: null,
    failed_at: null,
    refunded_at: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  memoryStore.organizerPayments.unshift(paymentRecord);

  const allocations = [];
  for (let i = 0; i < selectedShifts.length; i++) {
    const s = selectedShifts[i];
    const wagePaise = wagesPaise[i];
    s.agreed_wage_paise = wagePaise;
    s.assignment_status = "SELECTED";
    s.funding_status = "AWAITING_FUNDING";

    const alloc = {
      id: `alloc-${Date.now()}-${i}-${crypto.randomBytes(2).toString("hex")}`,
      organizer_payment_id: paymentRecord.id,
      event_id: eventId,
      shift_id: s.id,
      agreed_wage_paise: wagePaise,
      platform_fee_paise: Math.round((wagePaise * commissionBps) / 10000),
      allocation_status: "AWAITING_FUNDING",
      created_at: nowIso,
      updated_at: nowIso,
    };
    memoryStore.paymentAllocations.push(alloc);
    allocations.push(alloc);
  }

  saveCompressedStore();

  if (isSupabaseConfigured) {
    try {
      const { amount_paise_exact: _ex, ...row } = paymentRecord;
      await supabase.from("organizer_payments").insert(row);
      if (allocations.length > 0) {
        await supabase.from("organizer_payment_allocations").insert(allocations);
      }
    } catch (err) {
      logger.warn("Supabase collection allocation sync warning", { error: err?.message });
    }
  }

  await logPaymentAudit({
    transactionType: "ORGANIZER_COLLECTION",
    transactionId: paymentRecord.id,
    previousStatus: null,
    newStatus: "PENDING",
    changedBy: organizerId,
    changeSource: "API",
    metadata: {
      eventId,
      shiftCount: selectedShifts.length,
      crewSubtotalPaise: breakdown.crewSubtotalPaise,
      platformFeePaise: breakdown.platformFeePaise,
      collectionAmountPaise: breakdown.collectionAmountPaise,
    },
  });

  return { payment: paymentRecord, breakdown, allocations };
}

/**
 * Legacy-compatible initiate endpoint: if shiftIds are supplied, delegates to strict server breakdown;
 * otherwise preserves existing event-level initiation behavior.
 */
export async function initiateOrganizerPayment({
  organizerId,
  eventId,
  shiftIds = null,
  amount,
  paymentMethod = "UPI_QR",
  metadata = {},
}) {
  if (Array.isArray(shiftIds) && shiftIds.length > 0) {
    const res = await confirmEventAssignmentsAndCreateOrder({
      organizerId,
      eventId,
      shiftIds,
      paymentMethod,
    });
    return res.payment;
  }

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

  if (organizer.role !== "admin" && event.owner_id && event.owner_id !== organizerId) {
    const err = new Error("Forbidden: Organizers can only pay collections for their own events.");
    err.statusCode = 403;
    throw err;
  }

  // If no shiftIds and no explicit legacy test amount, compute from unfunded selected/pending shifts
  const unfundedShifts = memoryStore.shifts.filter(
    (s) =>
      s.event_id === eventId &&
      s.status !== "Cancelled" &&
      s.status !== "Did Not Attend" &&
      s.funding_status !== "FUNDED"
  );
  if (!amount && unfundedShifts.length > 0) {
    const res = await confirmEventAssignmentsAndCreateOrder({
      organizerId,
      eventId,
      shiftIds: unfundedShifts.map((s) => s.id),
      paymentMethod,
    });
    return res.payment;
  }

  const cleanAmount = Math.round(Number(amount));
  if (!Number.isInteger(cleanAmount) || cleanAmount <= 0) {
    const err = new Error("No eligible unfunded crew assignments selected for collection.");
    err.statusCode = 422;
    throw err;
  }
  const amountPaise = cleanAmount * 100;

  const existingPending = memoryStore.organizerPayments.find(
    (p) =>
      p.organizer_id === organizerId &&
      p.event_id === eventId &&
      p.amount_paise === amountPaise &&
      p.status === "PENDING"
  );
  if (existingPending) {
    return existingPending;
  }

  const idempotencyKey = `legacy-${organizerId}-${eventId}-${amountPaise}-${Date.now()}`;
  const provider = getPaymentProvider();
  const orderResult = await provider.createCollectionOrder({
    amountPaise,
    currency: "INR",
    receipt: `rcpt_${eventId}_${Date.now()}`,
    eventId,
    organizerId,
    idempotencyKey,
  });

  const nowIso = new Date().toISOString();
  const paymentRecord = {
    id: `org-pay-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
    organizer_id: organizerId,
    event_id: eventId,
    provider_transaction_id: orderResult.providerTransactionId,
    provider_order_id: orderResult.providerOrderId,
    provider_payment_id: null,
    provider_reference_id: null,
    idempotency_key: idempotencyKey,
    amount: cleanAmount,
    amount_paise: amountPaise,
    amount_paise_exact: amountPaise,
    crew_subtotal_paise: amountPaise,
    platform_fee_paise: 0,
    provider_fee_paise: 0,
    tax_paise: 0,
    commission_bps_snapshot: Number(event.commission_bps_snapshot) || DEFAULT_COMMISSION_BPS,
    currency: "INR",
    payment_method: paymentMethod,
    qr_payload: orderResult.qrPayload,
    status: "PENDING",
    metadata: {
      ...metadata,
      eventTitle: event.title,
      organizerName: organizer.name,
      organizerEmail: organizer.email,
    },
    verified_at: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  memoryStore.organizerPayments.unshift(paymentRecord);
  saveCompressedStore();

  await logPaymentAudit({
    transactionType: "ORGANIZER_COLLECTION",
    transactionId: paymentRecord.id,
    previousStatus: null,
    newStatus: "PENDING",
    changedBy: organizerId,
    changeSource: "API",
    metadata: { txnId: paymentRecord.provider_transaction_id, amountPaise, eventId },
  });

  return paymentRecord;
}

/**
 * Verify Organizer Payment & atomically fund linked crew allocations + confirm shifts.
 */
export async function verifyOrganizerPayment({
  paymentId,
  providerReferenceId,
  providerPaymentId = null,
  providerFeePaise = 0,
  adminId = null,
  changeSource = "WEBHOOK",
  notes = "",
  expectedAmount,
  expectedAmountPaise,
}) {
  const payment = memoryStore.organizerPayments.find(
    (p) =>
      p.id === paymentId ||
      p.provider_transaction_id === paymentId ||
      (p.provider_order_id && p.provider_order_id === paymentId)
  );

  if (!payment) {
    const err = new Error(`Organizer payment ${paymentId} not found.`);
    err.statusCode = 404;
    throw err;
  }

  const storedPaise = Number(payment.amount_paise_exact || payment.amount_paise || payment.amount * 100);
  if (expectedAmountPaise !== undefined && Number(expectedAmountPaise) !== storedPaise) {
    const err = new Error("Amount mismatch (paise) detected during payment verification.");
    err.statusCode = 422;
    throw err;
  }
  if (expectedAmount !== undefined && Math.round(Number(expectedAmount) * 100) !== storedPaise) {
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
  if (providerPaymentId) payment.provider_payment_id = providerPaymentId;
  if (providerFeePaise > 0) payment.provider_fee_paise = Math.trunc(Number(providerFeePaise));
  payment.verified_at = verifiedAt;
  payment.updated_at = verifiedAt;
  if (notes || adminId) {
    payment.metadata = {
      ...(payment.metadata || {}),
      ...(notes ? { verificationNotes: notes } : {}),
      ...(adminId ? { confirmedBy: adminId } : {}),
    };
  }

  // Mark allocations FUNDED and confirm linked crew assignments
  const linkedAllocs = memoryStore.paymentAllocations.filter(
    (a) => a.organizer_payment_id === payment.id
  );
  const fundedWorkers = [];
  for (const alloc of linkedAllocs) {
    alloc.allocation_status = "FUNDED";
    alloc.updated_at = verifiedAt;
    const shift = memoryStore.shifts.find((s) => s.id === alloc.shift_id);
    if (shift && shift.status !== "Cancelled") {
      shift.assignment_status = "CONFIRMED";
      shift.funding_status = "FUNDED";
      shift.confirmed_at = shift.confirmed_at || verifiedAt;
      shift.funded_at = verifiedAt;
      if (shift.status === "Assigned") {
        shift.status = "Accepted";
      }
      fundedWorkers.push(shift);
    }
  }

  // Record ledger entries for gross collection, crew wage liability, commission revenue & fees
  await recordLedgerEntry({
    entryType: "COLLECTION_GROSS",
    eventId: payment.event_id,
    referenceId: payment.id,
    amountPaise: storedPaise,
    direction: "CREDIT",
    metadata: { utrRef, changeSource },
  });
  if (Number(payment.crew_subtotal_paise) > 0) {
    await recordLedgerEntry({
      entryType: "CREW_LIABILITY",
      eventId: payment.event_id,
      referenceId: payment.id,
      amountPaise: payment.crew_subtotal_paise,
      direction: "CREDIT",
    });
  }
  if (Number(payment.platform_fee_paise) > 0) {
    await recordLedgerEntry({
      entryType: "COMMISSION_REVENUE",
      eventId: payment.event_id,
      referenceId: payment.id,
      amountPaise: payment.platform_fee_paise,
      direction: "CREDIT",
      metadata: { commissionBps: payment.commission_bps_snapshot },
    });
  }
  if (Number(payment.provider_fee_paise) > 0) {
    await recordLedgerEntry({
      entryType: "PROVIDER_FEE",
      eventId: payment.event_id,
      referenceId: payment.id,
      amountPaise: payment.provider_fee_paise,
      direction: "DEBIT",
    });
  }

  saveCompressedStore();

  await logPaymentAudit({
    transactionType: "ORGANIZER_COLLECTION",
    transactionId: payment.id,
    previousStatus,
    newStatus: "VERIFIED",
    changedBy: adminId || null,
    changeSource,
    metadata: {
      utrRef,
      amountPaise: storedPaise,
      eventId: payment.event_id,
      fundedShifts: fundedWorkers.length,
    },
  });

  await createPaymentNotification({
    userId: payment.organizer_id,
    eventId: payment.event_id,
    notificationType: "ORGANIZER_PAYMENT_VERIFIED",
    title: "Collection Verified & Crew Confirmed ✓",
    message: `Payment of ${formatPaiseINR(storedPaise)} verified (${utrRef}). ${fundedWorkers.length} crew assignment(s) confirmed & funded.`,
    metadata: { paymentId: payment.id, amountPaise: storedPaise, utr: utrRef },
  });

  for (const s of fundedWorkers) {
    if (s.worker_id) {
      await createPaymentNotification({
        userId: s.worker_id,
        eventId: s.event_id,
        notificationType: "SHIFT_CONFIRMED_FUNDED",
        title: "Shift Confirmed & Funded! ✓",
        message: `Your assignment for "${s.title}" (${formatPaiseINR(
          getShiftAgreedWagePaise(s)
        )}) is confirmed and funded.`,
        metadata: { shiftId: s.id, route: "/worker" },
      });
    }
  }

  return payment;
}

/**
 * Process collection webhook with idempotent duplicate-event protection.
 */
export async function processPaymentWebhook({
  webhookEventId,
  transactionId,
  providerOrderId,
  providerPaymentId,
  providerReferenceId,
  status,
  amount,
  amountPaise,
  providerFeePaise = 0,
}) {
  const dedupeId =
    webhookEventId || `col:${providerOrderId || transactionId}:${status}:${providerReferenceId || ""}`;
  const alreadyProcessed = memoryStore.webhookEvents.find(
    (w) => w.event_id === dedupeId && w.status === "PROCESSED"
  );
  if (alreadyProcessed) {
    const existingPayment = memoryStore.organizerPayments.find(
      (p) =>
        p.provider_transaction_id === transactionId ||
        p.id === transactionId ||
        (providerOrderId && p.provider_order_id === providerOrderId)
    );
    return { deduplicated: true, payment: existingPayment };
  }

  const payment = memoryStore.organizerPayments.find(
    (p) =>
      p.provider_transaction_id === transactionId ||
      p.id === transactionId ||
      (providerOrderId && p.provider_order_id === providerOrderId)
  );
  if (!payment) {
    const err = new Error(`Payment transaction ${transactionId} not found.`);
    err.statusCode = 404;
    throw err;
  }

  let updatedPayment = payment;
  if (status === "VERIFIED") {
    updatedPayment = await verifyOrganizerPayment({
      paymentId: payment.id,
      providerReferenceId,
      providerPaymentId,
      providerFeePaise,
      changeSource: "WEBHOOK",
      expectedAmount: amount,
      expectedAmountPaise: amountPaise,
    });
  } else {
    const previousStatus = payment.status;
    if (previousStatus === "VERIFIED" && status !== "REFUNDED") {
      return { deduplicated: false, payment };
    }
    payment.status = status;
    payment.updated_at = new Date().toISOString();
    if (status === "FAILED") payment.failed_at = payment.updated_at;
    if (status === "REFUNDED") {
      payment.refunded_at = payment.updated_at;
      const allocs = memoryStore.paymentAllocations.filter(
        (a) => a.organizer_payment_id === payment.id
      );
      for (const a of allocs) {
        a.allocation_status = "REFUNDED";
        const s = memoryStore.shifts.find((sh) => sh.id === a.shift_id);
        if (s) s.funding_status = "REFUNDED";
      }
      await recordLedgerEntry({
        entryType: "REFUND",
        eventId: payment.event_id,
        referenceId: payment.id,
        amountPaise: payment.amount_paise_exact || payment.amount_paise || payment.amount * 100,
        direction: "DEBIT",
      });
    }
    if (providerReferenceId) payment.provider_reference_id = providerReferenceId;
    saveCompressedStore();

    await logPaymentAudit({
      transactionType: "ORGANIZER_COLLECTION",
      transactionId: payment.id,
      previousStatus,
      newStatus: status,
      changedBy: null,
      changeSource: "WEBHOOK",
      metadata: { transactionId, providerReferenceId },
    });
  }

  memoryStore.webhookEvents.unshift({
    id: `wh-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
    provider: "payment_gateway",
    event_id: dedupeId,
    event_type: `collection.${status.toLowerCase()}`,
    payload: { transactionId, providerOrderId, status },
    status: "PROCESSED",
    processed_at: new Date().toISOString(),
  });
  saveCompressedStore();

  return { deduplicated: false, payment: updatedPayment };
}

/**
 * Worker Verified Payout Destinations (UPI or Bank Account — never synthetic mobile@upi)
 */
export async function upsertWorkerPayoutDestination({
  workerId,
  destinationType,
  accountHolderName,
  upiVpa,
  bankAccountNumber,
  bankIfsc,
  isDefault = true,
}) {
  const provider = getPaymentProvider();
  const check = await provider.verifyBeneficiaryDestination({
    workerId,
    destinationType,
    upiVpa,
    bankAccountNumber,
    bankIfsc,
    accountHolderName,
  });

  if (!check.verified) {
    const err = new Error(check.reason || "Could not verify payout destination.");
    err.statusCode = 422;
    throw err;
  }

  const nowIso = new Date().toISOString();
  if (isDefault) {
    for (const d of memoryStore.workerDestinations) {
      if (d.worker_id === workerId) d.is_default = false;
    }
  }

  const dest = {
    id: `dest-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
    worker_id: workerId,
    destination_type: destinationType,
    account_holder_name: accountHolderName.trim(),
    upi_vpa: destinationType === "UPI" ? encryptField(String(upiVpa).trim().toLowerCase()) : null,
    bank_account_last4: check.bankAccountLast4 || null,
    bank_ifsc: check.bankIfsc ? encryptField(check.bankIfsc) : null,
    masked_label: check.maskedLabel,
    provider_beneficiary_id: check.providerBeneficiaryId,
    verification_status: "VERIFIED",
    is_default: Boolean(isDefault),
    verified_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso,
  };

  memoryStore.workerDestinations.unshift(dest);
  saveCompressedStore();

  if (isSupabaseConfigured) {
    try {
      await supabase.from("worker_payout_destinations").insert(dest);
    } catch {
      // Non-fatal
    }
  }

  return sanitizeDestinationForClient(dest);
}

export function getWorkerPayoutDestinations(workerId) {
  return memoryStore.workerDestinations
    .filter((d) => d.worker_id === workerId)
    .map(sanitizeDestinationForClient);
}

export function getDefaultVerifiedDestination(workerId) {
  const list = memoryStore.workerDestinations.filter(
    (d) => d.worker_id === workerId && d.verification_status === "VERIFIED"
  );
  const raw = list.find((d) => d.is_default) || list[0] || null;
  if (!raw) return null;
  return {
    ...raw,
    upi_vpa: raw.upi_vpa ? decryptField(raw.upi_vpa) : null,
    bank_ifsc: raw.bank_ifsc ? decryptField(raw.bank_ifsc) : null,
  };
}

/**
 * Trigger automated payout via provider after attendance verification & shift completion.
 * Never marks PAID without authoritative provider webhook/confirmation.
 */
export async function triggerAutomatedPayoutForShift(shiftId, { actorId = null } = {}) {
  const shift = memoryStore.shifts.find((s) => s.id === shiftId);
  if (!shift) {
    const err = new Error(`Shift ${shiftId} not found.`);
    err.statusCode = 404;
    throw err;
  }

  if (shift.status === "Cancelled" || shift.status === "Did Not Attend" || shift.attended === false) {
    const err = new Error(`Shift ${shiftId} is not eligible for payout (${shift.status}).`);
    err.statusCode = 400;
    throw err;
  }

  if (shift.funding_status !== "FUNDED") {
    return {
      triggered: false,
      reason: "UNFUNDED_ASSIGNMENT",
      message: "Assignment is not funded yet; awaiting verified organizer collection.",
    };
  }

  let payout = memoryStore.crewPayouts.find((p) => p.registration_id === shift.id);
  if (payout && (payout.status === "PAID" || payout.status === "PROCESSING")) {
    return { triggered: false, deduplicated: true, payout };
  }

  const agreedPaise = getShiftAgreedWagePaise(shift);
  const destination = getDefaultVerifiedDestination(shift.worker_id);
  const nowIso = new Date().toISOString();

  if (!destination) {
    if (!payout) {
      payout = {
        id: `payout-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
        crew_user_id: shift.worker_id,
        event_id: shift.event_id,
        registration_id: shift.id,
        destination_id: null,
        amount: Math.round(agreedPaise / 100),
        amount_paise: agreedPaise,
        currency: "INR",
        payment_method: "UPI",
        upi_id: null,
        provider_transaction_id: null,
        provider_payout_id: null,
        idempotency_key: null,
        payment_reference: null,
        status: "FAILED",
        attempt_count: 0,
        failure_code: "MISSING_VERIFIED_DESTINATION",
        failure_message: "Worker has no verified UPI or bank payout destination.",
        eligible_at: nowIso,
        created_at: nowIso,
        updated_at: nowIso,
      };
      memoryStore.crewPayouts.unshift(payout);
    } else {
      payout.status = "FAILED";
      payout.failure_code = "MISSING_VERIFIED_DESTINATION";
      payout.failure_message = "Worker has no verified UPI or bank payout destination.";
      payout.updated_at = nowIso;
    }
    shift.payout_status = "FAILED";
    saveCompressedStore();
    return { triggered: false, reason: "MISSING_VERIFIED_DESTINATION", payout };
  }

  const nextAttempt = (payout?.attempt_count || 0) + 1;
  const idempotencyKey = `payout:${shift.id}:attempt:${nextAttempt}`;

  if (!payout) {
    payout = {
      id: `payout-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      crew_user_id: shift.worker_id,
      event_id: shift.event_id,
      registration_id: shift.id,
      destination_id: destination.id,
      amount: Math.round(agreedPaise / 100),
      amount_paise: agreedPaise,
      currency: "INR",
      payment_method: destination.destination_type === "BANK_ACCOUNT" ? "BANK_TRANSFER" : "UPI",
      upi_id: destination.masked_label,
      provider_transaction_id: generateTxnId("PAYOUT"),
      provider_payout_id: null,
      idempotency_key: idempotencyKey,
      payment_reference: null,
      status: "PENDING",
      attempt_count: nextAttempt,
      failure_code: null,
      failure_message: null,
      eligible_at: nowIso,
      created_at: nowIso,
      updated_at: nowIso,
    };
    memoryStore.crewPayouts.unshift(payout);
  } else {
    payout.destination_id = destination.id;
    payout.upi_id = destination.masked_label;
    payout.payment_method =
      destination.destination_type === "BANK_ACCOUNT" ? "BANK_TRANSFER" : "UPI";
    payout.attempt_count = nextAttempt;
    payout.idempotency_key = idempotencyKey;
    payout.failure_code = null;
    payout.failure_message = null;
    payout.updated_at = nowIso;
  }

  // Durable job outbox entry (deduplicated by idempotencyKey)
  if (!memoryStore.paymentJobs.some((j) => j.idempotency_key === idempotencyKey)) {
    memoryStore.paymentJobs.unshift({
      id: `job-${Date.now()}-${crypto.randomBytes(2).toString("hex")}`,
      job_type: "SUBMIT_PAYOUT",
      reference_id: payout.id,
      idempotency_key: idempotencyKey,
      status: "PROCESSING",
      attempts: 1,
      last_error: null,
      next_run_at: nowIso,
      created_at: nowIso,
      updated_at: nowIso,
    });
  }

  const provider = getPaymentProvider();
  const transferRes = await provider.submitPayoutTransfer({
    payoutId: payout.id,
    amountPaise: agreedPaise,
    destination,
    idempotencyKey,
  });

  if (transferRes.accepted) {
    payout.status = "PROCESSING";
    payout.provider_payout_id = transferRes.providerPayoutId;
    shift.payout_status = "PROCESSING";
  } else {
    payout.status = "FAILED";
    payout.failure_code = transferRes.failureCode || "PROVIDER_REJECTED";
    payout.failure_message = transferRes.failureMessage || "Transfer rejected by provider.";
    shift.payout_status = "FAILED";
  }
  payout.updated_at = new Date().toISOString();
  saveCompressedStore();

  await logPaymentAudit({
    transactionType: "CREW_PAYOUT",
    transactionId: payout.id,
    previousStatus: "PENDING",
    newStatus: payout.status,
    changedBy: actorId,
    changeSource: "SYSTEM",
    metadata: {
      shiftId: shift.id,
      amountPaise: agreedPaise,
      destination: destination.masked_label,
      providerPayoutId: payout.provider_payout_id,
      failureCode: payout.failure_code,
    },
  });

  return { triggered: transferRes.accepted, payout };
}

/**
 * Authoritative Payout Webhook (only this or verified provider confirmation marks PAID).
 */
export async function processPayoutWebhook({
  webhookEventId,
  payoutId,
  providerPayoutId,
  status,
  failureCode = null,
  failureMessage = null,
  providerFeePaise = 0,
  paymentReference = null,
}) {
  const dedupeId = webhookEventId || `pout:${providerPayoutId || payoutId}:${status}`;
  const alreadyProcessed = memoryStore.webhookEvents.find(
    (w) => w.event_id === dedupeId && w.status === "PROCESSED"
  );
  if (alreadyProcessed) {
    const existing = memoryStore.crewPayouts.find(
      (p) => p.id === payoutId || (providerPayoutId && p.provider_payout_id === providerPayoutId)
    );
    return { deduplicated: true, payout: existing };
  }

  const payout = memoryStore.crewPayouts.find(
    (p) => p.id === payoutId || (providerPayoutId && p.provider_payout_id === providerPayoutId)
  );
  if (!payout) {
    const err = new Error(`Payout ${payoutId || providerPayoutId} not found.`);
    err.statusCode = 404;
    throw err;
  }

  const previousStatus = payout.status;
  if (previousStatus === "PAID" && status === "PAID") {
    return { deduplicated: true, payout };
  }

  const nowIso = new Date().toISOString();
  payout.status = status;
  payout.updated_at = nowIso;
  if (paymentReference) payout.payment_reference = paymentReference;
  if (status === "PAID") {
    payout.paid_at = nowIso;
    payout.failure_code = null;
    payout.failure_message = null;
    const shift = memoryStore.shifts.find((s) => s.id === payout.registration_id);
    if (shift) {
      shift.payout_status = "PAID";
      shift.payment_delayed = false;
    }
    await recordLedgerEntry({
      entryType: "PAYOUT_DISBURSED",
      eventId: payout.event_id,
      referenceId: payout.id,
      amountPaise: payout.amount_paise,
      direction: "DEBIT",
      metadata: { providerPayoutId: payout.provider_payout_id, paymentReference },
    });
    if (providerFeePaise > 0) {
      await recordLedgerEntry({
        entryType: "PROVIDER_FEE",
        eventId: payout.event_id,
        referenceId: payout.id,
        amountPaise: providerFeePaise,
        direction: "DEBIT",
      });
    }
    if (payout.crew_user_id) {
      await createPaymentNotification({
        userId: payout.crew_user_id,
        eventId: payout.event_id,
        notificationType: "CREW_PAYOUT_COMPLETED",
        title: "Shift Payout Credited! 💸",
        message: `${formatPaiseINR(payout.amount_paise)} has been paid to ${payout.upi_id || "your verified destination"}.`,
        metadata: { payoutId: payout.id, route: "/worker" },
      });
    }
  } else if (status === "FAILED" || status === "REVERSED") {
    payout.failure_code = failureCode || status;
    payout.failure_message = failureMessage || `Transfer ${status.toLowerCase()} by payment provider.`;
    const shift = memoryStore.shifts.find((s) => s.id === payout.registration_id);
    if (shift) shift.payout_status = status;
  }

  memoryStore.webhookEvents.unshift({
    id: `wh-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
    provider: "payout_gateway",
    event_id: dedupeId,
    event_type: `payout.${status.toLowerCase()}`,
    payload: { payoutId: payout.id, providerPayoutId, status },
    status: "PROCESSED",
    processed_at: nowIso,
  });

  saveCompressedStore();

  await logPaymentAudit({
    transactionType: "CREW_PAYOUT",
    transactionId: payout.id,
    previousStatus,
    newStatus: status,
    changedBy: null,
    changeSource: "WEBHOOK",
    metadata: { providerPayoutId, failureCode, failureMessage },
  });

  return { deduplicated: false, payout };
}

export async function retryFailedPayout(payoutId, adminId) {
  const payout = memoryStore.crewPayouts.find((p) => p.id === payoutId);
  if (!payout) {
    const err = new Error(`Payout ${payoutId} not found.`);
    err.statusCode = 404;
    throw err;
  }
  if (payout.status !== "FAILED") {
    const err = new Error(`Only FAILED payouts can be retried (current status: ${payout.status}).`);
    err.statusCode = 400;
    throw err;
  }
  return triggerAutomatedPayoutForShift(payout.registration_id, { actorId: adminId });
}

/**
 * Worker Individual Earnings Breakdown (strictly scoped to workerId)
 */
export async function getWorkerEarningsSummary(workerId) {
  const workerShifts = memoryStore.shifts.filter((s) => s.worker_id === workerId);
  const destinations = getWorkerPayoutDestinations(workerId);

  let totalAgreedPaise = 0;
  let fundedPaise = 0;
  let pendingPaise = 0;
  let eligiblePaise = 0;
  let processingPaise = 0;
  let paidPaise = 0;
  let failedPaise = 0;

  const assignments = [];
  for (const s of workerShifts) {
    if (s.status === "Cancelled") continue;
    const agreedPaise = getShiftAgreedWagePaise(s);
    const payout = memoryStore.crewPayouts.find((p) => p.registration_id === s.id);
    const isFunded = s.funding_status === "FUNDED";
    const payoutStatus = payout
      ? payout.status
      : s.status === "Did Not Attend"
        ? "NOT_ELIGIBLE"
        : isFunded && s.status === "Completed"
          ? "PENDING"
          : "PENDING";

    totalAgreedPaise += agreedPaise;
    if (isFunded) {
      fundedPaise += agreedPaise;
    } else {
      pendingPaise += agreedPaise;
    }

    if (payoutStatus === "PAID") paidPaise += agreedPaise;
    else if (payoutStatus === "PROCESSING") processingPaise += agreedPaise;
    else if (payoutStatus === "FAILED") failedPaise += agreedPaise;
    else if (isFunded && s.status === "Completed" && s.attended !== false) {
      eligiblePaise += agreedPaise;
    }

    assignments.push({
      shiftId: s.id,
      eventId: s.event_id,
      eventTitle: s.title,
      eventDate: s.date,
      venue: s.venue,
      duty: s.duty,
      agreedWagePaise: agreedPaise,
      assignmentStatus: s.assignment_status || "PENDING",
      fundingStatus: s.funding_status || "UNFUNDED",
      attendanceStatus: s.status,
      payoutStatus,
      failureMessage: payout?.failure_message || null,
      providerPayoutId: payout?.provider_payout_id || null,
      paidAt: payout?.paid_at || null,
    });
  }

  return {
    currency: "INR",
    totalAgreedPaise,
    fundedPaise,
    pendingPaise,
    eligiblePaise,
    processingPaise,
    paidPaise,
    failedPaise,
    destinations,
    assignments,
  };
}

/**
 * Event Financial Summary (integer paise precision + accurate commission tracking)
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
    (sum, p) => sum + Number(p.amount_paise_exact || p.amount_paise || p.amount * 100),
    0
  );
  const grossCommissionPaise = verifiedCollections.reduce(
    (sum, p) => sum + Number(p.platform_fee_paise || 0),
    0
  );
  const providerFeesPaise = verifiedCollections.reduce(
    (sum, p) => sum + Number(p.provider_fee_paise || 0),
    0
  );

  const shifts = memoryStore.shifts.filter(
    (s) => s.event_id === eventId && s.status !== "Cancelled"
  );
  const confirmedShifts = shifts.filter((s) => s.funding_status === "FUNDED" || s.assignment_status === "CONFIRMED");
  const payouts = memoryStore.crewPayouts.filter((p) => p.event_id === eventId);

  const totalCrewPayoutBudgetPaise = shifts.reduce(
    (sum, s) => sum + getShiftAgreedWagePaise(s, event),
    0
  );
  const confirmedCrewWagesPaise = confirmedShifts.reduce(
    (sum, s) => sum + getShiftAgreedWagePaise(s, event),
    0
  );

  const completedPayouts = payouts.filter((p) => p.status === "PAID");
  const totalCrewPaidPaise = completedPayouts.reduce(
    (sum, p) => sum + Number(p.amount_paise || p.amount * 100),
    0
  );
  const totalCrewPendingPaise = Math.max(0, confirmedCrewWagesPaise - totalCrewPaidPaise);
  const remainingCollectionBalancePaise = totalVerifiedCollectedPaise - totalCrewPaidPaise;

  const organizer = memoryStore.users.find((u) => u.id === event.owner_id);

  return {
    eventId,
    eventTitle: event.title,
    eventDate: event.date,
    eventVenue: event.venue,
    organizerId: event.owner_id,
    organizerName: organizer?.name || "SANGAM Organizer",
    organizerContact: organizer?.phone || "Not provided",
    organizerEmail: organizer?.email || "Not provided",
    requiredCrew: Number(event.required) || 0,
    confirmedCrewCount: confirmedShifts.length,
    registeredCrewCount: shifts.length,
    defaultCrewRatePaise: Number(event.default_crew_rate_paise) || 0,
    totalVerifiedCollected: Math.round(totalVerifiedCollectedPaise / 100),
    totalCrewPayoutBudget: Math.round(totalCrewPayoutBudgetPaise / 100),
    totalCrewPaid: Math.round(totalCrewPaidPaise / 100),
    totalCrewPending: Math.round(totalCrewPendingPaise / 100),
    remainingCollectionBalance: Math.round(remainingCollectionBalancePaise / 100),
    totalVerifiedCollectedPaise,
    totalCrewPayoutBudgetPaise,
    confirmedCrewWagesPaise,
    grossCommissionPaise,
    providerFeesPaise,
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
 * Aggregated Admin Event-Wise Payment Overview + Platform Financial Revenue/Expense Breakdown
 */
export async function getEventWisePaymentOverview({
  search = "",
  status = "all",
  payoutStatus = "all",
  dateFrom,
  dateTo,
  page = 1,
  limit = 10,
} = {}) {
  const events = memoryStore.events || [];
  const overviewList = [];

  let grandTotalCollectionsPaise = 0;
  let grandTotalVerifiedPaise = 0;
  let grandCrewWageLiabilitiesPaise = 0;
  let grandGrossCommissionPaise = 0;
  let grandProviderCostsPaise = 0;
  let grandRefundsPaise = 0;
  let grandTotalRegisteredCrew = 0;
  let grandTotalPayoutsCompletedPaise = 0;
  let grandTotalPendingPayoutsPaise = 0;
  let grandTotalFailedPayoutsPaise = 0;

  for (const event of events) {
    const summary = await getEventFinancialSummary(event.id);
    const eventCollections = memoryStore.organizerPayments.filter((p) => p.event_id === event.id);
    const eventPayouts = memoryStore.crewPayouts.filter((p) => p.event_id === event.id);

    const initiatedPaise = eventCollections.reduce(
      (s, p) => s + Number(p.amount_paise_exact || p.amount_paise || p.amount * 100),
      0
    );
    const refundedPaise = eventCollections
      .filter((p) => p.status === "REFUNDED")
      .reduce((s, p) => s + Number(p.amount_paise_exact || p.amount_paise || p.amount * 100), 0);
    const failedPayoutPaise = eventPayouts
      .filter((p) => p.status === "FAILED")
      .reduce((s, p) => s + Number(p.amount_paise || p.amount * 100), 0);

    grandTotalCollectionsPaise += initiatedPaise || summary.totalVerifiedCollectedPaise;
    grandTotalVerifiedPaise += summary.totalVerifiedCollectedPaise;
    grandCrewWageLiabilitiesPaise += summary.confirmedCrewWagesPaise;
    grandGrossCommissionPaise += summary.grossCommissionPaise;
    grandProviderCostsPaise += summary.providerFeesPaise;
    grandRefundsPaise += refundedPaise;
    grandTotalRegisteredCrew += summary.registeredCrewCount;
    grandTotalPayoutsCompletedPaise += summary.totalCrewPaidPaise;
    grandTotalPendingPayoutsPaise += summary.totalCrewPendingPaise;
    grandTotalFailedPayoutsPaise += failedPayoutPaise;

    let collectionStatus = "UNPAID";
    if (
      summary.totalVerifiedCollectedPaise >= summary.confirmedCrewWagesPaise &&
      (summary.confirmedCrewWagesPaise > 0 || summary.totalVerifiedCollectedPaise > 0)
    ) {
      collectionStatus = "FULLY_COLLECTED";
    } else if (summary.totalVerifiedCollectedPaise > 0) {
      collectionStatus = "PARTIALLY_COLLECTED";
    }

    overviewList.push({
      ...summary,
      collectionStatus,
      hasFailedPayouts: failedPayoutPaise > 0,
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
    filtered = filtered.filter((r) => r.collectionStatus.toLowerCase() === status.toLowerCase());
  }
  if (payoutStatus === "FAILED") {
    filtered = filtered.filter((r) => r.hasFailedPayouts);
  }
  if (dateFrom) filtered = filtered.filter((r) => r.eventDate >= dateFrom);
  if (dateTo) filtered = filtered.filter((r) => r.eventDate <= dateTo);

  filtered.sort((a, b) => b.eventDate.localeCompare(a.eventDate));

  const totalItems = filtered.length;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const pageSize = Math.max(1, parseInt(limit, 10) || 10);
  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const paginatedRows = filtered.slice((pageNum - 1) * pageSize, pageNum * pageSize);

  const estimatedNetPlatformRevenuePaise =
    grandGrossCommissionPaise - grandProviderCostsPaise - grandRefundsPaise;

  return {
    kpis: {
      totalEvents: events.length,
      totalOrganizerCollections: Math.round(grandTotalCollectionsPaise / 100),
      totalVerifiedAmountCollected: Math.round(grandTotalVerifiedPaise / 100),
      totalRegisteredCrewMembers: grandTotalRegisteredCrew,
      totalCrewPayoutsCompleted: Math.round(grandTotalPayoutsCompletedPaise / 100),
      totalPendingCrewPayouts: Math.round(grandTotalPendingPayoutsPaise / 100),
      // Exact paise metrics
      totalOrganizerCollectionsPaise: grandTotalCollectionsPaise,
      totalVerifiedAmountCollectedPaise: grandTotalVerifiedPaise,
      totalCrewWageLiabilitiesPaise: grandCrewWageLiabilitiesPaise,
      grossPlatformCommissionPaise: grandGrossCommissionPaise,
      totalProviderProcessingCostsPaise: grandProviderCostsPaise,
      totalCrewPayoutsCompletedPaise: grandTotalPayoutsCompletedPaise,
      totalPendingCrewPayoutsPaise: grandTotalPendingPayoutsPaise,
      totalFailedPayoutsPaise: grandTotalFailedPayoutsPaise,
      totalRefundsPaise: grandRefundsPaise,
      estimatedNetPlatformRevenuePaise,
    },
    pagination: { page: pageNum, limit: pageSize, totalItems, totalPages },
    events: paginatedRows,
  };
}

/**
 * Full Event Crew Payout Details (never assumes synthetic phone@upi destinations)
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
    const existingPayout = memoryStore.crewPayouts.find((p) => p.registration_id === shift.id);
    const verifiedDest = worker ? getDefaultVerifiedDestination(worker.id) : null;
    const agreedPaise = getShiftAgreedWagePaise(shift, event);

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
      crewContact: worker?.phone || "N/A",
      crewEmail: worker?.email || "Not provided",
      upiId: existingPayout?.upi_id || verifiedDest?.masked_label || "Unverified destination",
      hasVerifiedDestination: Boolean(verifiedDest),
      duty: shift.duty,
      shiftDate: shift.date,
      reportingTime: shift.reporting,
      endTime: shift.end_time || shift.endTime || "05:00 PM",
      attended: shift.attended,
      shiftStatus: shift.status,
      assignmentStatus: shift.assignment_status || "PENDING",
      fundingStatus: shift.funding_status || "UNFUNDED",
      agreedWagePaise: agreedPaise,
      individualPayoutAmount: Math.round((existingPayout?.amount_paise || agreedPaise) / 100),
      payoutStatus,
      paymentMethod: existingPayout?.payment_method || verifiedDest?.destination_type || "UPI",
      paymentReference: existingPayout?.payment_reference || null,
      providerPayoutId: existingPayout?.provider_payout_id || null,
      failureMessage: existingPayout?.failure_message || null,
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
 * Admin Audited Exception Reconciliation (kept for legacy compatibility & audited exceptions).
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
    throw new Error("Payment reference number / UTR is strictly required.");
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
  const payoutAmountPaise = Math.round(Number(amount) * 100);
  if (!Number.isInteger(payoutAmountPaise) || payoutAmountPaise <= 0) {
    throw new Error("Payout amount must be positive.");
  }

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

  const dest = worker ? getDefaultVerifiedDestination(worker.id) : null;
  const paidAt = new Date().toISOString();
  let payoutRecord = memoryStore.crewPayouts.find((p) => p.registration_id === registrationId);
  if (payoutRecord && payoutRecord.status === "PAID") {
    return payoutRecord;
  }

  const previousStatus = payoutRecord?.status || "PENDING";
  if (payoutRecord) {
    payoutRecord.amount = Math.round(payoutAmountPaise / 100);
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
      destination_id: dest?.id || null,
      amount: Math.round(payoutAmountPaise / 100),
      amount_paise: payoutAmountPaise,
      currency: "INR",
      payment_method: paymentMethod,
      upi_id: dest?.masked_label || "Audited Exception",
      provider_transaction_id: generateTxnId("PAYOUT-EXC"),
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
  shift.payout_status = "PAID";

  await recordLedgerEntry({
    entryType: "PAYOUT_DISBURSED",
    eventId: shift.event_id,
    referenceId: payoutRecord.id,
    amountPaise: payoutAmountPaise,
    direction: "DEBIT",
    metadata: { exceptionReconciliation: true, paymentReference: cleanRef },
  });

  saveCompressedStore();

  await logPaymentAudit({
    transactionType: "CREW_PAYOUT",
    transactionId: payoutRecord.id,
    previousStatus,
    newStatus: "PAID",
    changedBy: adminId,
    changeSource: "MANUAL_ADMIN",
    metadata: { paymentReference: cleanRef, amountPaise: payoutAmountPaise, notes },
  });

  return payoutRecord;
}

export function getUserNotifications(userId) {
  return memoryStore.paymentNotifications.filter((n) => n.user_id === userId).slice(0, 50);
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
