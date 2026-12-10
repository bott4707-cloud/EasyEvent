/**
 * EasyEvent Financial Calculation Engine
 *
 * Rules:
 * - All monetary values are stored and calculated in integer paise (INR * 100).
 * - Platform commission defaults to 5% = 500 basis points (bps).
 * - Rounding rule: standard half-up integer paise rounding via Math.round((subtotalPaise * bps) / 10000).
 * - Never compute or round money using arbitrary floating-point currency math.
 */

export const DEFAULT_COMMISSION_BPS = 500;
export const DEFAULT_CURRENCY = "INR";

/**
 * Convert an INR amount (supports up to 2 decimal places like 577.50) to exact integer paise.
 */
export function inrToPaise(inrAmount) {
  const num = Number(inrAmount);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error("Currency amount must be a valid non-negative number.");
  }
  return Math.round(num * 100);
}

/**
 * Format integer paise to readable INR string (e.g. 57750 -> "₹577.50", 1155000 -> "₹11,550").
 */
export function formatPaiseINR(paise) {
  const safePaise = Math.trunc(Number(paise) || 0);
  const abs = Math.abs(safePaise);
  const rupees = Math.floor(abs / 100);
  const remPaise = abs % 100;
  const formattedRupees = rupees.toLocaleString("en-IN");
  const prefix = safePaise < 0 ? "-₹" : "₹";
  if (remPaise === 0) {
    return `${prefix}${formattedRupees}`;
  }
  return `${prefix}${formattedRupees}.${String(remPaise).padStart(2, "0")}`;
}

/**
 * Compute platform commission in integer paise from crew subtotal and basis points.
 * Documented rounding rule: nearest integer paise (half-up).
 */
export function calculateCommissionPaise(crewSubtotalPaise, commissionBps = DEFAULT_COMMISSION_BPS) {
  const subtotal = Math.trunc(Number(crewSubtotalPaise));
  const bps = Math.trunc(Number(commissionBps));
  if (!Number.isInteger(subtotal) || subtotal < 0) {
    throw new Error("crewSubtotalPaise must be a non-negative integer.");
  }
  if (!Number.isInteger(bps) || bps < 0 || bps > 10000) {
    throw new Error("commissionBps must be between 0 and 10000.");
  }
  return Math.round((subtotal * bps) / 10000);
}

/**
 * Compute full collection breakdown for a batch of selected crew wages (in integer paise).
 */
export function calculateCollectionBreakdown({
  wagesPaise = [],
  commissionBps = DEFAULT_COMMISSION_BPS,
  providerFeePaise = 0,
  taxPaise = 0,
}) {
  if (!Array.isArray(wagesPaise)) {
    throw new Error("wagesPaise must be an array of integer paise amounts.");
  }
  let crewSubtotalPaise = 0;
  for (const w of wagesPaise) {
    const val = Math.trunc(Number(w));
    if (!Number.isInteger(val) || val <= 0) {
      throw new Error("Each crew wage must be a positive integer in paise.");
    }
    crewSubtotalPaise += val;
  }

  const platformFeePaise = calculateCommissionPaise(crewSubtotalPaise, commissionBps);
  const cleanProviderFee = Math.max(0, Math.trunc(Number(providerFeePaise) || 0));
  const cleanTax = Math.max(0, Math.trunc(Number(taxPaise) || 0));
  const collectionAmountPaise =
    crewSubtotalPaise + platformFeePaise + cleanProviderFee + cleanTax;

  return {
    currency: DEFAULT_CURRENCY,
    confirmedCrewCount: wagesPaise.length,
    commissionBps,
    crewSubtotalPaise,
    platformFeePaise,
    providerFeePaise: cleanProviderFee,
    taxPaise: cleanTax,
    collectionAmountPaise,
    // Display helpers
    crewSubtotalInr: crewSubtotalPaise / 100,
    platformFeeInr: platformFeePaise / 100,
    collectionAmountInr: collectionAmountPaise / 100,
  };
}

/**
 * Informational maximum budget estimate for event creation (never collected upfront for unfilled slots).
 */
export function estimateEventBudget({
  requiredCrew,
  ratePerWorkerPaise,
  commissionBps = DEFAULT_COMMISSION_BPS,
}) {
  const count = Math.max(0, Math.trunc(Number(requiredCrew) || 0));
  const ratePaise = Math.max(0, Math.trunc(Number(ratePerWorkerPaise) || 0));
  const estimatedCrewBudgetPaise = count * ratePaise;
  const estimatedCommissionPaise = calculateCommissionPaise(
    estimatedCrewBudgetPaise,
    commissionBps
  );
  return {
    requiredCrew: count,
    ratePerWorkerPaise: ratePaise,
    commissionBps,
    estimatedCrewBudgetPaise,
    estimatedCommissionPaise,
    estimatedMaxCollectionPaise: estimatedCrewBudgetPaise + estimatedCommissionPaise,
    informationalOnly: true,
  };
}
