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
  status: RequestStatus;
  createdAt: string;
}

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

export interface OrganizerPaymentRecord {
  id: string;
  organizer_id: string;
  event_id: string;
  provider_transaction_id: string;
  provider_reference_id?: string | null;
  amount: number;
  amount_paise?: number;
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
  registeredCrewCount: number;
  totalVerifiedCollected: number;
  totalCrewPayoutBudget: number;
  totalCrewPaid: number;
  totalCrewPending: number;
  remainingCollectionBalance: number;
  collectionsCount: number;
  verifiedCollectionsCount: number;
  payoutsCount: number;
  completedPayoutsCount: number;
  collectionStatus?: "UNPAID" | "PARTIALLY_COLLECTED" | "FULLY_COLLECTED";
}

export interface EventWisePaymentOverview {
  kpis: {
    totalEvents: number;
    totalOrganizerCollections: number;
    totalVerifiedAmountCollected: number;
    totalRegisteredCrewMembers: number;
    totalCrewPayoutsCompleted: number;
    totalPendingCrewPayouts: number;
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
  duty: string;
  hoursWorked?: number;
  hourlyRate?: number;
  shiftDate: string;
  reportingTime: string;
  endTime: string;
  attended?: boolean | null;
  shiftStatus: ShiftStatus;
  individualPayoutAmount: number;
  payoutStatus: CrewPayoutStatus;
  paymentMethod: string;
  paymentReference?: string | null;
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
  timestamp: string;
}
