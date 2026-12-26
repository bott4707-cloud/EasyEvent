import type {
  Account,
  AppData,
  CollectionBreakdown,
  CrewPayoutDetail,
  Event,
  EventFinancialSummary,
  EventStatus,
  EventWisePaymentOverview,
  OrganizerPaymentRecord,
  PaymentAuditLogItem,
  PaymentNotificationItem,
  RequestStatus,
  Role,
  Shift,
  ShiftStatus,
  StaffingRequest,
  SystemHealthInfo,
  WorkerEarningsSummary,
  WorkerPayoutDestination,
  AuthIdentity,
  OAuthProviderAvailability,
  GeminiStatusInfo,
  AiEventDescriptionResult,
  AiEventPlanningResult,
  AiNotificationDraftResult,
  AiAdminReportSummaryResult,
  N8nStatusInfo,
} from "../types";

export interface AppState {
  user: Account;
  data: AppData;
  sessionToken?: string;
}

const SESSION_TOKEN_STORAGE_KEY = "sangam_session_token";

function getStoredSessionToken(): string | null {
  try {
    return window.localStorage.getItem(SESSION_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function setStoredSessionToken(token?: string | null) {
  try {
    if (token) {
      window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode errors cleanly
  }
}

export interface SignupInput {
  name: string;
  email: string;
  password: string;
  phone?: string;
  role: Exclude<Role, "admin">;
  ageConfirmed?: boolean;
  policyAccepted?: boolean;
}

export interface EventInput {
  title: string;
  venue: string;
  date: string;
  time: string;
  endTime?: string;
  duty: string;
  required: number;
  ratePerWorkerInr?: number;
  images?: string[];
  crew_briefing?: string;
  description?: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly reason?: string,
    public readonly schemaMissing?: boolean
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") || "";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const url = path.startsWith("http") ? path : `${API_BASE}${path}`;
  const storedToken = getStoredSessionToken();
  const response = await fetch(url, {
    ...init,
    credentials: "include",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(storedToken ? { Authorization: `Bearer ${storedToken}` } : {}),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    if (response.status === 401 && path !== "/api/v1/auth/login") {
      setStoredSessionToken(null);
    }
    let message = `Request failed (${response.status}).`;
    let reason: string | undefined;
    let schemaMissing: boolean | undefined;
    try {
      const body = await response.text();
      if (body) {
        try {
          const parsed: unknown = JSON.parse(body);
          if (typeof parsed === "object" && parsed !== null) {
            if ("detail" in parsed && typeof (parsed as { detail: unknown }).detail === "string") {
              message = (parsed as { detail: string }).detail;
            } else {
              message = body;
            }
            if ("reason" in parsed && typeof (parsed as { reason: unknown }).reason === "string") {
              reason = (parsed as { reason: string }).reason;
            }
            if (
              "schemaMissing" in parsed &&
              typeof (parsed as { schemaMissing: unknown }).schemaMissing === "boolean"
            ) {
              schemaMissing = (parsed as { schemaMissing: boolean }).schemaMissing;
            }
          } else {
            message = body;
          }
        } catch {
          message = body;
        }
      }
    } catch (err) {
      console.error("Could not read API error response", err);
    }
    throw new ApiError(message, response.status, reason, schemaMissing);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
}

export const api = {
  // Auth & Profile
  loadSession: async (): Promise<AppState | null> => {
    const res = await request<Partial<AppState> & { authenticated?: boolean }>(
      "/api/v1/auth/session"
    );
    if (!res || res.authenticated === false || !res.user || !res.data) {
      return null;
    }
    return { user: res.user, data: res.data, sessionToken: res.sessionToken };
  },
  loadEvents: () => request<Event[]>("/api/v1/events/public"),
  login: async (email: string, password: string) => {
    const state = await request<AppState>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    if (state.sessionToken) setStoredSessionToken(state.sessionToken);
    return state;
  },
  signup: async (input: SignupInput) => {
    const state = await request<AppState>("/api/v1/auth/signup", {
      method: "POST",
      body: JSON.stringify(input),
    });
    if (state.sessionToken) setStoredSessionToken(state.sessionToken);
    return state;
  },
  logout: async () => {
    try {
      await request<void>("/api/v1/auth/logout", { method: "POST" });
    } finally {
      setStoredSessionToken(null);
    }
  },
  requestPasswordReset: (email: string) =>
    request<{
      message: string;
      sent: boolean;
      accountFound?: boolean;
      emailSent?: boolean;
      supportsPhoneVerification?: boolean;
      devResetToken?: string;
    }>("/api/v1/auth/password-reset/request", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  confirmPasswordReset: (token: string, newPassword: string) =>
    request<{ reset: boolean; message?: string }>("/api/v1/auth/password-reset/confirm", {
      method: "POST",
      body: JSON.stringify({ token, newPassword }),
    }),
  resetPasswordWithPhone: (email: string, phone: string, newPassword: string) =>
    request<{ reset: boolean; email: string; message?: string }>(
      "/api/v1/auth/password-reset/verify-phone",
      {
        method: "POST",
        body: JSON.stringify({ email, phone, newPassword }),
      }
    ),
  resetPasswordWithRecoveryToken: (accessToken: string, newPassword: string) =>
    request<{ reset: boolean; email: string; message?: string }>(
      "/api/v1/auth/password-reset/supabase-callback",
      {
        method: "POST",
        body: JSON.stringify({ accessToken, newPassword }),
      }
    ),
  updateProfile: (input: {
    name?: string;
    email?: string;
    avatarUrl?: string | null;
    phone?: string;
    preferredLanguage?: string;
  }) =>
    request<{ user: Account }>("/api/v1/auth/profile", {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  reloadState: () => request<AppState>("/api/v1/state"),
  getNotifications: () => request<PaymentNotificationItem[]>("/api/v1/notifications"),
  markNotificationRead: (id: string) =>
    request<PaymentNotificationItem>(`/api/v1/notifications/${encodeURIComponent(id)}/read`, {
      method: "PATCH",
    }),
  markAllNotificationsRead: () =>
    request<{ ok: boolean; updatedCount: number }>("/api/v1/notifications/read-all", {
      method: "POST",
    }),
  setNotificationPreference: (enabled: boolean) =>
    request<{ ok: boolean; enabled: boolean }>("/api/v1/notifications/preferences", {
      method: "POST",
      body: JSON.stringify({ enabled }),
    }),
  subscribeNotificationStream: (
    onNotification: (item: PaymentNotificationItem) => void,
    onError?: (err: unknown) => void
  ): (() => void) => {
    const controller = new AbortController();
    const token = getStoredSessionToken();
    const url = `${API_BASE}/api/v1/notifications/stream`;

    (async () => {
      try {
        const res = await fetch(url, {
          method: "GET",
          credentials: "include",
          signal: controller.signal,
          headers: {
            Accept: "text/event-stream",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        });
        if (!res.ok || !res.body) {
          onError?.(new Error(`Stream failed (${res.status})`));
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (!controller.signal.aborted) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() || "";

          for (const frame of frames) {
            if (!frame.trim() || frame.startsWith(":")) continue;
            let eventType = "message";
            const dataLines: string[] = [];
            for (const line of frame.split("\n")) {
              if (line.startsWith("event:")) {
                eventType = line.slice(6).trim();
              } else if (line.startsWith("data:")) {
                dataLines.push(line.slice(5).trim());
              }
            }
            if (eventType === "notification" && dataLines.length > 0) {
              try {
                const parsed = JSON.parse(dataLines.join("\n")) as PaymentNotificationItem;
                onNotification(parsed);
              } catch {
                // Ignore malformed SSE payload
              }
            } else if (eventType === "progress" && dataLines.length > 0) {
              try {
                const parsed = JSON.parse(dataLines.join("\n"));
                window.dispatchEvent(new CustomEvent("sangam:realtime-progress", { detail: parsed }));
              } catch {
                // Ignore malformed progress payload
              }
            }
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          onError?.(err);
        }
      }
    })();

    return () => controller.abort();
  },

  // Image upload
  uploadImage: (image: string, filename?: string, folder: "events" | "avatars" = "events") =>
    request<{ url: string; storage: string; size: number }>("/api/v1/upload/image", {
      method: "POST",
      body: JSON.stringify({ image, filename, folder }),
    }),

  // Organizer endpoints
  createEvent: (input: EventInput) =>
    request<Event>("/api/v1/organizer/events", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateOrganizerEvent: (id: string, changes: Partial<Event>) =>
    request<Event>(`/api/v1/organizer/events/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(changes),
    }),
  createRequest: (input: {
    eventId: string;
    quantity: number;
    duty: string;
    ratePerWorkerInr?: number;
  }) =>
    request<StaffingRequest>("/api/v1/organizer/requests", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  cancelRequest: (id: string) =>
    request<StaffingRequest>(`/api/v1/organizer/requests/${encodeURIComponent(id)}`, {
      method: "PATCH",
    }),
  verifyAttendance: (shiftId: string, attended: boolean) =>
    request<{ shift: Shift; worker?: Account }>("/api/v1/organizer/attendance", {
      method: "POST",
      body: JSON.stringify({ shiftId, attended }),
    }),
  rateCompletedShift: (shiftId: string, rating: number, feedback?: string) =>
    request<Shift>("/api/v1/organizer/rate-shift", {
      method: "POST",
      body: JSON.stringify({ shiftId, rating, feedback }),
    }),
  getOrganizerPayments: () => request<OrganizerPaymentRecord[]>("/api/v1/organizer/payments"),
  getOrganizerEventFinancials: (eventId: string) =>
    request<{
      summary: EventFinancialSummary;
      collections: OrganizerPaymentRecord[];
      crew: CrewPayoutDetail[];
    }>(`/api/v1/organizer/events/${encodeURIComponent(eventId)}/financials`),
  confirmEventAssignments: (input: {
    eventId: string;
    shiftIds: string[];
    paymentMethod?: string;
  }) =>
    request<{
      payment: OrganizerPaymentRecord;
      breakdown: CollectionBreakdown;
    }>("/api/v1/organizer/assignments/confirm", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  initiateOrganizerPayment: (input: {
    eventId: string;
    shiftIds?: string[];
    amount?: number;
    paymentMethod?: string;
    notes?: string;
  }) =>
    request<OrganizerPaymentRecord>("/api/v1/organizer/payments/initiate", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  // Worker endpoints
  updateShift: (id: string, status: ShiftStatus) =>
    request<void>(`/api/v1/worker/shifts/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),
  workerCheckIn: (shiftId: string, checkinCode?: string) =>
    request<Shift>("/api/v1/worker/checkin", {
      method: "POST",
      body: JSON.stringify({ shiftId, checkinCode }),
    }),
  workerCheckOut: (shiftId: string) =>
    request<Shift>("/api/v1/worker/checkout", {
      method: "POST",
      body: JSON.stringify({ shiftId }),
    }),
  updateAvailability: (input: { available?: boolean; availableDates?: string[] }) =>
    request<void>("/api/v1/worker/availability", {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  applyForShift: (eventId: string, duty?: string) =>
    request<void>("/api/v1/worker/apply", {
      method: "POST",
      body: JSON.stringify({ eventId, duty }),
    }),
  cancelWorkerShift: (shiftId: string) =>
    request<{ success: boolean; eventId: string }>("/api/v1/worker/cancel-shift", {
      method: "POST",
      body: JSON.stringify({ shiftId }),
    }),
  getWorkerPayoutDestinations: () =>
    request<WorkerPayoutDestination[]>("/api/v1/worker/payout-destinations"),
  saveWorkerPayoutDestination: (input: {
    destinationType: "UPI" | "BANK_ACCOUNT";
    accountHolderName: string;
    upiVpa?: string;
    bankAccountNumber?: string;
    bankIfsc?: string;
    isDefault?: boolean;
  }) =>
    request<WorkerPayoutDestination>("/api/v1/worker/payout-destinations", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  getWorkerEarnings: () => request<WorkerEarningsSummary>("/api/v1/worker/earnings"),

  // Admin endpoints
  updateEvent: (id: string, changes: Partial<Event> & { status?: EventStatus }) =>
    request<Event>(`/api/v1/admin/events/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(changes),
    }),
  deleteEvent: (id: string) =>
    request<void>(`/api/v1/admin/events/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  updateRequest: (id: string, status: RequestStatus) =>
    request<StaffingRequest>(`/api/v1/admin/requests/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),
  deleteRequest: (id: string) =>
    request<void>(`/api/v1/admin/requests/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  updateAdminUser: (
    id: string,
    changes: {
      role?: Role;
      verified?: boolean;
      suspendedUntil?: string | null;
      warningReason?: string | null;
      warnings?: number;
    }
  ) =>
    request<Account>(`/api/v1/admin/users/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(changes),
    }),
  deleteUser: (id: string) =>
    request<void>(`/api/v1/admin/users/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  // Admin Payment & Payout Management endpoints
  getPaymentOverview: (params?: {
    search?: string;
    status?: string;
    payoutStatus?: string;
    dateFrom?: string;
    dateTo?: string;
    page?: number;
    limit?: number;
  }) => {
    const query = new URLSearchParams();
    if (params?.search) query.set("search", params.search);
    if (params?.status && params.status !== "all") query.set("status", params.status);
    if (params?.payoutStatus && params.payoutStatus !== "all")
      query.set("payoutStatus", params.payoutStatus);
    if (params?.dateFrom) query.set("dateFrom", params.dateFrom);
    if (params?.dateTo) query.set("dateTo", params.dateTo);
    if (params?.page) query.set("page", String(params.page));
    if (params?.limit) query.set("limit", String(params.limit));
    const qs = query.toString();
    return request<EventWisePaymentOverview>(
      `/api/v1/admin/payments/overview${qs ? `?${qs}` : ""}`
    );
  },
  retryAdminPayout: (payoutId: string) =>
    request<{ triggered: boolean; payout: CrewPayoutDetail }>(
      `/api/v1/admin/payouts/${encodeURIComponent(payoutId)}/retry`,
      { method: "POST" }
    ),
  getEventPaymentDetails: (eventId: string) =>
    request<{
      summary: EventFinancialSummary;
      collections: OrganizerPaymentRecord[];
      crewPayouts: CrewPayoutDetail[];
    }>(`/api/v1/admin/payments/events/${encodeURIComponent(eventId)}`),
  verifyOrganizerPayment: (
    paymentId: string,
    input: { providerReferenceId?: string; notes?: string }
  ) =>
    request<OrganizerPaymentRecord>(
      `/api/v1/organizer/payments/${encodeURIComponent(paymentId)}/verify`,
      {
        method: "POST",
        body: JSON.stringify(input),
      }
    ),
  confirmCrewPayout: (input: {
    registrationId: string;
    amount: number;
    paymentMethod: string;
    paymentReference: string;
    notes?: string;
  }) =>
    request("/api/v1/admin/payouts/confirm", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  pingHealth: () =>
    request<{
      status: string;
      maintenanceMode?: boolean;
      maintenanceMessage?: string;
    }>("/api/v1/health"),
  autoVerifyUsers: () =>
    request<{
      checkedCount: number;
      verifiedCount: number;
      skippedCount: number;
      verifiedUserIds: string[];
    }>("/api/v1/admin/users/auto-verify", {
      method: "POST",
    }),
  getPaymentAuditLogs: () => request<PaymentAuditLogItem[]>("/api/v1/admin/payments/audit-logs"),
  getSystemHealth: () => request<SystemHealthInfo>("/api/v1/admin/system-health"),

  // Social OAuth & Connected Accounts
  getOAuthProviders: () =>
    request<OAuthProviderAvailability>("/api/v1/auth/oauth/providers"),
  getOAuthStartUrl: (provider: "google" | "facebook", opts?: { mode?: "login" | "link"; role?: Role }) => {
    const params = new URLSearchParams();
    if (opts?.mode) params.set("mode", opts.mode);
    if (opts?.role) params.set("role", opts.role);
    const qs = params.toString();
    return `${API_BASE}/api/v1/auth/oauth/${provider}${qs ? `?${qs}` : ""}`;
  },
  getAuthIdentities: () =>
    request<{ identities: AuthIdentity[]; providers: OAuthProviderAvailability }>("/api/v1/auth/identities"),
  unlinkAuthIdentity: (provider: "google" | "facebook") =>
    request<{ success: boolean; removed: string }>(`/api/v1/auth/identities/${provider}`, {
      method: "DELETE",
    }),

  // Google Gemini AI Assistants
  getAiStatus: () => request<GeminiStatusInfo>("/api/v1/ai/status"),
  generateAiEventDescription: (input: {
    title: string;
    category?: string;
    venue?: string;
    date?: string;
    objectives?: string;
    requiredInfo?: string;
  }) =>
    request<AiEventDescriptionResult>("/api/v1/ai/organizer/event-description", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  generateAiEventPlanning: (input: {
    title: string;
    category?: string;
    venue?: string;
    date?: string;
    duties?: string;
    requiredCrew?: number;
    notes?: string;
  }) =>
    request<AiEventPlanningResult>("/api/v1/ai/organizer/event-planning", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  generateAiNotificationDraft: (input: {
    audience?: "worker" | "organizer" | "all";
    topic: string;
    eventTitle?: string;
    eventDate?: string;
    venue?: string;
    reportingTime?: string;
    extraContext?: string;
  }) =>
    request<AiNotificationDraftResult>("/api/v1/ai/organizer/notification-draft", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  generateAiAdminReportSummary: (question?: string) =>
    request<AiAdminReportSummaryResult>("/api/v1/ai/admin/report-summary", {
      method: "POST",
      body: JSON.stringify({ question }),
    }),

  // n8n Automation
  getN8nStatus: () => request<N8nStatusInfo>("/api/v1/n8n/status"),
  retryN8nOutbox: () =>
    request<{ success: boolean; processedCount: number }>("/api/v1/n8n/retry", {
      method: "POST",
    }),
  sendN8nTest: () =>
    request<{ success: boolean; message: string }>("/api/v1/n8n/test", {
      method: "POST",
      body: JSON.stringify({}),
    }),
};
