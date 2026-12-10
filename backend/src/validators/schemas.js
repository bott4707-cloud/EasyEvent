import { z } from "zod";

export const signupSchema = z.object({
  name: z
    .string({ required_error: "Enter your full name." })
    .trim()
    .min(1, "Enter your full name.")
    .max(100, "Name must be 100 characters or fewer."),
  email: z
    .string({ required_error: "Enter a valid email address." })
    .trim()
    .email("Enter a valid email address.")
    .transform((s) => s.toLowerCase()),
  password: z
    .string({ required_error: "Choose a password between 8 and 128 characters." })
    .min(8, "Choose a password between 8 and 128 characters.")
    .max(128, "Password must be 128 characters or fewer."),
  role: z.enum(["worker", "organizer"], {
    errorMap: () => ({ message: "Role must be either worker or organizer." }),
  }),
  phone: z
    .string()
    .optional()
    .nullable()
    .transform((val) => (val ? String(val).replace(/\D/g, "").slice(0, 15) : null)),
  ageConfirmed: z
    .boolean()
    .optional()
    .refine((val) => val !== false, "You must confirm that you are 18 years or older."),
  policyAccepted: z
    .boolean()
    .optional()
    .refine((val) => val !== false, "You must agree to the SANGAM Terms and Platform Policy."),
});

export const loginSchema = z.object({
  email: z
    .string({ required_error: "Enter both email and password." })
    .trim()
    .email("Enter a valid email address.")
    .transform((s) => s.toLowerCase()),
  password: z
    .string({ required_error: "Enter both email and password." })
    .min(1, "Enter both email and password."),
});

export const passwordResetRequestSchema = z.object({
  email: z
    .string({ required_error: "Enter your registered email address." })
    .trim()
    .email("Enter a valid email address.")
    .transform((s) => s.toLowerCase()),
});

export const passwordResetConfirmSchema = z.object({
  token: z.string().trim().min(6, "Invalid reset token."),
  newPassword: z
    .string()
    .min(8, "New password must be at least 8 characters.")
    .max(128),
});

export const passwordResetByPhoneSchema = z.object({
  email: z
    .string({ required_error: "Enter your registered email address." })
    .trim()
    .email("Enter a valid email address.")
    .transform((s) => s.toLowerCase()),
  phone: z
    .string({ required_error: "Enter your registered 10-digit mobile number." })
    .transform((s) => s.replace(/\D/g, ""))
    .refine((val) => /^\d{10}$/.test(val), "Enter your registered 10-digit mobile number."),
  newPassword: z
    .string()
    .min(8, "New password must be at least 8 characters.")
    .max(128, "Password must be 128 characters or fewer."),
});

export const passwordResetSupabaseTokenSchema = z.object({
  accessToken: z.string().trim().min(10, "Recovery link token is invalid or expired."),
  newPassword: z
    .string()
    .min(8, "New password must be at least 8 characters.")
    .max(128, "Password must be 128 characters or fewer."),
});

export const emailVerificationConfirmSchema = z.object({
  token: z.string().trim().min(6, "Invalid verification token."),
});

export const profileUpdateSchema = z.object({
  name: z.string().trim().min(1, "Full name is required.").max(100).optional(),
  email: z
    .string()
    .trim()
    .email("Enter a valid email address.")
    .transform((s) => s.toLowerCase())
    .optional(),
  avatarUrl: z
    .union([
      z.string().trim().max(2_500_000, "Profile picture payload is too large."),
      z.null(),
    ])
    .optional(),
  phone: z
    .string()
    .trim()
    .regex(/^\d{10}$/, "Enter a valid 10-digit UPI-linked mobile number.")
    .optional(),
  preferredLanguage: z
    .enum(["en", "hi", "kn", "ta", "te", "ml", "mr", "bn", "gu", "pa", "or"])
    .optional(),
});

export const createEventSchema = z.object({
  title: z.string().trim().min(2, "Enter event title and venue.").max(140),
  venue: z.string().trim().min(2, "Enter event title and venue.").max(140),
  address: z.string().trim().max(250).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid YYYY-MM-DD date."),
  time: z.string().trim().min(3, "Enter a valid reporting time.").max(20),
  endTime: z.string().trim().max(20).optional(),
  duty: z.string().trim().min(1).max(80).default("Guest relations"),
  required: z.coerce
    .number()
    .int()
    .min(1, "Enter required crew between 1 and 5000.")
    .max(5000, "Enter required crew between 1 and 5000."),
  ratePerWorkerInr: z.coerce.number().min(1).max(500000).optional(),
  defaultCrewRatePaise: z.coerce.number().int().min(100).max(50000000).optional(),
  images: z.array(z.string()).max(2).optional().default([]),
  crew_briefing: z.string().max(2000).optional().default(""),
  description: z.string().max(2000).optional().default(""),
});

export const updateEventSchema = z.object({
  title: z.string().trim().min(2).max(140).optional(),
  venue: z.string().trim().min(2).max(140).optional(),
  address: z.string().trim().max(250).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  time: z.string().trim().max(20).optional(),
  duty: z.string().trim().max(80).optional(),
  required: z.coerce.number().int().min(1).max(5000).optional(),
  crew_briefing: z.string().max(2000).optional(),
  description: z.string().max(2000).optional(),
  status: z.enum(["Pending approval", "Published", "Rejected"]).optional(),
});

export const createRequestSchema = z.object({
  eventId: z.string().trim().min(1, "Choose an event for this staffing request."),
  quantity: z.coerce
    .number()
    .int()
    .min(1, "Enter crew count between 1 and 500.")
    .max(500, "Enter crew count between 1 and 500."),
  duty: z.string().trim().min(1).max(80).default("Event Crew"),
  ratePerWorkerInr: z.coerce.number().min(1).max(500000).optional(),
  ratePerWorkerPaise: z.coerce.number().int().min(100).max(50000000).optional(),
});

export const shiftStatusSchema = z.object({
  status: z.enum([
    "Assigned",
    "Accepted",
    "Reporting",
    "Completed",
    "Cancelled",
    "Did Not Attend",
  ]),
});

export const workerAvailabilitySchema = z.object({
  available: z.boolean().optional(),
  availableDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
});

export const applyShiftSchema = z.object({
  eventId: z.string().trim().min(1, "Event ID is required."),
  duty: z.string().trim().max(80).optional(),
});

export const cancelShiftSchema = z.object({
  shiftId: z.string().trim().min(1, "Shift ID is required."),
});

export const workerCheckInOutSchema = z.object({
  shiftId: z.string().trim().min(1, "Shift ID is required."),
  checkinCode: z.string().trim().max(24).optional(),
});

export const attendanceSchema = z.object({
  shiftId: z.string().trim().min(1, "Shift ID is required."),
  attended: z.boolean({ required_error: "Attended status (true/false) is required." }),
});

export const ratingFeedbackSchema = z.object({
  shiftId: z.string().trim().min(1),
  rating: z.coerce.number().int().min(1).max(5),
  feedback: z.string().trim().max(500).optional().default(""),
});

export const adminRequestUpdateSchema = z.object({
  status: z.enum(["Pending", "Approved", "Rejected", "Cancelled"]),
});

export const adminUserUpdateSchema = z.object({
  role: z.enum(["worker", "organizer", "admin"]).optional(),
  verified: z.boolean().optional(),
  suspendedUntil: z.string().nullable().optional(),
  warningReason: z.string().max(300).nullable().optional(),
  warnings: z.coerce.number().int().min(0).max(10).optional(),
});

export const confirmAssignmentsSchema = z.object({
  eventId: z.string().trim().min(1, "Event ID is required."),
  shiftIds: z.array(z.string().trim().min(1)).min(1, "Select at least one crew applicant."),
  paymentMethod: z
    .enum(["UPI_QR", "UPI", "NETBANKING", "CARD", "BANK_TRANSFER"])
    .default("UPI_QR"),
});

export const workerDestinationSchema = z.object({
  destinationType: z.enum(["UPI", "BANK_ACCOUNT"]),
  accountHolderName: z.string().trim().min(2, "Account holder name is required.").max(120),
  upiVpa: z.string().trim().max(120).optional(),
  bankAccountNumber: z.string().trim().max(32).optional(),
  bankIfsc: z.string().trim().max(16).optional(),
  isDefault: z.boolean().optional().default(true),
});

export const initiatePaymentSchema = z.object({
  eventId: z.string().trim().min(1, "Event ID is required."),
  shiftIds: z.array(z.string().trim().min(1)).optional(),
  amount: z.coerce.number().positive("Payment amount must be greater than ₹0.").optional(),
  paymentMethod: z
    .enum(["UPI_QR", "UPI", "NETBANKING", "CARD", "BANK_TRANSFER"])
    .default("UPI_QR"),
  notes: z.string().max(300).optional(),
});

export const verifyPaymentSchema = z.object({
  providerReferenceId: z.string().trim().max(100).optional(),
  notes: z.string().max(300).optional(),
});

export const webhookPaymentSchema = z.object({
  webhookEventId: z.string().trim().max(120).optional(),
  transactionId: z.string().trim().min(1, "Transaction ID is required."),
  providerOrderId: z.string().trim().max(120).optional(),
  providerPaymentId: z.string().trim().max(120).optional(),
  providerReferenceId: z.string().trim().max(100).optional(),
  status: z.enum(["VERIFIED", "FAILED", "CANCELLED", "REFUNDED"]),
  amount: z.coerce.number().positive().optional(),
  amountPaise: z.coerce.number().int().positive().optional(),
  providerFeePaise: z.coerce.number().int().min(0).optional(),
});

export const webhookPayoutSchema = z.object({
  webhookEventId: z.string().trim().max(120).optional(),
  payoutId: z.string().trim().optional(),
  providerPayoutId: z.string().trim().optional(),
  status: z.enum(["PAID", "FAILED", "REVERSED", "PROCESSING"]),
  failureCode: z.string().trim().max(80).optional(),
  failureMessage: z.string().trim().max(300).optional(),
  providerFeePaise: z.coerce.number().int().min(0).optional(),
  paymentReference: z.string().trim().max(100).optional(),
});

export const confirmPayoutSchema = z.object({
  registrationId: z.string().trim().min(1, "Shift registration ID is required."),
  amount: z.coerce.number().positive("Payout amount must be positive."),
  paymentMethod: z.enum(["UPI", "BANK_TRANSFER", "CASH_CONFIRMED"]).default("UPI"),
  paymentReference: z
    .string({ required_error: "UTR / Payment Reference number is required." })
    .trim()
    .min(3, "Enter a valid UTR / bank reference number (at least 3 characters).")
    .max(80),
  notes: z.string().max(300).optional(),
});

export const aiEventDescriptionSchema = z.object({
  title: z.string().trim().min(2, "Event title is required.").max(140),
  category: z.string().trim().max(80).optional().default("General Event"),
  venue: z.string().trim().max(160).optional().default(""),
  date: z.string().trim().max(40).optional().default(""),
  objectives: z.string().trim().max(500).optional().default(""),
  requiredInfo: z.string().trim().max(500).optional().default(""),
});

export const aiEventPlanningSchema = z.object({
  title: z.string().trim().min(2, "Event title is required.").max(140),
  category: z.string().trim().max(80).optional().default("General Event"),
  venue: z.string().trim().max(160).optional().default(""),
  date: z.string().trim().max(40).optional().default(""),
  duties: z.string().trim().max(200).optional().default(""),
  requiredCrew: z.coerce.number().int().min(1).max(500).optional().default(10),
  notes: z.string().trim().max(500).optional().default(""),
});

export const aiAdminReportSchema = z.object({
  question: z.string().trim().max(400).optional().default("Summarize collections, liabilities, payouts, and operational trends."),
});

export const aiNotificationDraftSchema = z.object({
  audience: z.enum(["worker", "organizer", "all"]).optional().default("worker"),
  topic: z.string().trim().min(2, "Notification topic is required.").max(160),
  eventTitle: z.string().trim().max(140).optional().default(""),
  eventDate: z.string().trim().max(40).optional().default(""),
  venue: z.string().trim().max(160).optional().default(""),
  reportingTime: z.string().trim().max(60).optional().default(""),
  extraContext: z.string().trim().max(400).optional().default(""),
});
