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
  BadgeCheck,
  Ban,
  Search,
  RefreshCw,
  MapPin,
  Phone,
  Sparkles,
  Send,
  Mail,
  Clock,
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
import { Modal } from "../components/common/Modal";
import { Input, Textarea } from "../components/common/Input";
import { Select } from "../components/common/Select";

type AdminTab = "users" | "events" | "requests" | "shifts" | "audit";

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

  const [activeTab, setActiveTab] = useState<AdminTab>("users");
  const [searchQuery, setSearchQuery] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState<string>("all");
  const [eventStatusFilter, setEventStatusFilter] = useState<string>("all");
  const [requestStatusFilter, setRequestStatusFilter] = useState<string>("all");
  const [shiftStatusFilter, setShiftStatusFilter] = useState<string>("all");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isAutoVerifying, setIsAutoVerifying] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isAddEventModalOpen, setIsAddEventModalOpen] = useState(false);

  const [auditLogs, setAuditLogs] = useState<PaymentAuditLogItem[]>([]);
  const [systemHealth, setSystemHealth] = useState<SystemHealthInfo | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [aiQuestion, setAiQuestion] = useState(
    "Summarize collections, crew liabilities, payouts, and operational risks."
  );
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

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await refreshState();
      if (activeTab === "audit") await loadDiagnostics();
      showToast("Admin console synced with latest live data.", "success");
    } catch {
      showToast("Could not refresh data.", "error");
    } finally {
      setIsRefreshing(false);
    }
  };

  const stats = useMemo(() => {
    const publishedEvents = appData.events.filter((e) => e.status === "Published").length;
    const pendingRequests = appData.requests.filter((r) => r.status === "Pending").length;
    const activeShifts = appData.shifts.filter((s) =>
      ["Assigned", "Accepted", "Reporting"].includes(s.status)
    ).length;
    const unverifiedUsers = appData.users.filter(
      (u) => !u.verified && u.id !== "admin-root"
    ).length;
    return { publishedEvents, pendingRequests, activeShifts, unverifiedUsers };
  }, [appData]);

  const usersById = useMemo(() => {
    const map = new Map<string, (typeof appData.users)[number]>();
    for (const u of appData.users) map.set(u.id, u);
    return map;
  }, [appData.users]);

  const eventsById = useMemo(() => {
    const map = new Map<string, (typeof appData.events)[number]>();
    for (const e of appData.events) map.set(e.id, e);
    return map;
  }, [appData.events]);

  const cleanQuery = searchQuery.trim().toLowerCase();

  const filteredUsers = useMemo(() => {
    return appData.users.filter((u) => {
      const isSuspended = Boolean(u.suspended_until && new Date(u.suspended_until) > new Date());
      if (userRoleFilter === "unverified" && (u.verified || u.id === "admin-root")) return false;
      if (userRoleFilter === "suspended" && !isSuspended) return false;
      if (
        ["worker", "organizer", "admin"].includes(userRoleFilter) &&
        u.role !== userRoleFilter
      ) {
        return false;
      }
      if (!cleanQuery) return true;
      return [u.name, u.email, u.phone, u.role]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(cleanQuery));
    });
  }, [appData.users, userRoleFilter, cleanQuery]);

  const filteredEvents = useMemo(() => {
    return appData.events.filter((e) => {
      if (eventStatusFilter !== "all" && e.status !== eventStatusFilter) return false;
      if (!cleanQuery) return true;
      return [e.title, e.venue, e.duty, e.status]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(cleanQuery));
    });
  }, [appData.events, eventStatusFilter, cleanQuery]);

  const filteredRequests = useMemo(() => {
    return appData.requests.filter((r) => {
      if (requestStatusFilter !== "all" && r.status !== requestStatusFilter) return false;
      if (!cleanQuery) return true;
      const evt = eventsById.get(r.eventId);
      return [evt?.title, r.duty, r.status, r.eventId]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(cleanQuery));
    });
  }, [appData.requests, requestStatusFilter, cleanQuery, eventsById]);

  const filteredShifts = useMemo(() => {
    return appData.shifts.filter((s) => {
      if (shiftStatusFilter !== "all" && s.status !== shiftStatusFilter) return false;
      if (!cleanQuery) return true;
      const crew = s.worker_id ? usersById.get(s.worker_id) : undefined;
      return [s.title, s.venue, s.duty, s.status, crew?.name, crew?.phone]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(cleanQuery));
    });
  }, [appData.shifts, shiftStatusFilter, cleanQuery, usersById]);

  // Keep selected item valid on tab/filter change
  const selectedUser =
    filteredUsers.find((u) => u.id === selectedId) || filteredUsers[0] || null;
  const selectedEvent =
    filteredEvents.find((e) => e.id === selectedId) || filteredEvents[0] || null;
  const selectedRequest =
    filteredRequests.find((r) => r.id === selectedId) || filteredRequests[0] || null;
  const selectedShift =
    filteredShifts.find((s) => s.id === selectedId) || filteredShifts[0] || null;

  if (!currentUser) {
    return (
      <div className="dashboard-page-container">
        <Card variant="elevated" className="access-restricted-card">
          <div className="restriction-icon-bubble">
            <Shield size={36} />
          </div>
          <h2 className="restriction-title">Admin Console Restricted</h2>
          <p className="restriction-text">
            You must be logged in with Administrator credentials to manage users and event workflows.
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

  const handleTabSwitch = (tab: AdminTab) => {
    setActiveTab(tab);
    setSelectedId(null);
    setSearchQuery("");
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
      showToast("Could not update suspension.", "error");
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
      setSelectedId(null);
      showToast("User account removed.", "info");
    } catch {
      showToast("Could not remove user.", "error");
    } finally {
      setBusyId(null);
    }
  };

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
      setSelectedId(null);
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
      showToast("Staffing request approved!", "success");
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
      setSelectedId(null);
      showToast("Request removed.", "info");
    } catch {
      showToast("Could not delete request.", "error");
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
        crew_briefing: newBriefing.trim() || undefined,
      });
      setIsAddEventModalOpen(false);
      setNewTitle("");
      setNewVenue("");
      setNewDate("");
      setNewTime("");
      setNewBriefing("");
      showToast("Platform event published!", "success");
      setActiveTab("events");
    } catch {
      showToast("Could not create event.", "error");
    } finally {
      setIsSubmittingEvent(false);
    }
  };

  return (
    <div className="dashboard-page-container adm-page">
      {/* Top Bar: Title + Centered Dark Pill Nav + Primary Actions */}
      <div className="adm-topbar">
        <div>
          <h1 className="adm-heading">{t("dash_admin_title") || "Admin Console"}</h1>
          <p className="adm-subheading">
            Manage users, events, requests, shifts, and automation in one place.
          </p>
        </div>

        <nav className="adm-pill-nav" role="tablist" aria-label="Admin sections">
          {(
            [
              { key: "users", label: "Users", count: appData.users.length },
              { key: "events", label: "Events", count: appData.events.length },
              { key: "requests", label: "Requests", count: appData.requests.length },
              { key: "shifts", label: "Shifts", count: appData.shifts.length },
              { key: "audit", label: "Audit & AI", count: null },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.key}
              className={`adm-pill-btn ${activeTab === tab.key ? "active" : ""}`}
              onClick={() => handleTabSwitch(tab.key)}
            >
              <span>{tab.label}</span>
              {tab.count !== null && <span className="adm-pill-count">{tab.count}</span>}
            </button>
          ))}
        </nav>

        <div className="adm-topbar-actions">
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={isAutoVerifying}
            icon={<BadgeCheck size={14} />}
            onClick={async () => {
              setIsAutoVerifying(true);
              try {
                const res = await api.autoVerifyUsers();
                await refreshState();
                showToast(
                  res.verifiedCount > 0
                    ? `Auto-verified ${res.verifiedCount} eligible user(s) via API checks!`
                    : `Checked ${res.checkedCount} unverified account(s) — none eligible yet.`,
                  res.verifiedCount > 0 ? "success" : "info"
                );
              } catch (err) {
                showToast(
                  err instanceof Error ? err.message : "Auto-verification failed.",
                  "error"
                );
              } finally {
                setIsAutoVerifying(false);
              }
            }}
          >
            Auto-Verify
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={isRefreshing}
            icon={<RefreshCw size={14} />}
            onClick={handleRefresh}
          >
            Sync
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            icon={<IndianRupee size={14} />}
            onClick={() => navigate("/admin/event-payments")}
          >
            Payments
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            className="btn-purple-gradient"
            icon={<Plus size={14} />}
            onClick={() => setIsAddEventModalOpen(true)}
          >
            Add Event
          </Button>
        </div>
      </div>

      {/* 4 Clean KPI Cards */}
      <div className="adm-kpi-grid">
        <button
          type="button"
          className={`adm-kpi-card ${activeTab === "users" ? "is-active" : ""}`}
          onClick={() => handleTabSwitch("users")}
        >
          <div className="adm-kpi-top">
            <span>Total Users</span>
            <Users size={16} />
          </div>
          <strong>{appData.users.length}</strong>
          <small>{stats.unverifiedUsers} awaiting verification</small>
        </button>

        <button
          type="button"
          className={`adm-kpi-card ${activeTab === "events" ? "is-active" : ""}`}
          onClick={() => handleTabSwitch("events")}
        >
          <div className="adm-kpi-top">
            <span>Live Events</span>
            <Calendar size={16} />
          </div>
          <strong>{stats.publishedEvents}</strong>
          <small>{appData.events.length} total listings</small>
        </button>

        <button
          type="button"
          className={`adm-kpi-card ${activeTab === "requests" ? "is-active" : ""}`}
          onClick={() => handleTabSwitch("requests")}
        >
          <div className="adm-kpi-top">
            <span>Pending Requests</span>
            <Layers size={16} />
          </div>
          <strong>{stats.pendingRequests}</strong>
          <small>{appData.requests.length} total requests</small>
        </button>

        <button
          type="button"
          className={`adm-kpi-card ${activeTab === "shifts" ? "is-active" : ""}`}
          onClick={() => handleTabSwitch("shifts")}
        >
          <div className="adm-kpi-top">
            <span>Active Shifts</span>
            <Clock size={16} />
          </div>
          <strong>{stats.activeShifts}</strong>
          <small>{appData.shifts.length} total assignments</small>
        </button>
      </div>

      {/* Inline Filter & Search Bar */}
      {activeTab !== "audit" && (
        <div className="adm-filter-bar">
          <div className="adm-filter-chips">
            {activeTab === "users" &&
              [
                { key: "all", label: "All Users" },
                { key: "worker", label: "Crew" },
                { key: "organizer", label: "Organizers" },
                { key: "unverified", label: "Unverified" },
                { key: "suspended", label: "Suspended" },
              ].map((f) => (
                <button
                  key={f.key}
                  type="button"
                  className={`adm-chip ${userRoleFilter === f.key ? "active" : ""}`}
                  onClick={() => {
                    setUserRoleFilter(f.key);
                    setSelectedId(null);
                  }}
                >
                  {f.label}
                </button>
              ))}

            {activeTab === "events" &&
              ["all", "Published", "Pending", "Rejected"].map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`adm-chip ${eventStatusFilter === st ? "active" : ""}`}
                  onClick={() => {
                    setEventStatusFilter(st);
                    setSelectedId(null);
                  }}
                >
                  {st === "all" ? "All Events" : st}
                </button>
              ))}

            {activeTab === "requests" &&
              ["all", "Pending", "Approved", "Rejected"].map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`adm-chip ${requestStatusFilter === st ? "active" : ""}`}
                  onClick={() => {
                    setRequestStatusFilter(st);
                    setSelectedId(null);
                  }}
                >
                  {st === "all" ? "All Requests" : st}
                </button>
              ))}

            {activeTab === "shifts" &&
              ["all", "Assigned", "Accepted", "Reporting", "Completed", "Cancelled"].map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`adm-chip ${shiftStatusFilter === st ? "active" : ""}`}
                  onClick={() => {
                    setShiftStatusFilter(st);
                    setSelectedId(null);
                  }}
                >
                  {st === "all" ? "All Shifts" : st}
                </button>
              ))}
          </div>

          <div className="adm-search-box">
            <Search size={15} />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Search ${activeTab}...`}
            />
          </div>
        </div>
      )}

      {/* Split Master-Detail Panel: Users */}
      {activeTab === "users" && (
        <div className="adm-split-shell">
          <div className="adm-list-pane">
            {filteredUsers.map((u) => {
              const isSelected = selectedUser?.id === u.id;
              return (
                <button
                  key={u.id}
                  type="button"
                  className={`adm-list-row ${isSelected ? "active" : ""}`}
                  onClick={() => setSelectedId(u.id)}
                >
                  <span className="adm-avatar">
                    {(u.name || "U").slice(0, 2).toUpperCase()}
                  </span>
                  <div className="adm-row-main">
                    <strong>{u.name}</strong>
                    <small>{u.email || u.phone || u.role}</small>
                  </div>
                  <span className="adm-row-pill">{u.role}</span>
                </button>
              );
            })}
            {filteredUsers.length === 0 && (
              <div className="adm-list-empty">No users match this filter.</div>
            )}
          </div>

          <div className="adm-detail-pane">
            {selectedUser ? (() => {
              const isSuspended = Boolean(
                selectedUser.suspended_until &&
                  new Date(selectedUser.suspended_until) > new Date()
              );
              const isRootAdmin = selectedUser.id === "admin-root";
              const isBusy = busyId === selectedUser.id;
              return (
                <div className="adm-detail-content">
                  <div className="adm-detail-head">
                    <div>
                      <h2 className="adm-detail-title">{selectedUser.name}</h2>
                      <p className="adm-detail-sub">
                        <Mail size={13} /> {selectedUser.email || "No email"}
                      </p>
                    </div>
                    <Badge
                      status={isSuspended ? "danger" : selectedUser.verified ? "success" : "warning"}
                      label={isSuspended ? "Suspended" : selectedUser.verified ? "Verified" : "Unverified"}
                    />
                  </div>

                  <div className="adm-info-grid">
                    <div className="adm-info-box">
                      <span>Role</span>
                      <strong style={{ textTransform: "capitalize" }}>{selectedUser.role}</strong>
                    </div>
                    <div className="adm-info-box">
                      <span>Mobile / UPI</span>
                      <strong>
                        <Phone size={12} /> {selectedUser.phone || "Not provided"}
                      </strong>
                    </div>
                    <div className="adm-info-box">
                      <span>Warnings</span>
                      <strong>{selectedUser.warnings || 0}</strong>
                    </div>
                    <div className="adm-info-box">
                      <span>User ID</span>
                      <strong style={{ fontSize: "0.78rem" }}>{selectedUser.id}</strong>
                    </div>
                  </div>

                  {!isRootAdmin && (
                    <div className="adm-detail-actions">
                      <select
                        className="adm-role-select"
                        value={selectedUser.role}
                        disabled={isBusy}
                        onChange={(e) =>
                          handleRoleChange(selectedUser.id, e.target.value as Role)
                        }
                      >
                        <option value="worker">Crew (Worker)</option>
                        <option value="organizer">Organizer</option>
                        <option value="admin">Administrator</option>
                      </select>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        loading={isBusy}
                        icon={<BadgeCheck size={14} />}
                        onClick={() =>
                          handleToggleVerifyUser(selectedUser.id, Boolean(selectedUser.verified))
                        }
                      >
                        {selectedUser.verified ? "Remove Verify" : "Verify Account"}
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        loading={isBusy}
                        icon={<Ban size={14} />}
                        onClick={() => handleToggleSuspendUser(selectedUser.id, isSuspended)}
                      >
                        {isSuspended ? "Lift Suspension" : "Suspend 7d"}
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        loading={isBusy}
                        icon={<Trash2 size={14} />}
                        onClick={() => handleDeleteUser(selectedUser.id)}
                      >
                        Remove
                      </Button>
                    </div>
                  )}
                </div>
              );
            })() : (
              <div className="adm-detail-empty">Select a user from the list to manage.</div>
            )}
          </div>
        </div>
      )}

      {/* Split Master-Detail Panel: Events */}
      {activeTab === "events" && (
        <div className="adm-split-shell">
          <div className="adm-list-pane">
            {filteredEvents.map((evt) => (
              <button
                key={evt.id}
                type="button"
                className={`adm-list-row ${selectedEvent?.id === evt.id ? "active" : ""}`}
                onClick={() => setSelectedId(evt.id)}
              >
                <div className="adm-row-main">
                  <strong>{evt.title}</strong>
                  <small>
                    {evt.venue} · {formatDate(evt.date)}
                  </small>
                </div>
                <span className="adm-row-pill">{evt.status}</span>
              </button>
            ))}
            {filteredEvents.length === 0 && (
              <div className="adm-list-empty">No events match this filter.</div>
            )}
          </div>

          <div className="adm-detail-pane">
            {selectedEvent ? (
              <div className="adm-detail-content">
                <div className="adm-detail-head">
                  <div>
                    <h2 className="adm-detail-title">{selectedEvent.title}</h2>
                    <p className="adm-detail-sub">
                      <MapPin size={13} /> {selectedEvent.venue}
                    </p>
                  </div>
                  <Badge status={selectedEvent.status} />
                </div>

                <div className="adm-info-grid">
                  <div className="adm-info-box">
                    <span>Date &amp; Time</span>
                    <strong>
                      {formatDate(selectedEvent.date)} · {formatTime(selectedEvent.time || "09:00")}
                    </strong>
                  </div>
                  <div className="adm-info-box">
                    <span>Primary Duty</span>
                    <strong>{selectedEvent.duty}</strong>
                  </div>
                  <div className="adm-info-box">
                    <span>Crew Slots</span>
                    <strong>
                      {selectedEvent.assigned || 0} / {selectedEvent.required || 0}
                    </strong>
                  </div>
                  <div className="adm-info-box">
                    <span>Default Rate</span>
                    <strong>
                      {selectedEvent.default_crew_rate_paise
                        ? `₹${Math.round(selectedEvent.default_crew_rate_paise / 100)}`
                        : "Role-based"}
                    </strong>
                  </div>
                </div>

                <div className="adm-detail-actions">
                  {selectedEvent.status !== "Published" && (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      className="btn-purple-gradient"
                      loading={busyId === selectedEvent.id}
                      icon={<CheckCircle size={14} />}
                      onClick={() => handleApproveEvent(selectedEvent.id)}
                    >
                      Approve &amp; Publish
                    </Button>
                  )}
                  {selectedEvent.status !== "Rejected" && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      loading={busyId === selectedEvent.id}
                      icon={<XCircle size={14} />}
                      onClick={() => handleRejectEvent(selectedEvent.id)}
                    >
                      Reject
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    loading={busyId === selectedEvent.id}
                    icon={<Trash2 size={14} />}
                    onClick={() => handleDeleteEvent(selectedEvent.id)}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            ) : (
              <div className="adm-detail-empty">Select an event to review and manage.</div>
            )}
          </div>
        </div>
      )}

      {/* Split Master-Detail Panel: Requests */}
      {activeTab === "requests" && (
        <div className="adm-split-shell">
          <div className="adm-list-pane">
            {filteredRequests.map((req) => {
              const reqEvt = eventsById.get(req.eventId);
              return (
                <button
                  key={req.id}
                  type="button"
                  className={`adm-list-row ${selectedRequest?.id === req.id ? "active" : ""}`}
                  onClick={() => setSelectedId(req.id)}
                >
                  <div className="adm-row-main">
                    <strong>{reqEvt?.title || req.eventId}</strong>
                    <small>
                      {req.duty} · {req.quantity} crew
                    </small>
                  </div>
                  <span className="adm-row-pill">{req.status}</span>
                </button>
              );
            })}
            {filteredRequests.length === 0 && (
              <div className="adm-list-empty">No staffing requests match.</div>
            )}
          </div>

          <div className="adm-detail-pane">
            {selectedRequest ? (
              <div className="adm-detail-content">
                <div className="adm-detail-head">
                  <div>
                    <h2 className="adm-detail-title">
                      {eventsById.get(selectedRequest.eventId)?.title || selectedRequest.eventId}
                    </h2>
                    <p className="adm-detail-sub">
                      Event ID: {selectedRequest.eventId}
                    </p>
                  </div>
                  <Badge status={selectedRequest.status} />
                </div>

                <div className="adm-info-grid">
                  <div className="adm-info-box">
                    <span>Duty Role</span>
                    <strong>{selectedRequest.duty}</strong>
                  </div>
                  <div className="adm-info-box">
                    <span>Requested Qty</span>
                    <strong>{selectedRequest.quantity} crew</strong>
                  </div>
                </div>

                <div className="adm-detail-actions">
                  {selectedRequest.status === "Pending" && (
                    <>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        className="btn-purple-gradient"
                        loading={busyId === selectedRequest.id}
                        icon={<CheckCircle size={14} />}
                        onClick={() => handleApproveRequest(selectedRequest.id)}
                      >
                        Approve
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        loading={busyId === selectedRequest.id}
                        icon={<XCircle size={14} />}
                        onClick={() => handleRejectRequest(selectedRequest.id)}
                      >
                        Reject
                      </Button>
                    </>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    loading={busyId === selectedRequest.id}
                    icon={<Trash2 size={14} />}
                    onClick={() => handleDeleteRequest(selectedRequest.id)}
                  >
                    Remove
                  </Button>
                </div>
              </div>
            ) : (
              <div className="adm-detail-empty">Select a staffing request to manage.</div>
            )}
          </div>
        </div>
      )}

      {/* Split Master-Detail Panel: Shifts */}
      {activeTab === "shifts" && (
        <div className="adm-split-shell">
          <div className="adm-list-pane">
            {filteredShifts.map((s) => {
              const crew = s.worker_id ? usersById.get(s.worker_id) : undefined;
              return (
                <button
                  key={s.id}
                  type="button"
                  className={`adm-list-row ${selectedShift?.id === s.id ? "active" : ""}`}
                  onClick={() => setSelectedId(s.id)}
                >
                  <div className="adm-row-main">
                    <strong>{s.title}</strong>
                    <small>
                      {crew?.name || s.worker_id || "Unassigned"} · {formatDate(s.date)}
                    </small>
                  </div>
                  <span className="adm-row-pill">{s.status}</span>
                </button>
              );
            })}
            {filteredShifts.length === 0 && (
              <div className="adm-list-empty">No shifts match this filter.</div>
            )}
          </div>

          <div className="adm-detail-pane">
            {selectedShift ? (
              <div className="adm-detail-content">
                <div className="adm-detail-head">
                  <div>
                    <h2 className="adm-detail-title">{selectedShift.title}</h2>
                    <p className="adm-detail-sub">
                      Crew: {(selectedShift.worker_id && usersById.get(selectedShift.worker_id)?.name) || selectedShift.worker_id || "Unassigned"}
                    </p>
                  </div>
                  <Badge status={selectedShift.status} />
                </div>

                <div className="adm-info-grid">
                  <div className="adm-info-box">
                    <span>Venue</span>
                    <strong>{selectedShift.venue}</strong>
                  </div>
                  <div className="adm-info-box">
                    <span>Date &amp; Reporting</span>
                    <strong>
                      {formatDate(selectedShift.date)} · {selectedShift.reporting}
                    </strong>
                  </div>
                  <div className="adm-info-box">
                    <span>Duty</span>
                    <strong>{selectedShift.duty}</strong>
                  </div>
                  <div className="adm-info-box">
                    <span>Funding</span>
                    <strong>{selectedShift.funding_status || "UNFUNDED"}</strong>
                  </div>
                </div>

                <div className="adm-detail-actions">
                  <select
                    className="adm-role-select"
                    value={selectedShift.status}
                    disabled={busyId === selectedShift.id}
                    onChange={(e) =>
                      handleShiftStatusChange(selectedShift.id, e.target.value as ShiftStatus)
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
              </div>
            ) : (
              <div className="adm-detail-empty">Select a shift assignment to manage.</div>
            )}
          </div>
        </div>
      )}

      {/* Audit, Gemini AI & n8n Tab */}
      {activeTab === "audit" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {systemHealth && (
            <div className="adm-kpi-grid">
              <div className="adm-kpi-card">
                <div className="adm-kpi-top">
                  <span>Database</span>
                  <FileText size={15} />
                </div>
                <strong style={{ fontSize: "1.1rem" }}>{systemHealth.databaseMode}</strong>
                <small>Uptime {systemHealth.uptimeSeconds}s</small>
              </div>
              <div className="adm-kpi-card">
                <div className="adm-kpi-top">
                  <span>Gemini AI</span>
                  <Sparkles size={15} />
                </div>
                <strong style={{ fontSize: "1.1rem" }}>
                  {systemHealth.gemini?.configured ? "Ready" : "Not Set"}
                </strong>
                <small>{systemHealth.gemini?.model || "gemini-2.5-flash"}</small>
              </div>
              <div className="adm-kpi-card">
                <div className="adm-kpi-top">
                  <span>n8n Outbox</span>
                  <Send size={15} />
                </div>
                <strong style={{ fontSize: "1.1rem" }}>
                  {systemHealth.n8n?.enabled && systemHealth.n8n?.configured ? "Enabled" : "Standby"}
                </strong>
                <small>
                  {systemHealth.n8n?.outboxStats?.delivered ?? 0} sent ·{" "}
                  {systemHealth.n8n?.outboxStats?.failed ?? 0} failed
                </small>
              </div>
              <div className="adm-kpi-card">
                <div className="adm-kpi-top">
                  <span>Audit Logs</span>
                  <Shield size={15} />
                </div>
                <strong style={{ fontSize: "1.1rem" }}>{systemHealth.counts.auditLogs}</strong>
                <small>
                  {systemHealth.counts.organizerPayments} in · {systemHealth.counts.crewPayouts} out
                </small>
              </div>
            </div>
          )}

          <Card variant="default">
            <div className="adm-detail-head" style={{ marginBottom: 12 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: "1rem", fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
                  <Sparkles size={16} /> Gemini AI Report Summary
                </h3>
                <p style={{ margin: "4px 0 0", fontSize: "0.82rem", color: "var(--ink-muted)" }}>
                  Aggregated collections, liabilities, 5% gross commission, and payout insights (no worker PII).
                </p>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={n8nBusy}
                  icon={<RefreshCw size={13} />}
                  onClick={async () => {
                    setN8nBusy(true);
                    try {
                      const res = await api.retryN8nOutbox();
                      showToast(`Processed ${res.processedCount} pending n8n events.`, "success");
                      await loadDiagnostics();
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : "Retry failed.", "error");
                    } finally {
                      setN8nBusy(false);
                    }
                  }}
                >
                  Retry n8n
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={n8nBusy}
                  icon={<Send size={13} />}
                  onClick={async () => {
                    setN8nBusy(true);
                    try {
                      await api.sendN8nTest();
                      showToast("Dispatched test webhook event.", "success");
                      await loadDiagnostics();
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : "Test failed.", "error");
                    } finally {
                      setN8nBusy(false);
                    }
                  }}
                >
                  Test n8n
                </Button>
              </div>
            </div>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
              <div style={{ flex: 1, minWidth: 220 }}>
                <Input
                  label="Question"
                  value={aiQuestion}
                  onChange={(e) => setAiQuestion(e.target.value)}
                />
              </div>
              <Button
                type="button"
                variant="primary"
                className="btn-purple-gradient"
                loading={aiReportLoading}
                icon={<Sparkles size={14} />}
                onClick={async () => {
                  setAiReportLoading(true);
                  try {
                    const res = await api.generateAiAdminReportSummary(aiQuestion);
                    setAiReportSummary(res);
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : "AI summary failed.", "error");
                  } finally {
                    setAiReportLoading(false);
                  }
                }}
              >
                Summarize
              </Button>
            </div>

            {aiReportSummary && (
              <div className="ai-preview-box" style={{ marginTop: 12 }}>
                <p style={{ margin: "0 0 8px", fontWeight: 600 }}>
                  {aiReportSummary.summary.executiveSummary}
                </p>
                {aiReportSummary.summary.highlights.length > 0 && (
                  <ul style={{ margin: "0 0 6px 18px", fontSize: "0.84rem" }}>
                    {aiReportSummary.summary.highlights.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Card>

          <Card variant="default">
            <h3 style={{ margin: "0 0 10px", fontSize: "0.96rem", fontWeight: 700 }}>
              Recent Audit Trail
            </h3>
            {auditLogs.length === 0 ? (
              <p className="muted-text" style={{ margin: 0, fontSize: "0.86rem" }}>
                {auditLoading ? "Loading audit logs..." : "No audit logs recorded yet."}
              </p>
            ) : (
              <div className="adm-audit-list">
                {auditLogs.slice(0, 20).map((log) => (
                  <div key={log.id} className="adm-audit-row">
                    <span>
                      <strong>{log.transaction_type}</strong> ·{" "}
                      <code>{log.transaction_id}</code>
                    </span>
                    <span>
                      {log.previous_status || "NEW"} → <strong>{log.new_status}</strong>
                    </span>
                    <small>{new Date(log.created_at).toLocaleString("en-IN")}</small>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Modal: Add Platform Event */}
      <Modal
        isOpen={isAddEventModalOpen}
        onClose={() => setIsAddEventModalOpen(false)}
        title="Add Platform Event"
        description="Publish a new event directly to SANGAM."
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
              label="Event Date *"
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
              options={DUTIES.map((d) => ({ value: d, label: d }))}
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
            rows={3}
            value={newBriefing}
            onChange={(e) => setNewBriefing(e.target.value)}
          />
          <div className="modal-actions-row">
            <Button variant="outline" type="button" onClick={() => setIsAddEventModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              type="submit"
              className="btn-purple-gradient"
              loading={isSubmittingEvent}
            >
              Publish Event
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
