import { useState, useEffect, useMemo, useCallback, type FormEvent } from "react";
import {
  Shield,
  ShieldAlert,
  Users,
  Calendar,
  Layers,
  Trash2,
  CheckCircle,
  XCircle,
  FileText,
  Plus,
  IndianRupee,
  Activity,
  BadgeCheck,
  Ban,
  Search,
  RefreshCw,
  Clock,
  MapPin,
  Phone,
  AlertCircle,
  KeyRound,
  Sparkles,
  Send,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useLanguage } from "../context/LanguageContext";
import { api } from "../api/client";
import { DUTIES, formatDate, formatTime } from "../data/mockData";
import type {
  PaymentAuditLogItem,
  Role,
  ShiftStatus,
  SystemHealthInfo,
  AiAdminReportSummaryResult,
} from "../types";
import { Button } from "../components/common/Button";
import { Card } from "../components/common/Card";
import { Badge } from "../components/common/Badge";
import { StatCard } from "../components/common/StatCard";
import { Modal } from "../components/common/Modal";
import { Input, Textarea } from "../components/common/Input";
import { Select } from "../components/common/Select";
import { LanguageSelector } from "../components/common/LanguageSelector";

type AdminTab = "events" | "requests" | "users" | "shifts" | "audit";

export function AdminDashboard({ navigate }: { navigate: (route: string) => void }) {
  const {
    currentUser,
    appData,
    logout,
    refreshState,
    createEvent,
    updateAdminEvent,
    deleteAdminEvent,
    updateAdminRequest,
    deleteAdminRequest,
    updateAdminUser,
    deleteAdminUser,
    updateShift,
  } = useAuth();
  const { showToast } = useToast();
  const { t } = useLanguage();

  const [activeTab, setActiveTab] = useState<AdminTab>("events");
  const [searchQuery, setSearchQuery] = useState("");
  const [eventStatusFilter, setEventStatusFilter] = useState<string>("all");
  const [requestStatusFilter, setRequestStatusFilter] = useState<string>("all");
  const [userRoleFilter, setUserRoleFilter] = useState<string>("all");
  const [shiftStatusFilter, setShiftStatusFilter] = useState<string>("all");

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isAddEventModalOpen, setIsAddEventModalOpen] = useState(false);

  const [auditLogs, setAuditLogs] = useState<PaymentAuditLogItem[]>([]);
  const [systemHealth, setSystemHealth] = useState<SystemHealthInfo | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [aiQuestion, setAiQuestion] = useState("Summarize collections, crew liabilities, payouts, and operational risks.");
  const [aiReportLoading, setAiReportLoading] = useState(false);
  const [aiReportSummary, setAiReportSummary] = useState<AiAdminReportSummaryResult | null>(null);
  const [n8nBusy, setN8nBusy] = useState(false);

  // Add event form states
  const [newTitle, setNewTitle] = useState("");
  const [newVenue, setNewVenue] = useState("");
  const [newDate, setNewDate] = useState("");
  const [newTime, setNewTime] = useState("");
  const [newDuty, setNewDuty] = useState<string>(DUTIES[0]);
  const [newRequired, setNewRequired] = useState("20");
  const [newBriefing, setNewBriefing] = useState("");
  const [isSubmittingEvent, setIsSubmittingEvent] = useState(false);

  const loadDiagnostics = useCallback(async () => {
    if (currentUser?.role !== "admin") return;
    setAuditLoading(true);
    try {
      const [logs, health] = await Promise.all([
        api.getPaymentAuditLogs().catch(() => []),
        api.getSystemHealth().catch(() => null),
      ]);
      setAuditLogs(logs);
      setSystemHealth(health);
    } finally {
      setAuditLoading(false);
    }
  }, [currentUser?.role]);

  useEffect(() => {
    if (currentUser?.role === "admin" && activeTab === "audit") {
      void loadDiagnostics();
    }
  }, [currentUser?.role, activeTab, loadDiagnostics]);

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    try {
      await refreshState();
      if (activeTab === "audit") {
        await loadDiagnostics();
      }
      showToast("Admin console synced with latest server data.", "success");
    } catch {
      showToast("Could not refresh admin data.", "error");
    } finally {
      setIsRefreshing(false);
    }
  };

  // Summary metrics
  const stats = useMemo(() => {
    const workers = appData.users.filter((u) => u.role === "worker").length;
    const organizers = appData.users.filter((u) => u.role === "organizer").length;
    const unverifiedUsers = appData.users.filter(
      (u) => u.id !== "admin-root" && !u.verified
    ).length;
    const pendingEvents = appData.events.filter((e) => e.status === "Pending approval").length;
    const publishedEvents = appData.events.filter((e) => e.status === "Published").length;
    const pendingRequests = appData.requests.filter((r) => r.status === "Pending").length;
    const completedShifts = appData.shifts.filter((s) => s.status === "Completed").length;
    return {
      workers,
      organizers,
      unverifiedUsers,
      pendingEvents,
      publishedEvents,
      pendingRequests,
      completedShifts,
    };
  }, [appData]);

  // Fast user lookup by id/email
  const userLookup = useMemo(() => {
    const map = new Map<string, (typeof appData.users)[number]>();
    for (const u of appData.users) {
      map.set(u.id, u);
      if (u.email) map.set(u.email.toLowerCase(), u);
    }
    return map;
  }, [appData.users]);

  const getCrewForShift = useCallback(
    (workerId?: string | null) => {
      if (!workerId) return undefined;
      return userLookup.get(workerId) || userLookup.get(workerId.toLowerCase());
    },
    [userLookup]
  );

  const cleanQuery = searchQuery.trim().toLowerCase();

  const filteredEvents = useMemo(() => {
    return appData.events.filter((evt) => {
      if (eventStatusFilter !== "all" && evt.status !== eventStatusFilter) return false;
      if (!cleanQuery) return true;
      return (
        evt.title.toLowerCase().includes(cleanQuery) ||
        evt.venue.toLowerCase().includes(cleanQuery) ||
        evt.duty.toLowerCase().includes(cleanQuery)
      );
    });
  }, [appData.events, eventStatusFilter, cleanQuery]);

  const filteredRequests = useMemo(() => {
    return appData.requests.filter((req) => {
      if (requestStatusFilter !== "all" && req.status !== requestStatusFilter) return false;
      if (!cleanQuery) return true;
      const evt = appData.events.find((e) => e.id === req.eventId);
      return (
        (evt?.title || req.eventId).toLowerCase().includes(cleanQuery) ||
        req.duty.toLowerCase().includes(cleanQuery)
      );
    });
  }, [appData.requests, appData.events, requestStatusFilter, cleanQuery]);

  const filteredUsers = useMemo(() => {
    return appData.users.filter((u) => {
      const isSuspended = Boolean(u.suspendedUntil && new Date(u.suspendedUntil) > new Date());
      if (userRoleFilter === "unverified" && (u.verified || u.id === "admin-root")) return false;
      if (userRoleFilter === "suspended" && !isSuspended) return false;
      if (
        ["worker", "organizer", "admin"].includes(userRoleFilter) &&
        u.role !== userRoleFilter
      ) {
        return false;
      }
      if (!cleanQuery) return true;
      return (
        u.name.toLowerCase().includes(cleanQuery) ||
        u.email.toLowerCase().includes(cleanQuery) ||
        (u.phone || "").toLowerCase().includes(cleanQuery)
      );
    });
  }, [appData.users, userRoleFilter, cleanQuery]);

  const filteredShifts = useMemo(() => {
    return appData.shifts.filter((shift) => {
      if (shiftStatusFilter !== "all" && shift.status !== shiftStatusFilter) return false;
      if (!cleanQuery) return true;
      const crew = getCrewForShift(shift.worker_id);
      return (
        shift.title.toLowerCase().includes(cleanQuery) ||
        shift.venue.toLowerCase().includes(cleanQuery) ||
        shift.duty.toLowerCase().includes(cleanQuery) ||
        (crew?.name || "").toLowerCase().includes(cleanQuery) ||
        (crew?.phone || "").toLowerCase().includes(cleanQuery)
      );
    });
  }, [appData.shifts, shiftStatusFilter, cleanQuery, getCrewForShift]);

  const filteredAuditLogs = useMemo(() => {
    if (!cleanQuery) return auditLogs;
    return auditLogs.filter(
      (l) =>
        l.transaction_type.toLowerCase().includes(cleanQuery) ||
        l.transaction_id.toLowerCase().includes(cleanQuery) ||
        l.new_status.toLowerCase().includes(cleanQuery) ||
        l.change_source.toLowerCase().includes(cleanQuery)
    );
  }, [auditLogs, cleanQuery]);

  const handleTabSwitch = (tab: AdminTab) => {
    setActiveTab(tab);
    setSearchQuery("");
  };

  if (!currentUser) {
    return (
      <div className="dashboard-page-container">
        <Card variant="elevated" className="access-restricted-card">
          <div className="restriction-icon-bubble">
            <Shield size={36} />
          </div>
          <h2 className="restriction-title">Admin Console Restricted</h2>
          <p className="restriction-text">
            You must be logged in with Administrator credentials to view platform audits and manage event workflows.
          </p>
          <div className="button-row justify-center">
            <Button variant="primary" onClick={() => navigate("/auth/admin")}>
              Admin Sign In
            </Button>
            <Button variant="outline" onClick={() => navigate("/")}>
              Return to Home
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (currentUser.role !== "admin") {
    return (
      <div className="dashboard-page-container">
        <Card variant="elevated" className="access-restricted-card">
          <div className="restriction-icon-bubble">
            <ShieldAlert size={36} />
          </div>
          <h2 className="restriction-title">Access Restricted &middot; Admin Console Only</h2>
          <p className="restriction-text">
            You are signed in as <strong>{currentUser.name}</strong> with the{" "}
            <span className="restriction-role-pill">{currentUser.role.toUpperCase()}</span> role.
            For platform integrity and data isolation, only administrators can access this console.
          </p>
          <div className="button-row justify-center">
            <Button
              variant="primary"
              onClick={async () => {
                await logout();
                navigate("/auth/admin");
              }}
            >
              Sign In as Administrator
            </Button>
            <Button variant="outline" onClick={() => navigate("/")}>
              Back to Home
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const handleApproveEvent = async (id: string) => {
    setBusyId(id);
    try {
      await updateAdminEvent(id, { status: "Published" });
      showToast("Event approved and published!", "success");
    } catch {
      showToast("Could not approve event.", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectEvent = async (id: string) => {
    setBusyId(id);
    try {
      await updateAdminEvent(id, { status: "Rejected" });
      showToast("Event marked as rejected.", "info");
    } catch {
      showToast("Could not reject event.", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteEvent = async (id: string) => {
    if (!window.confirm("Delete this event permanently?")) return;
    setBusyId(id);
    try {
      await deleteAdminEvent(id);
      showToast("Event deleted.", "info");
    } catch {
      showToast("Could not delete event.", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveRequest = async (id: string) => {
    setBusyId(id);
    try {
      await updateAdminRequest(id, "Approved");
      showToast("Staffing request approved and crew capacity updated!", "success");
    } catch {
      showToast("Could not approve request.", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectRequest = async (id: string) => {
    setBusyId(id);
    try {
      await updateAdminRequest(id, "Rejected");
      showToast("Staffing request rejected.", "info");
    } catch {
      showToast("Could not reject request.", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteRequest = async (id: string) => {
    setBusyId(id);
    try {
      await deleteAdminRequest(id);
      showToast("Request removed.", "info");
    } catch {
      showToast("Could not delete request.", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleVerifyUser = async (id: string, currentVerified: boolean) => {
    setBusyId(id);
    try {
      await updateAdminUser(id, { verified: !currentVerified });
      showToast(!currentVerified ? "User account verified!" : "Verification removed.", "success");
    } catch {
      showToast("Could not update verification.", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleSuspendUser = async (id: string, isSuspended: boolean) => {
    setBusyId(id);
    try {
      const nextUntil = isSuspended
        ? null
        : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      await updateAdminUser(id, {
        suspendedUntil: nextUntil,
        warningReason: isSuspended ? null : "Suspended by Administrator",
      });
      showToast(isSuspended ? "Suspension lifted." : "Account suspended for 7 days.", "info");
    } catch {
      showToast("Could not update account suspension.", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleRoleChange = async (id: string, role: Role) => {
    setBusyId(id);
    try {
      await updateAdminUser(id, { role });
      showToast(`User role updated to ${role}.`, "success");
    } catch {
      showToast("Could not update user role.", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteUser = async (id: string) => {
    if (!window.confirm("Remove this user account?")) return;
    setBusyId(id);
    try {
      await deleteAdminUser(id);
      showToast("User account removed.", "info");
    } catch {
      showToast("Could not remove user.", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleShiftStatusChange = async (shiftId: string, newStatus: ShiftStatus) => {
    setBusyId(shiftId);
    try {
      await updateShift(shiftId, newStatus);
      showToast(`Shift updated to ${newStatus}.`, "success");
    } catch {
      showToast("Could not update shift.", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleCreatePlatformEvent = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmittingEvent) return;
    if (!newTitle.trim() || !newVenue.trim()) {
      showToast("Please provide event title and venue.", "error");
      return;
    }
    const crew = Number(newRequired);
    if (!crew || crew < 1) {
      showToast("Enter a valid crew count.", "error");
      return;
    }

    setIsSubmittingEvent(true);
    try {
      await createEvent({
        title: newTitle.trim(),
        venue: newVenue.trim(),
        date: newDate,
        time: newTime,
        duty: newDuty,
        required: crew,
        crew_briefing: newBriefing.trim(),
      });
      showToast("Platform event published!", "success");
      setIsAddEventModalOpen(false);
      setNewTitle("");
      setNewVenue("");
      setNewDate("");
      setNewTime("");
      setNewRequired("20");
      setNewBriefing("");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to create event.";
      showToast(msg, "error");
    } finally {
      setIsSubmittingEvent(false);
    }
  };

  const hasPendingActions =
    stats.pendingEvents > 0 || stats.pendingRequests > 0 || stats.unverifiedUsers > 0;

  return (
    <div className="dashboard-page-container admin-dashboard-shell">
      {/* Top Banner */}
      <div className="dashboard-header-block">
        <div>
          <span className="dashboard-eyebrow">{t("admin_eyebrow")}</span>
          <h1 className="dashboard-title">{t("admin_title")}</h1>
          <p className="dashboard-subtitle">{t("admin_subtitle")}</p>
        </div>
        <div className="dashboard-header-actions">
          <LanguageSelector variant="header" />
          <Button
            variant="ghost"
            icon={<RefreshCw size={15} className={isRefreshing ? "animate-spin" : ""} />}
            onClick={handleManualRefresh}
            disabled={isRefreshing}
          >
            Refresh
          </Button>
          <Button
            variant="outline"
            icon={<IndianRupee size={16} />}
            onClick={() => navigate("/admin/event-payments")}
          >
            Event Payments &amp; Payouts
          </Button>
          <Button
            variant="primary"
            icon={<Plus size={16} />}
            onClick={() => setIsAddEventModalOpen(true)}
          >
            Add Platform Event
          </Button>
        </div>
      </div>

      {/* Clickable KPI Stats */}
      <div className="stat-cards-grid">
        <div
          className="admin-stat-clickable"
          role="button"
          tabIndex={0}
          onClick={() => handleTabSwitch("users")}
          onKeyDown={(e) => e.key === "Enter" && handleTabSwitch("users")}
        >
          <StatCard
            label="Registered Users"
            value={appData.users.length}
            caption={`${stats.workers} Crew · ${stats.organizers} Organizers`}
            color="blue"
            icon={<Users size={20} />}
          />
        </div>
        <div
          className="admin-stat-clickable"
          role="button"
          tabIndex={0}
          onClick={() => handleTabSwitch("events")}
          onKeyDown={(e) => e.key === "Enter" && handleTabSwitch("events")}
        >
          <StatCard
            label="Platform Events"
            value={appData.events.length}
            caption={`${stats.publishedEvents} Live · ${stats.pendingEvents} Pending`}
            color="emerald"
            icon={<Calendar size={20} />}
          />
        </div>
        <div
          className="admin-stat-clickable"
          role="button"
          tabIndex={0}
          onClick={() => handleTabSwitch("requests")}
          onKeyDown={(e) => e.key === "Enter" && handleTabSwitch("requests")}
        >
          <StatCard
            label="Staffing Requests"
            value={appData.requests.length}
            caption={
              stats.pendingRequests > 0
                ? `${stats.pendingRequests} awaiting review`
                : "All requests reviewed"
            }
            color={stats.pendingRequests > 0 ? "amber" : "purple"}
            icon={<FileText size={20} />}
          />
        </div>
        <div
          className="admin-stat-clickable"
          role="button"
          tabIndex={0}
          onClick={() => handleTabSwitch("shifts")}
          onKeyDown={(e) => e.key === "Enter" && handleTabSwitch("shifts")}
        >
          <StatCard
            label="Crew Shifts"
            value={appData.shifts.length}
            caption={`${stats.completedShifts} completed`}
            color="purple"
            icon={<Layers size={20} />}
          />
        </div>
      </div>

      {/* Smart Action Queue Banner (only shown when items need attention) */}
      {hasPendingActions && (
        <div className="admin-attention-strip" role="region" aria-label="Pending admin actions">
          <div className="admin-attention-label">
            <AlertCircle size={16} />
            <strong>Needs Attention:</strong>
          </div>
          <div className="admin-attention-pills">
            {stats.pendingEvents > 0 && (
              <button
                type="button"
                className="admin-attention-pill"
                onClick={() => {
                  setActiveTab("events");
                  setEventStatusFilter("Pending approval");
                }}
              >
                {stats.pendingEvents} Event{stats.pendingEvents > 1 ? "s" : ""} Pending Approval &rarr;
              </button>
            )}
            {stats.pendingRequests > 0 && (
              <button
                type="button"
                className="admin-attention-pill"
                onClick={() => {
                  setActiveTab("requests");
                  setRequestStatusFilter("Pending");
                }}
              >
                {stats.pendingRequests} Staffing Request{stats.pendingRequests > 1 ? "s" : ""} &rarr;
              </button>
            )}
            {stats.unverifiedUsers > 0 && (
              <button
                type="button"
                className="admin-attention-pill"
                onClick={() => {
                  setActiveTab("users");
                  setUserRoleFilter("unverified");
                }}
              >
                {stats.unverifiedUsers} Unverified Account{stats.unverifiedUsers > 1 ? "s" : ""} &rarr;
              </button>
            )}
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="admin-tabs-row" role="tablist" aria-label="Admin sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "events"}
          className={`admin-tab-btn ${activeTab === "events" ? "active" : ""}`}
          onClick={() => handleTabSwitch("events")}
        >
          <Calendar size={16} />
          <span>{t("admin_tab_events")}</span>
          <span className="admin-tab-count">{appData.events.length}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "requests"}
          className={`admin-tab-btn ${activeTab === "requests" ? "active" : ""}`}
          onClick={() => handleTabSwitch("requests")}
        >
          <FileText size={16} />
          <span>{t("admin_tab_requests")}</span>
          <span className={`admin-tab-count ${stats.pendingRequests > 0 ? "alert" : ""}`}>
            {appData.requests.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "users"}
          className={`admin-tab-btn ${activeTab === "users" ? "active" : ""}`}
          onClick={() => handleTabSwitch("users")}
        >
          <Users size={16} />
          <span>{t("admin_tab_users")}</span>
          <span className="admin-tab-count">{appData.users.length}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "shifts"}
          className={`admin-tab-btn ${activeTab === "shifts" ? "active" : ""}`}
          onClick={() => handleTabSwitch("shifts")}
        >
          <Layers size={16} />
          <span>{t("admin_tab_shifts")}</span>
          <span className="admin-tab-count">{appData.shifts.length}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "audit"}
          className={`admin-tab-btn ${activeTab === "audit" ? "active" : ""}`}
          onClick={() => handleTabSwitch("audit")}
        >
          <Activity size={16} />
          <span>System &amp; Audit</span>
        </button>
      </div>

      {/* Unified Search + Context Filter Toolbar */}
      <div className="admin-toolbar">
        <div className="admin-search-box">
          <Search size={15} className="admin-search-icon" />
          <input
            type="search"
            className="admin-search-input"
            placeholder={
              activeTab === "events"
                ? "Search events by title, venue, or duty..."
                : activeTab === "requests"
                  ? "Search requests by event or duty..."
                  : activeTab === "users"
                    ? "Search users by name, email, or phone..."
                    : activeTab === "shifts"
                      ? "Search shifts by event, venue, or crew name..."
                      : "Search audit logs by transaction ID, type, or status..."
            }
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <div className="admin-filter-chips">
          {activeTab === "events" &&
            ["all", "Published", "Pending approval", "Rejected"].map((st) => (
              <button
                key={st}
                type="button"
                className={`filter-role-chip ${eventStatusFilter === st ? "active" : ""}`}
                onClick={() => setEventStatusFilter(st)}
              >
                {st === "all" ? "All" : st}
              </button>
            ))}

          {activeTab === "requests" &&
            ["all", "Pending", "Approved", "Rejected"].map((st) => (
              <button
                key={st}
                type="button"
                className={`filter-role-chip ${requestStatusFilter === st ? "active" : ""}`}
                onClick={() => setRequestStatusFilter(st)}
              >
                {st === "all" ? "All" : st}
              </button>
            ))}

          {activeTab === "users" &&
            [
              { key: "all", label: "All" },
              { key: "worker", label: "Crew" },
              { key: "organizer", label: "Organizers" },
              { key: "admin", label: "Admins" },
              { key: "unverified", label: "Unverified" },
              { key: "suspended", label: "Suspended" },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                className={`filter-role-chip ${userRoleFilter === item.key ? "active" : ""}`}
                onClick={() => setUserRoleFilter(item.key)}
              >
                {item.label}
              </button>
            ))}

          {activeTab === "shifts" &&
            ["all", "Assigned", "Accepted", "Reporting", "Completed", "Did Not Attend", "Cancelled"].map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  className={`filter-role-chip ${shiftStatusFilter === st ? "active" : ""}`}
                  onClick={() => setShiftStatusFilter(st)}
                >
                  {st === "all" ? "All" : st}
                </button>
              )
            )}

          {activeTab === "audit" && (
            <Button
              variant="outline"
              size="sm"
              icon={<RefreshCw size={13} className={auditLoading ? "animate-spin" : ""} />}
              onClick={loadDiagnostics}
              disabled={auditLoading}
            >
              Reload Diagnostics
            </Button>
          )}
        </div>
      </div>

      {/* ====================================================================
          TAB 1: EVENTS MANAGEMENT
          ==================================================================== */}
      {activeTab === "events" && (
        <>
          <div className="admin-table-container admin-desktop-table">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Event &amp; Organizer</th>
                  <th>Schedule &amp; Duty</th>
                  <th>Crew Capacity</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredEvents.map((event) => {
                  const organizer = event.owner_id ? userLookup.get(event.owner_id) : null;
                  const pct = event.required
                    ? Math.min(100, Math.round((event.assigned / event.required) * 100))
                    : 0;
                  const isBusy = busyId === event.id;
                  return (
                    <tr key={event.id}>
                      <td>
                        <strong>{event.title}</strong>
                        <div className="table-subtext">
                          {event.venue}
                          {organizer ? ` · By ${organizer.name}` : ""}
                        </div>
                        {event.checkin_code && (
                          <div className="table-subtext">
                            <KeyRound size={11} style={{ verticalAlign: "middle", marginRight: 4 }} />
                            Check-in: <code>{event.checkin_code}</code>
                          </div>
                        )}
                      </td>
                      <td>
                        <div>
                          {formatDate(event.date)} · {formatTime(event.time)}
                        </div>
                        <div className="table-subtext">{event.duty}</div>
                      </td>
                      <td>
                        <div className="admin-capacity-cell">
                          <span>
                            <strong>{event.assigned}</strong> / {event.required} crew ({pct}%)
                          </span>
                          <div className="admin-mini-progress">
                            <div className="admin-mini-progress-fill" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      </td>
                      <td>
                        <Badge status={event.status} />
                      </td>
                      <td className="text-right">
                        <div className="table-actions-row">
                          {event.status !== "Published" && (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={isBusy}
                              icon={<CheckCircle size={14} className="text-emerald" />}
                              onClick={() => handleApproveEvent(event.id)}
                            >
                              Approve
                            </Button>
                          )}
                          {event.status !== "Rejected" && (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={isBusy}
                              icon={<XCircle size={14} className="text-amber" />}
                              onClick={() => handleRejectEvent(event.id)}
                            >
                              Reject
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={isBusy}
                            icon={<Trash2 size={14} className="text-danger" />}
                            onClick={() => handleDeleteEvent(event.id)}
                          >
                            Delete
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredEvents.length === 0 && (
                  <tr>
                    <td colSpan={5} className="text-center py-6 muted-text">
                      No events match the current filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="admin-mobile-cards">
            {filteredEvents.map((event) => {
              const organizer = event.owner_id ? userLookup.get(event.owner_id) : null;
              const isBusy = busyId === event.id;
              return (
                <Card key={event.id} variant="default" className="admin-mobile-card">
                  <div className="admin-mobile-card-head">
                    <div>
                      <h4>{event.title}</h4>
                      <span className="table-subtext">
                        <MapPin size={12} /> {event.venue}
                        {organizer ? ` · ${organizer.name}` : ""}
                      </span>
                    </div>
                    <Badge status={event.status} />
                  </div>
                  <div className="admin-mobile-card-meta">
                    <span>
                      <Calendar size={13} /> {formatDate(event.date)}
                    </span>
                    <span>
                      <Clock size={13} /> {formatTime(event.time)}
                    </span>
                    <span>
                      <Users size={13} /> {event.assigned} / {event.required} crew
                    </span>
                  </div>
                  <div className="admin-mobile-card-actions">
                    {event.status !== "Published" && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={isBusy}
                        icon={<CheckCircle size={14} />}
                        onClick={() => handleApproveEvent(event.id)}
                      >
                        Approve
                      </Button>
                    )}
                    {event.status !== "Rejected" && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isBusy}
                        icon={<XCircle size={14} />}
                        onClick={() => handleRejectEvent(event.id)}
                      >
                        Reject
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={isBusy}
                      icon={<Trash2 size={14} className="text-danger" />}
                      onClick={() => handleDeleteEvent(event.id)}
                    >
                      Delete
                    </Button>
                  </div>
                </Card>
              );
            })}
            {filteredEvents.length === 0 && (
              <Card variant="default" className="admin-mobile-card text-center muted-text">
                No events match the current filter.
              </Card>
            )}
          </div>
        </>
      )}

      {/* ====================================================================
          TAB 2: STAFFING REQUESTS
          ==================================================================== */}
      {activeTab === "requests" && (
        <>
          <div className="admin-table-container admin-desktop-table">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Additional Crew &amp; Duty</th>
                  <th>Requested On</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredRequests.map((req) => {
                  const event = appData.events.find((e) => e.id === req.eventId);
                  const isBusy = busyId === req.id;
                  return (
                    <tr key={req.id}>
                      <td>
                        <strong>{event?.title || req.eventId}</strong>
                        {event?.venue && <div className="table-subtext">{event.venue}</div>}
                      </td>
                      <td>
                        <strong>+{req.quantity}</strong> ({req.duty})
                      </td>
                      <td>{formatDate(req.createdAt)}</td>
                      <td>
                        <Badge status={req.status} />
                      </td>
                      <td className="text-right">
                        <div className="table-actions-row">
                          {req.status === "Pending" && (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={isBusy}
                                icon={<CheckCircle size={14} className="text-emerald" />}
                                onClick={() => handleApproveRequest(req.id)}
                              >
                                Approve
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={isBusy}
                                icon={<XCircle size={14} className="text-amber" />}
                                onClick={() => handleRejectRequest(req.id)}
                              >
                                Reject
                              </Button>
                            </>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={isBusy}
                            icon={<Trash2 size={14} className="text-danger" />}
                            onClick={() => handleDeleteRequest(req.id)}
                          >
                            Remove
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredRequests.length === 0 && (
                  <tr>
                    <td colSpan={5} className="text-center py-6 muted-text">
                      No staffing requests match the current filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="admin-mobile-cards">
            {filteredRequests.map((req) => {
              const event = appData.events.find((e) => e.id === req.eventId);
              const isBusy = busyId === req.id;
              return (
                <Card key={req.id} variant="default" className="admin-mobile-card">
                  <div className="admin-mobile-card-head">
                    <div>
                      <h4>{event?.title || req.eventId}</h4>
                      <span className="table-subtext">
                        +{req.quantity} crew ({req.duty})
                      </span>
                    </div>
                    <Badge status={req.status} />
                  </div>
                  <div className="admin-mobile-card-meta">
                    <span>
                      <Calendar size={13} /> {formatDate(req.createdAt)}
                    </span>
                  </div>
                  <div className="admin-mobile-card-actions">
                    {req.status === "Pending" && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={isBusy}
                          icon={<CheckCircle size={14} />}
                          onClick={() => handleApproveRequest(req.id)}
                        >
                          Approve
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={isBusy}
                          icon={<XCircle size={14} />}
                          onClick={() => handleRejectRequest(req.id)}
                        >
                          Reject
                        </Button>
                      </>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={isBusy}
                      icon={<Trash2 size={14} className="text-danger" />}
                      onClick={() => handleDeleteRequest(req.id)}
                    >
                      Remove
                    </Button>
                  </div>
                </Card>
              );
            })}
            {filteredRequests.length === 0 && (
              <Card variant="default" className="admin-mobile-card text-center muted-text">
                No staffing requests match the current filter.
              </Card>
            )}
          </div>
        </>
      )}

      {/* ====================================================================
          TAB 3: USERS & VERIFICATION
          ==================================================================== */}
      {activeTab === "users" && (
        <>
          <div className="admin-table-container admin-desktop-table">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>User &amp; Contact</th>
                  <th>Role</th>
                  <th>Verification &amp; Status</th>
                  <th className="text-right">Admin Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((user) => {
                  const isSuspended = Boolean(
                    user.suspendedUntil && new Date(user.suspendedUntil) > new Date()
                  );
                  const isBusy = busyId === user.id;
                  return (
                    <tr key={user.id}>
                      <td>
                        <strong>{user.name}</strong>
                        <div className="table-subtext">
                          {user.email}
                          {user.phone ? ` · ${user.phone}` : ""}
                        </div>
                      </td>
                      <td>
                        {user.id === "admin-root" ? (
                          <Badge status={user.role} />
                        ) : (
                          <select
                            className="shift-status-select"
                            value={user.role}
                            disabled={isBusy}
                            onChange={(e) => handleRoleChange(user.id, e.target.value as Role)}
                          >
                            <option value="worker">worker</option>
                            <option value="organizer">organizer</option>
                            <option value="admin">admin</option>
                          </select>
                        )}
                      </td>
                      <td>
                        {isSuspended ? (
                          <span className="badge badge-cancelled">
                            <span className="badge-dot" />
                            Suspended
                          </span>
                        ) : user.verified ? (
                          <span className="badge badge-published">
                            <span className="badge-dot" />
                            Verified
                          </span>
                        ) : (
                          <span className="badge badge-pending-approval">
                            <span className="badge-dot" />
                            Unverified
                          </span>
                        )}
                      </td>
                      <td className="text-right">
                        {user.id === "admin-root" ? (
                          <span className="table-subtext">Root Administrator</span>
                        ) : (
                          <div className="table-actions-row">
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={isBusy}
                              icon={
                                <BadgeCheck
                                  size={14}
                                  className={user.verified ? "text-emerald" : "text-purple"}
                                />
                              }
                              onClick={() => handleToggleVerifyUser(user.id, Boolean(user.verified))}
                            >
                              {user.verified ? "Unverify" : "Verify"}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={isBusy}
                              icon={<Ban size={14} className="text-amber" />}
                              onClick={() => handleToggleSuspendUser(user.id, isSuspended)}
                            >
                              {isSuspended ? "Unsuspend" : "Suspend"}
                            </Button>
                            {user.role !== "admin" && (
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={isBusy}
                                icon={<Trash2 size={14} className="text-danger" />}
                                onClick={() => handleDeleteUser(user.id)}
                              >
                                Remove
                              </Button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filteredUsers.length === 0 && (
                  <tr>
                    <td colSpan={4} className="text-center py-6 muted-text">
                      No user accounts match the current filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="admin-mobile-cards">
            {filteredUsers.map((user) => {
              const isSuspended = Boolean(
                user.suspendedUntil && new Date(user.suspendedUntil) > new Date()
              );
              const isBusy = busyId === user.id;
              return (
                <Card key={user.id} variant="default" className="admin-mobile-card">
                  <div className="admin-mobile-card-head">
                    <div>
                      <h4>{user.name}</h4>
                      <span className="table-subtext">{user.email}</span>
                    </div>
                    {isSuspended ? (
                      <span className="badge badge-cancelled">Suspended</span>
                    ) : user.verified ? (
                      <span className="badge badge-published">Verified</span>
                    ) : (
                      <span className="badge badge-pending-approval">Unverified</span>
                    )}
                  </div>
                  <div className="admin-mobile-card-meta">
                    <span>Role: {user.role}</span>
                    {user.phone && (
                      <span>
                        <Phone size={12} /> {user.phone}
                      </span>
                    )}
                  </div>
                  {user.id !== "admin-root" && (
                    <div className="admin-mobile-card-actions">
                      <select
                        className="shift-status-select"
                        value={user.role}
                        disabled={isBusy}
                        onChange={(e) => handleRoleChange(user.id, e.target.value as Role)}
                      >
                        <option value="worker">worker</option>
                        <option value="organizer">organizer</option>
                        <option value="admin">admin</option>
                      </select>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={isBusy}
                        icon={<BadgeCheck size={14} />}
                        onClick={() => handleToggleVerifyUser(user.id, Boolean(user.verified))}
                      >
                        {user.verified ? "Unverify" : "Verify"}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isBusy}
                        icon={<Ban size={14} />}
                        onClick={() => handleToggleSuspendUser(user.id, isSuspended)}
                      >
                        {isSuspended ? "Unsuspend" : "Suspend"}
                      </Button>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        </>
      )}

      {/* ====================================================================
          TAB 4: SHIFT ROSTER & BRIEFINGS AUDIT
          ==================================================================== */}
      {activeTab === "shifts" && (
        <>
          <div className="admin-table-container admin-desktop-table">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Shift &amp; Assigned Crew</th>
                  <th>Venue</th>
                  <th>Schedule</th>
                  <th>Duty &amp; Lead</th>
                  <th>Status</th>
                  <th className="text-right">Update Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredShifts.map((shift) => {
                  const crew = getCrewForShift(shift.worker_id);
                  const isBusy = busyId === shift.id;
                  return (
                    <tr key={shift.id}>
                      <td>
                        <strong>{shift.title}</strong>
                        <div className="table-subtext">
                          Crew: {crew ? `${crew.name}${crew.phone ? ` (${crew.phone})` : ""}` : shift.worker_id}
                        </div>
                      </td>
                      <td>
                        <div>{shift.venue}</div>
                        <div className="table-subtext">{shift.address}</div>
                      </td>
                      <td>
                        <div>{formatDate(shift.date)}</div>
                        <div className="table-subtext">
                          {shift.reporting} - {shift.endTime}
                        </div>
                      </td>
                      <td>
                        <div>{shift.duty}</div>
                        <div className="table-subtext">Lead: {shift.supervisor}</div>
                      </td>
                      <td>
                        <Badge status={shift.status} />
                      </td>
                      <td className="text-right">
                        <select
                          className="shift-status-select"
                          value={shift.status}
                          disabled={isBusy}
                          onChange={(e) =>
                            handleShiftStatusChange(shift.id, e.target.value as ShiftStatus)
                          }
                        >
                          <option value="Assigned">Assigned</option>
                          <option value="Accepted">Accepted</option>
                          <option value="Reporting">Reporting</option>
                          <option value="Completed">Completed</option>
                          <option value="Did Not Attend">Did Not Attend</option>
                          <option value="Cancelled">Cancelled</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
                {filteredShifts.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-center py-6 muted-text">
                      No shifts match the current filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="admin-mobile-cards">
            {filteredShifts.map((shift) => {
              const crew = getCrewForShift(shift.worker_id);
              const isBusy = busyId === shift.id;
              return (
                <Card key={shift.id} variant="default" className="admin-mobile-card">
                  <div className="admin-mobile-card-head">
                    <div>
                      <h4>{shift.title}</h4>
                      <span className="table-subtext">
                        {crew ? `${crew.name}${crew.phone ? ` · ${crew.phone}` : ""}` : shift.worker_id}
                      </span>
                    </div>
                    <Badge status={shift.status} />
                  </div>
                  <div className="admin-mobile-card-meta">
                    <span>
                      <MapPin size={12} /> {shift.venue}
                    </span>
                    <span>
                      <Calendar size={12} /> {formatDate(shift.date)} ({shift.reporting})
                    </span>
                  </div>
                  <div className="admin-mobile-card-actions">
                    <select
                      className="shift-status-select"
                      value={shift.status}
                      disabled={isBusy}
                      onChange={(e) =>
                        handleShiftStatusChange(shift.id, e.target.value as ShiftStatus)
                      }
                    >
                      <option value="Assigned">Assigned</option>
                      <option value="Accepted">Accepted</option>
                      <option value="Reporting">Reporting</option>
                      <option value="Completed">Completed</option>
                      <option value="Did Not Attend">Did Not Attend</option>
                      <option value="Cancelled">Cancelled</option>
                    </select>
                  </div>
                </Card>
              );
            })}
          </div>
        </>
      )}

      {/* ====================================================================
          TAB 5: SYSTEM DIAGNOSTICS & AUDIT LOGS
          ==================================================================== */}
      {activeTab === "audit" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          {systemHealth && (
            <div className="admin-health-grid">
              <Card variant="default" className="admin-health-tile">
                <span className="dashboard-eyebrow">SYSTEM STATUS</span>
                <h3 className="text-emerald" style={{ margin: "4px 0" }}>
                  {systemHealth.status.toUpperCase()}
                </h3>
                <span className="table-subtext">Uptime: {systemHealth.uptimeSeconds}s</span>
              </Card>
              <Card variant="default" className="admin-health-tile">
                <span className="dashboard-eyebrow">DATABASE ENGINE</span>
                <h3 style={{ margin: "4px 0" }}>{systemHealth.databaseMode}</h3>
                <span className="table-subtext">Real-time sync active</span>
              </Card>
              <Card variant="default" className="admin-health-tile">
                <span className="dashboard-eyebrow">FINANCE LEDGER</span>
                <h3 style={{ margin: "4px 0" }}>
                  {systemHealth.counts.organizerPayments} In · {systemHealth.counts.crewPayouts} Out
                </h3>
                <span className="table-subtext">Collections &amp; crew payouts</span>
              </Card>
              <Card variant="default" className="admin-health-tile">
                <span className="dashboard-eyebrow">AUDIT TRAIL</span>
                <h3 style={{ margin: "4px 0" }}>{systemHealth.counts.auditLogs} Events</h3>
                <span className="table-subtext">Immutable status transitions</span>
              </Card>
              <Card variant="default" className="admin-health-tile">
                <span className="dashboard-eyebrow">GEMINI AI</span>
                <h3 style={{ margin: "4px 0" }}>
                  {systemHealth.gemini?.configured ? "Ready" : "Not Configured"}
                </h3>
                <span className="table-subtext">
                  Model: {systemHealth.gemini?.model || "gemini-2.5-flash"}
                </span>
              </Card>
              <Card variant="default" className="admin-health-tile">
                <span className="dashboard-eyebrow">N8N AUTOMATION</span>
                <h3 style={{ margin: "4px 0" }}>
                  {systemHealth.n8n?.enabled && systemHealth.n8n?.configured ? "Enabled" : "Standby"}
                </h3>
                <span className="table-subtext">
                  Delivered: {systemHealth.n8n?.outboxStats?.delivered ?? 0} · Failed:{" "}
                  {systemHealth.n8n?.outboxStats?.failed ?? 0}
                </span>
              </Card>
            </div>
          )}

          {/* AI Admin Financial & Operations Report Assistant */}
          <Card variant="default">
            <div className="section-header-row" style={{ flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
                  <Sparkles size={17} color="#6D28D9" />
                  <span>Gemini AI Admin Report Assistant</span>
                </h3>
                <p style={{ margin: "4px 0 0", fontSize: "0.82rem", color: "#64748B" }}>
                  Summarizes aggregated collections, crew wage liabilities, 5% gross commission, and payout trends without exposing worker PII.
                </p>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={n8nBusy}
                  icon={<RefreshCw size={14} />}
                  onClick={async () => {
                    setN8nBusy(true);
                    try {
                      const res = await api.retryN8nOutbox();
                      showToast(`Processed ${res.processedCount} pending n8n outbox events.`, "success");
                      await loadDiagnostics();
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : "Outbox retry failed.", "error");
                    } finally {
                      setN8nBusy(false);
                    }
                  }}
                >
                  Retry n8n Outbox
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={n8nBusy}
                  icon={<Send size={14} />}
                  onClick={async () => {
                    setN8nBusy(true);
                    try {
                      await api.sendN8nTest();
                      showToast("Dispatched test automation event to n8n outbox.", "success");
                      await loadDiagnostics();
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : "n8n test failed.", "error");
                    } finally {
                      setN8nBusy(false);
                    }
                  }}
                >
                  Test n8n Webhook
                </Button>
              </div>
            </div>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
              <div style={{ flex: 1, minWidth: 240 }}>
                <Input
                  label="Report Question"
                  value={aiQuestion}
                  onChange={(e) => setAiQuestion(e.target.value)}
                  placeholder="Summarize collections, pending payouts, or cancellation trends..."
                />
              </div>
              <Button
                type="button"
                variant="primary"
                className="btn-purple-gradient"
                loading={aiReportLoading}
                icon={<Sparkles size={15} />}
                onClick={async () => {
                  setAiReportLoading(true);
                  try {
                    const res = await api.generateAiAdminReportSummary(aiQuestion);
                    setAiReportSummary(res);
                    showToast("AI financial & operations summary generated.", "success");
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : "AI report summary failed.", "error");
                  } finally {
                    setAiReportLoading(false);
                  }
                }}
              >
                Generate AI Summary
              </Button>
            </div>

            {aiReportSummary && (
              <div className="ai-preview-box" style={{ marginTop: 14 }}>
                <p style={{ margin: "0 0 8px", fontWeight: 600 }}>
                  {aiReportSummary.summary.executiveSummary}
                </p>
                {aiReportSummary.summary.highlights.length > 0 && (
                  <ul style={{ margin: "0 0 8px 18px", fontSize: "0.85rem" }}>
                    {aiReportSummary.summary.highlights.map((h, idx) => (
                      <li key={idx}>{h}</li>
                    ))}
                  </ul>
                )}
                {aiReportSummary.summary.riskAlerts.length > 0 && (
                  <div style={{ fontSize: "0.84rem", color: "#B45309" }}>
                    <strong>Risk Alerts:</strong> {aiReportSummary.summary.riskAlerts.join(" · ")}
                  </div>
                )}
              </div>
            )}
          </Card>

          <div className="admin-table-container">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Type</th>
                  <th>Transaction ID</th>
                  <th>Transition</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {filteredAuditLogs.map((log) => (
                  <tr key={log.id}>
                    <td>{new Date(log.created_at).toLocaleString("en-IN")}</td>
                    <td>{log.transaction_type}</td>
                    <td>
                      <code>{log.transaction_id}</code>
                    </td>
                    <td>
                      <span className="muted-text">{log.previous_status || "NEW"}</span> &rarr;{" "}
                      <strong>{log.new_status}</strong>
                    </td>
                    <td>
                      <span className="badge badge-verified">{log.change_source}</span>
                    </td>
                  </tr>
                ))}
                {filteredAuditLogs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="text-center py-6 muted-text">
                      {auditLoading
                        ? "Loading audit trail..."
                        : "No financial or administrative audit logs match."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Add Platform Event */}
      <Modal
        isOpen={isAddEventModalOpen}
        onClose={() => setIsAddEventModalOpen(false)}
        title="Add Platform Event"
        description="Create a published platform event listing directly in SANGAM."
      >
        <form onSubmit={handleCreatePlatformEvent} className="form-stack">
          <Input
            label="Event Name *"
            placeholder="e.g. Bengaluru Innovation Expo 2026"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            required
          />
          <Input
            label="Venue & Area *"
            placeholder="e.g. BIEC, Tumkur Road, Bengaluru"
            value={newVenue}
            onChange={(e) => setNewVenue(e.target.value)}
            required
          />
          <div className="modal-form-grid-2">
            <Input
              label="Date *"
              type="date"
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
              required
            />
            <Input
              label="Reporting Time *"
              type="time"
              value={newTime}
              onChange={(e) => setNewTime(e.target.value)}
              required
            />
          </div>
          <div className="modal-form-grid-2">
            <Select
              label="Primary Duty *"
              value={newDuty}
              onChange={(e) => setNewDuty(e.target.value)}
              options={DUTIES}
            />
            <Input
              label="Crew Required *"
              type="number"
              min="1"
              value={newRequired}
              onChange={(e) => setNewRequired(e.target.value)}
              required
            />
          </div>
          <Textarea
            label="Crew Briefing (Optional)"
            placeholder="Reporting gate, dress code, supervisor contact..."
            value={newBriefing}
            onChange={(e) => setNewBriefing(e.target.value)}
          />
          <div className="modal-actions-row">
            <Button
              variant="outline"
              type="button"
              onClick={() => setIsAddEventModalOpen(false)}
            >
              Cancel
            </Button>
            <Button variant="primary" type="submit" loading={isSubmittingEvent} disabled={isSubmittingEvent}>
              Publish Event
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
