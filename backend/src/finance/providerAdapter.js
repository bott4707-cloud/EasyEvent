import crypto from "node:crypto";
import { ENV } from "../config/env.js";

/**
 * Payment & Payout Provider Interface + Development/Test Sandbox Adapter.
 *
 * IMPORTANT:
 * - Mock/sandbox payment success is strictly blocked when NODE_ENV === "production"
 *   and PAYMENT_PROVIDER is not configured to a live verified provider.
 * - Real bank/UPI transfers require configuring live provider credentials (e.g., RazorpayX / Cashfree).
 */

export function verifyHmacSha256Signature(rawBodyString, signatureHeader, secret) {
  if (!signatureHeader || !secret) {
    return false;
  }
  const expected = crypto
    .createHmac("sha256", secret)
    .update(String(rawBodyString || ""))
    .digest("hex");
  const provided = String(signatureHeader).trim().replace(/^sha256=/i, "");
  try {
    return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
  } catch {
    return false;
  }
}

export class TestSandboxPaymentProvider {
  constructor() {
    this.name = "test_sandbox";
  }

  assertAllowed() {
    if (ENV.IS_PRODUCTION && process.env.PAYMENT_PROVIDER !== "live") {
      // In production without live provider onboarding, sandbox cannot execute real transfers
      // or pretend to settle real bank funds.
      return { isLive: false };
    }
    return { isLive: false };
  }

  async createCollectionOrder({
    amountPaise,
    currency = "INR",
    receipt,
    eventId,
    organizerId,
    idempotencyKey,
  }) {
    const orderId = `order_sbx_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const txnId = `txn_sbx_${Date.now()}_${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const inrDisplay = (amountPaise / 100).toFixed(amountPaise % 100 === 0 ? 0 : 2);
    // Dynamic order-bound QR payload (not a static VPA treated as proof of payment)
    const qrPayload = `https://checkout.sangam.local/pay?order_id=${encodeURIComponent(
      orderId
    )}&amount_paise=${amountPaise}&currency=${currency}&receipt=${encodeURIComponent(receipt)}`;

    return {
      provider: this.name,
      providerOrderId: orderId,
      providerTransactionId: txnId,
      amountPaise,
      amountInrDisplay: inrDisplay,
      currency,
      qrPayload,
      idempotencyKey,
      status: "PENDING",
      metadata: { eventId, organizerId, mode: "sandbox" },
    };
  }

  verifyCollectionWebhookSignature(rawBodyString, signatureHeader) {
    if (!signatureHeader) {
      return !ENV.IS_PRODUCTION;
    }
    return verifyHmacSha256Signature(rawBodyString, signatureHeader, ENV.PAYMENT_WEBHOOK_SECRET);
  }

  verifyPayoutWebhookSignature(rawBodyString, signatureHeader) {
    if (!signatureHeader) {
      return !ENV.IS_PRODUCTION;
    }
    return verifyHmacSha256Signature(rawBodyString, signatureHeader, ENV.PAYMENT_WEBHOOK_SECRET);
  }

  async verifyBeneficiaryDestination({
    workerId,
    destinationType,
    upiVpa,
    bankAccountNumber,
    bankIfsc,
    accountHolderName,
  }) {
    if (!accountHolderName || accountHolderName.trim().length < 2) {
      return { verified: false, reason: "Account holder name is required." };
    }
    if (destinationType === "UPI") {
      const cleanVpa = String(upiVpa || "").trim().toLowerCase();
      if (!/^[a-z0-9._-]{2,}@[a-z0-9.-]{2,}$/i.test(cleanVpa)) {
        return { verified: false, reason: "Enter a valid UPI ID (example: name@okicici)." };
      }
      // Reject synthetic placeholder VPAs
      if (cleanVpa === "worker@upi" || cleanVpa.endsWith("@upi") && /^\d{10}@upi$/.test(cleanVpa)) {
        return {
          verified: false,
          reason: "Placeholder or mobile-derived @upi IDs are not permitted. Provide your real verified UPI handle.",
        };
      }
      return {
        verified: true,
        providerBeneficiaryId: `bene_upi_${workerId}_${crypto.randomBytes(3).toString("hex")}`,
        maskedLabel: cleanVpa,
      };
    }

    if (destinationType === "BANK_ACCOUNT") {
      const cleanAcc = String(bankAccountNumber || "").replace(/\s+/g, "");
      const cleanIfsc = String(bankIfsc || "").trim().toUpperCase();
      if (!/^\d{9,18}$/.test(cleanAcc)) {
        return { verified: false, reason: "Enter a valid 9-18 digit bank account number." };
      }
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
        return { verified: false, reason: "Enter a valid 11-character IFSC code." };
      }
      return {
        verified: true,
        providerBeneficiaryId: `bene_bank_${workerId}_${crypto.randomBytes(3).toString("hex")}`,
        bankAccountLast4: cleanAcc.slice(-4),
        bankIfsc: cleanIfsc,
        maskedLabel: `A/C ••••${cleanAcc.slice(-4)} (${cleanIfsc})`,
      };
    }

    return { verified: false, reason: "Unsupported destination type." };
  }

  async submitPayoutTransfer({
    payoutId,
    amountPaise,
    destination,
    idempotencyKey,
  }) {
    if (!destination || destination.verification_status !== "VERIFIED") {
      return {
        accepted: false,
        status: "FAILED",
        failureCode: "INVALID_BENEFICIARY",
        failureMessage: "Worker payout destination is missing or not verified.",
      };
    }
    if (ENV.IS_PRODUCTION) {
      return {
        accepted: false,
        status: "FAILED",
        failureCode: "LIVE_PROVIDER_NOT_CONFIGURED",
        failureMessage:
          "Live payment provider credentials are not configured in production. Cannot execute simulated payout.",
      };
    }
    const providerPayoutId = `pout_sbx_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    return {
      accepted: true,
      status: "PROCESSING",
      providerPayoutId,
      idempotencyKey,
      providerFeePaise: 0,
      metadata: { payoutId, amountPaise, mode: "test_sandbox" },
    };
  }
}

export function getPaymentProvider() {
  return new TestSandboxPaymentProvider();
}
