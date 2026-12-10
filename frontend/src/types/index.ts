export type Role = "worker" | "organizer" | "admin";

export type ShiftStatus =
  | "Assigned"
  | "Accepted"
  | "Reporting"
  | "Completed"
  | "Cancelled"
  | "Did Not Attend";
export type EventStatus = "Pending approval" | "Published" | "Rejected";
export type RequestStatus = "Pending" | "Approved" | "Rejected" | "Cancelled";

export interface Account {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: Role;
  available?: boolean;
  availableDates?: string[];
  warnings?: number;
  warningReason?: string | null;
  warning_reason?: string | null;
  suspendedUntil?: string | null;
  suspended_until?: string | null;
  verified?: boolean;
  emailVerified?: boolean;
  preferredLanguage?: string;
  avatarUrl?: string;
}

export interface Event {
  id: string;
  title: string;
  venue: string;
  address: string;
  date: string;
  time: string;
  end_time?: string;
  duty: string;
  required: number;
  assigned: number;
  default_crew_rate_paise?: number;
  currency?: string;
  commission_bps_snapshot?: number;
  status: EventStatus;
  owner_id?: string | null;
  checkin_code?: string;
  images?: string[];
  crew_briefing?: string;
  description?: string;
}

export interface StaffingRequest {
  id: string;
  eventId: string;
  quantity: number;
  duty: string;
  rate_per_worker_paise?: number | null;
  status: RequestStatus;
  createdAt: string;
}

export type AssignmentStatus = "PENDING" | "SELECTED" | "CONFIRMED" | "REJECTED" | "CANCELLED";
export type FundingStatus = "UNFUNDED" | "AWAITING_FUNDING" | "FUNDED" | "REFUNDED";

export interface Shift {
  id: string;
  worker_id?: string | null;
  event_id?: string | null;
  title: string;
  venue: string;
  address: string;
  date: string;
  reporting: string;
  endTime: string;
  end_time?: string;
  duty: string;
  supervisor: string;
  status: ShiftStatus;
  images?: string[];
  crew_briefing?: string;
  attended?: boolean | null;
  paymentDelayed?: boolean;
  payment_delayed?: boolean;
  payoutStatus?: string;
  payout_status?: string;
  payoutAmountPaise?: number;
  agreed_wage_paise?: number;
  agreedWagePaise?: number;
  assignment_status?: AssignmentStatus;
  funding_status?: FundingStatus;
  confirmed_at?: string | null;
  funded_at?: string | null;
  checkinAt?: string | null;
  checkoutAt?: string | null;
  rating?: number | null;
  feedback?: string | null;
  cancelled_at?: string;
}

export interface AppData {
  users: Account[];
  events: Event[];
  requests: StaffingRequest[];
  shifts: Shift[];
  available: boolean;
  availableDates: string[];
}

export interface PreviewEvent extends Event {
  city: string;
  roles: string[];
  description: string;
}

export interface Venue {
  name: string;
  area: string;
  capacity: number;
  kind: string;
  image?: string;
  features?: string[];
}

// Payment & Crew Payout Types
export type OrganizerPaymentStatus =
  | "INITIATED"
  | "PENDING"
  | "VERIFIED"
  | "FAILED"
  | "CANCELLED"
  | "REFUNDED";

export type CrewPayoutStatus =
  | "NOT_ELIGIBLE"
  | "PENDING"
  | "PROCESSING"
  | "PAID"
  | "FAILED"
  | "REVERSED";

export interface CollectionBreakdown {
  currency: string;
  confirmedCrewCount: number;
  commissionBps: number;
  crewSubtotalPaise: number;
  platformFeePaise: number;
  providerFeePaise: number;
  taxPaise: number;
  collectionAmountPaise: number;
  crewSubtotalInr: number;
  platformFeeInr: number;
  collectionAmountInr: number;
}

export interface WorkerPayoutDestination {
  id: string;
  worker_id: string;
  destination_type: "UPI" | "BANK_ACCOUNT";
  account_holder_name: string;
  upi_vpa?: string | null;
  bank_account_last4?: string | null;
  bank_ifsc?: string | null;
  masked_label: string;
  provider_beneficiary_id?: string | null;
  verification_status: "PENDING" | "VERIFIED" | "FAILED";
  is_default: boolean;
  verified_at?: string | null;
}

export interface WorkerEarningsSummary {
  currency: string;
  totalAgreedPaise: number;
  fundedPaise: number;
  pendingPaise: number;
  eligiblePaise: number;
  processingPaise: number;
  paidPaise: number;
  failedPaise: number;
  destinations: WorkerPayoutDestination[];
  assignments: Array<{
    shiftId: string;
    eventId?: string | null;
    eventTitle: string;
    eventDate: string;
    venue: string;
    duty: string;
    agreedWagePaise: number;
    assignmentStatus: AssignmentStatus;
    fundingStatus: FundingStatus;
    attendanceStatus: ShiftStatus;
    payoutStatus: CrewPayoutStatus;
    failureMessage?: string | null;
    providerPayoutId?: string | null;
    paidAt?: string | null;
  }>;
}

export interface OrganizerPaymentRecord {
  id: string;
  organizer_id: string;
  event_id: string;
  provider_transaction_id: string;
  provider_order_id?: string | null;
  provider_payment_id?: string | null;
  provider_reference_id?: string | null;
  amount: number;
  amount_paise?: number;
  amount_paise_exact?: number;
  crew_subtotal_paise?: number;
  platform_fee_paise?: number;
  provider_fee_paise?: number;
  tax_paise?: number;
  commission_bps_snapshot?: number;
  currency: string;
  payment_method: string;
  qr_payload?: string;
  status: OrganizerPaymentStatus;
  metadata?: Record<string, unknown>;
  verified_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface EventFinancialSummary {
  eventId: string;
  eventTitle: string;
  eventDate: string;
  eventVenue: string;
  organizerId?: string | null;
  organizerName: string;
  organizerContact: string;
  organizerEmail: string;
  requiredCrew?: number;
  confirmedCrewCount?: number;
  registeredCrewCount: number;
  defaultCrewRatePaise?: number;
  totalVerifiedCollected: number;
  totalCrewPayoutBudget: number;
  totalCrewPaid: number;
  totalCrewPending: number;
  remainingCollectionBalance: number;
  totalVerifiedCollectedPaise?: number;
  totalCrewPayoutBudgetPaise?: number;
  confirmedCrewWagesPaise?: number;
  grossCommissionPaise?: number;
  providerFeesPaise?: number;
  totalCrewPaidPaise?: number;
  totalCrewPendingPaise?: number;
  remainingCollectionBalancePaise?: number;
  collectionsCount: number;
  verifiedCollectionsCount: number;
  payoutsCount: number;
  completedPayoutsCount: number;
  collectionStatus?: "UNPAID" | "PARTIALLY_COLLECTED" | "FULLY_COLLECTED";
  hasFailedPayouts?: boolean;
}

export interface EventWisePaymentOverview {
  kpis: {
    totalEvents: number;
    totalOrganizerCollections: number;
    totalVerifiedAmountCollected: number;
    totalRegisteredCrewMembers: number;
    totalCrewPayoutsCompleted: number;
    totalPendingCrewPayouts: number;
    totalOrganizerCollectionsPaise?: number;
    totalVerifiedAmountCollectedPaise?: number;
    totalCrewWageLiabilitiesPaise?: number;
    grossPlatformCommissionPaise?: number;
    totalProviderProcessingCostsPaise?: number;
    totalCrewPayoutsCompletedPaise?: number;
    totalPendingCrewPayoutsPaise?: number;
    totalFailedPayoutsPaise?: number;
    totalRefundsPaise?: number;
    estimatedNetPlatformRevenuePaise?: number;
  };
  pagination: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  };
  events: EventFinancialSummary[];
}

export interface CrewPayoutDetail {
  payoutId: string | null;
  registrationId: string;
  shiftId: string;
  crewUserId: string;
  crewName: string;
  crewContact: string;
  crewEmail: string;
  upiId: string;
  hasVerifiedDestination?: boolean;
  duty: string;
  hoursWorked?: number;
  hourlyRate?: number;
  shiftDate: string;
  reportingTime: string;
  endTime: string;
  attended?: boolean | null;
  shiftStatus: ShiftStatus;
  assignmentStatus?: AssignmentStatus;
  fundingStatus?: FundingStatus;
  agreedWagePaise?: number;
  individualPayoutAmount: number;
  payoutStatus: CrewPayoutStatus;
  paymentMethod: string;
  paymentReference?: string | null;
  providerPayoutId?: string | null;
  failureMessage?: string | null;
  paidAt?: string | null;
  confirmedByAdminId?: string | null;
}

export interface PaymentAuditLogItem {
  id: string;
  transaction_type: "ORGANIZER_COLLECTION" | "CREW_PAYOUT";
  transaction_id: string;
  previous_status: string | null;
  new_status: string;
  changed_by: string | null;
  change_source: string;
  metadata?: Record<string, unknown>;
  created_at: string;
}

export interface PaymentNotificationItem {
  id: string;
  user_id: string;
  event_id?: string | null;
  notification_type: string;
  title: string;
  message: string;
  is_read: boolean;
  metadata?: {
    targetRole?: string;
    roleLabel?: string;
    registeredPhone?: string | null;
    maskedPhone?: string | null;
    appName?: string;
    logoUrl?: string;
    route?: string;
    category?: string;
    [key: string]: unknown;
  };
  created_at: string;
}

export interface AuthIdentity {
  id: string;
  provider: "google" | "facebook";
  providerEmail?: string | null;
  providerEmailVerified: boolean;
  profileName?: string | null;
  avatarUrl?: string | null;
  connectedAt: string;
}

export interface OAuthProviderAvailability {
  googleEnabled: boolean;
  facebookEnabled: boolean;
}

export interface GeminiStatusInfo {
  configured: boolean;
  model: string;
  provider: string;
  totalRequestsInSession: number;
  lastError?: string | null;
}

export interface AiEventDescriptionResult {
  description: string;
  summary: string;
  checklist: string[];
  requirements: string[];
  promotionalText: string;
}

export interface AiEventPlanningResult {
  preparationChecklist: string[];
  crewRoleDescriptions: Array<{ role: string; responsibilities: string }>;
  setupRequirements: string[];
  reportingInstructions: string;
  operationalRecommendations: string[];
}

export interface AiNotificationDraftResult {
  title: string;
  message: string;
  toneNote?: string;
}

export interface AiAdminReportSummaryResult {
  aggregatedReport: Record<string, unknown>;
  summary: {
    executiveSummary: string;
    highlights: string[];
    riskAlerts: string[];
    recommendations: string[];
  };
}

export interface N8nStatusInfo {
  enabled: boolean;
  configured: boolean;
  webhookUrl: string | null;
  signatureConfigured: boolean;
  totalIdentifiedInSession: number;
  outboxStats?: {
    total: number;
    delivered: number;
    pending: number;
    failed: number;
    skipped: number;
  };
  supportedEventTypes?: string[];
  recentOutbox?: Array<{
    id: string;
    event_id: string;
    event_type: string;
    work_type: string;
    status: string;
    attempts: number;
    last_error?: string | null;
    http_status?: number | null;
    created_at: string;
    delivered_at?: string | null;
  }>;
}

export interface SystemHealthInfo {
  status: string;
  uptimeSeconds: number;
  databaseMode: string;
  counts: {
    users: number;
    events: number;
    requests: number;
    shifts: number;
    organizerPayments: number;
    crewPayouts: number;
    auditLogs: number;
  };
  n8n?: N8nStatusInfo;
  gemini?: GeminiStatusInfo;
  timestamp: string;
}
