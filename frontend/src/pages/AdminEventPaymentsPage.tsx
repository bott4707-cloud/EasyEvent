import { useState, useEffect, useCallback, type FormEvent } from "react";
import {
  IndianRupee,
  Users,
  CheckCircle2,
  Search,
  Shield,
  ShieldAlert,
  ArrowLeft,
  QrCode,
  FileCheck2,
  AlertCircle,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { api } from "../api/client";
import { formatDate } from "../data/mockData";
import type {
  CrewPayoutDetail,
  EventFinancialSummary,
  EventWisePaymentOverview,
  OrganizerPaymentRecord,
} from "../types";
import { Button } from "../components/common/Button";
import { Card } from "../components/common/Card";
import { StatCard } from "../components/common/StatCard";
import { Modal } from "../components/common/Modal";
import { Input } from "../components/common/Input";
import { Select } from "../components/common/Select";

export function AdminEventPaymentsPage({ navigate }: { navigate: (route: string) => void }) {
  const { currentUser, logout } = useAuth();
  const { showToast } = useToast();

  const [overview, setOverview] = useState<EventWisePaymentOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [payoutStatusFilter, setPayoutStatusFilter] = useState("all");
  const [retryingPayoutId, setRetryingPayoutId] = useState<string | null>(null);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);

  // Selected event financial detail modal state
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<{
    summary: EventFinancialSummary;
    collections: OrganizerPaymentRecord[];
    crewPayouts: CrewPayoutDetail[];
  } | null>(null);

  // Confirm crew payout modal state
  const [payoutTarget, setPayoutTarget] = useState<CrewPayoutDetail | null>(null);
  const [payoutMethod, setPayoutMethod] = useState("UPI");
  const [payoutReference, setPayoutReference] = useState("");
  const [payoutNotes, setPayoutNotes] = useState("");
  const [submittingPayout, setSubmittingPayout] = useState(false);

  // Manual reconcile collection modal state
  const [verifyTarget, setVerifyTarget] = useState<OrganizerPaymentRecord | null>(null);
  const [verifyUtr, setVerifyUtr] = useState("");
  const [verifyingCollection, setVerifyingCollection] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getPaymentOverview({
        search,
        status: statusFilter,
        payoutStatus: payoutStatusFilter,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        page,
        limit: 10,
      });
      setOverview(data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Could not load payment overview.";
      showToast(msg, "error");
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, payoutStatusFilter, dateFrom, dateTo, page, showToast]);

  useEffect(() => {
    if (currentUser?.role === "admin") {
      void loadOverview();
    }
  }, [currentUser, loadOverview]);

  const loadEventDetails = useCallback(
    async (eventId: string) => {
      setSelectedEventId(eventId);
      setDetailLoading(true);
      try {
        const res = await api.getEventPaymentDetails(eventId);
        setDetailData(res);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Could not load event payment details.";
        showToast(msg, "error");
      } finally {
        setDetailLoading(false);
      }
    },
    [showToast]
  );

  const handleRetryPayout = async (payoutId: string) => {
    setRetryingPayoutId(payoutId);
    try {
      await api.retryAdminPayout(payoutId);
      showToast("Payout retry submitted to provider!", "success");
      if (selectedEventId) await loadEventDetails(selectedEventId);
      await loadOverview();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Could not retry payout.";
      showToast(msg, "error");
    } finally {
      setRetryingPayoutId(null);
    }
  };

  const handleExportCsv = () => {
    const rows = overview?.events || [];
    const header = [
      "Event ID",
      "Event Title",
      "Event Date",
      "Organizer",
      "Confirmed Crew",
      "Verified Collected (INR)",
      "Crew Wages (INR)",
      "Platform Commission 5% (INR)",
      "Crew Paid (INR)",
      "Status",
    ].join(",");
    const body = rows.map((r) =>
      [
        r.eventId,
        `"${(r.eventTitle || "").replace(/"/g, '""')}"`,
        r.eventDate,
        `"${(r.organizerName || "").replace(/"/g, '""')}"`,
        r.confirmedCrewCount ?? r.registeredCrewCount,
        ((r.totalVerifiedCollectedPaise ?? r.totalVerifiedCollected * 100) / 100).toFixed(2),
        ((r.confirmedCrewWagesPaise ?? r.totalCrewPayoutBudget * 100) / 100).toFixed(2),
        ((r.grossCommissionPaise ?? 0) / 100).toFixed(2),
        ((r.totalCrewPaidPaise ?? r.totalCrewPaid * 100) / 100).toFixed(2),
        r.collectionStatus || "UNPAID",
      ].join(",")
    );
    const csv = [header, ...body].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sangam-financial-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleConfirmPayout = async (e: FormEvent) => {
    e.preventDefault();
    if (!payoutTarget) return;
    if (!payoutReference.trim() || payoutReference.trim().length < 3) {
      showToast("UTR / bank reference number is required.", "error");
      return;
    }

    setSubmittingPayout(true);
    try {
      await api.confirmCrewPayout({
        registrationId: payoutTarget.registrationId,
        amount: payoutTarget.individualPayoutAmount,
        paymentMethod: payoutMethod,
        paymentReference: payoutReference.trim(),
        notes: payoutNotes.trim() || undefined,
      });
      showToast(
        `Payout of ₹${payoutTarget.individualPayoutAmount.toLocaleString("en-IN")} confirmed for ${payoutTarget.crewName}!`,
        "success"
      );
      setPayoutTarget(null);
      setPayoutReference("");
      setPayoutNotes("");
      if (selectedEventId) {
        await loadEventDetails(selectedEventId);
      }
      await loadOverview();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Could not confirm crew payout.";
      showToast(msg, "error");
    } finally {
      setSubmittingPayout(false);
    }
  };

  const handleVerifyCollection = async (e: FormEvent) => {
    e.preventDefault();
    if (!verifyTarget) return;
    setVerifyingCollection(true);
    try {
      await api.verifyOrganizerPayment(verifyTarget.id, {
        providerReferenceId: verifyUtr.trim() || undefined,
        notes: "Admin verified & reconciled collection",
      });
      showToast(
        `Collection of ₹${verifyTarget.amount.toLocaleString("en-IN")} marked VERIFIED!`,
        "success"
      );
      setVerifyTarget(null);
      setVerifyUtr("");
      if (selectedEventId) {
        await loadEventDetails(selectedEventId);
      }
      await loadOverview();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Could not verify organizer payment.";
      showToast(msg, "error");
    } finally {
      setVerifyingCollection(false);
    }
  };

  if (!currentUser) {
    return (
      <div className="dashboard-page-container">
        <Card variant="elevated" className="access-restricted-card">
          <div className="restriction-icon-bubble">
            <Shield size={36} />
          </div>
          <h2 className="restriction-title">Admin Sign In Required</h2>
          <p className="restriction-text">
            Sign in with Administrator credentials to access Event Payments &amp; Crew Payouts.
          </p>
          <div className="button-row justify-center">
            <Button variant="primary" onClick={() => navigate("/auth/admin")}>
              Admin Sign In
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
          <h2 className="restriction-title">Access Restricted &middot; Admin Only</h2>
          <p className="restriction-text">
            Only administrators can manage event collections and disburse crew payouts.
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

  const kpis = overview?.kpis || {
    totalEvents: 0,
    totalOrganizerCollections: 0,
    totalVerifiedAmountCollected: 0,
    totalRegisteredCrewMembers: 0,
    totalCrewPayoutsCompleted: 0,
    totalPendingCrewPayouts: 0,
  };

  return (
    <div className="dashboard-page-container">
      {/* Header */}
      <div className="dashboard-header-block">
        <div>
          <span className="dashboard-eyebrow">ADMIN FINANCIAL OVERSIGHT</span>
          <h1 className="dashboard-title">Event Payments &amp; Crew Payouts</h1>
          <p className="dashboard-subtitle">
            Monitor organizer UPI QR collections, reconcile transactions, and distribute UTR-verified payouts to event crew.
          </p>
        </div>

        <div className="dashboard-header-actions">
          <Button
            variant="outline"
            icon={<ArrowLeft size={15} />}
            onClick={() => navigate("/admin")}
          >
            Back to Admin Console
          </Button>
          <Button
            variant="outline"
            icon={<FileCheck2 size={15} />}
            onClick={handleExportCsv}
          >
            Export CSV Report
          </Button>
          <Button
            variant="primary"
            icon={<RefreshCw size={15} />}
            onClick={() => void loadOverview()}
            loading={loading}
          >
            Refresh Ledger
          </Button>
        </div>
      </div>

      {/* Platform Financial KPI Cards (Gross Commission vs Liabilities vs Net Revenue) */}
      <div className="stat-cards-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))" }}>
        <StatCard
          label="Total Organizer Collections"
          value={`₹${((kpis.totalOrganizerCollectionsPaise ?? kpis.totalOrganizerCollections * 100) / 100).toLocaleString("en-IN")}`}
          caption={`Verified: ₹${((kpis.totalVerifiedAmountCollectedPaise ?? kpis.totalVerifiedAmountCollected * 100) / 100).toLocaleString("en-IN")}`}
          color="purple"
          icon={<QrCode size={20} />}
        />
        <StatCard
          label="Crew Wage Liabilities"
          value={`₹${((kpis.totalCrewWageLiabilitiesPaise ?? 0) / 100).toLocaleString("en-IN")}`}
          caption="Payable to confirmed crew (not revenue)"
          color="blue"
          icon={<Users size={20} />}
        />
        <StatCard
          label="Gross Commission (5%)"
          value={`₹${((kpis.grossPlatformCommissionPaise ?? 0) / 100).toLocaleString("en-IN")}`}
          caption={`Provider fees: ₹${((kpis.totalProviderProcessingCostsPaise ?? 0) / 100).toLocaleString("en-IN")}`}
          color="emerald"
          icon={<IndianRupee size={20} />}
        />
        <StatCard
          label="Net Platform Revenue"
          value={`₹${((kpis.estimatedNetPlatformRevenuePaise ?? 0) / 100).toLocaleString("en-IN")}`}
          caption={`Refunds: ₹${((kpis.totalRefundsPaise ?? 0) / 100).toLocaleString("en-IN")}`}
          color="emerald"
          icon={<CheckCircle2 size={20} />}
        />
        <StatCard
          label="Crew Payouts Completed"
          value={`₹${((kpis.totalCrewPayoutsCompletedPaise ?? kpis.totalCrewPayoutsCompleted * 100) / 100).toLocaleString("en-IN")}`}
          caption={`Pending: ₹${((kpis.totalPendingCrewPayoutsPaise ?? kpis.totalPendingCrewPayouts * 100) / 100).toLocaleString("en-IN")}`}
          color="emerald"
          icon={<IndianRupee size={20} />}
        />
        <StatCard
          label="Failed Payouts"
          value={`₹${((kpis.totalFailedPayoutsPaise ?? 0) / 100).toLocaleString("en-IN")}`}
          caption="Eligible for retry after destination fix"
          color="amber"
          icon={<AlertCircle size={20} />}
        />
      </div>

      {/* Filters & Search Toolbar */}
      <Card variant="default" className="payments-filter-card" style={{ marginBottom: 20 }}>
        <div className="payments-filters-grid">
          <Input
            label="Search Event or Organizer"
            placeholder="Title, venue, organizer, or ID..."
            icon={<Search size={15} />}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <Select
            label="Collection Status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            options={[
              { value: "all", label: "All Statuses" },
              { value: "FULLY_COLLECTED", label: "Fully Collected" },
              { value: "PARTIALLY_COLLECTED", label: "Partially Collected" },
              { value: "UNPAID", label: "Unpaid / Pending" },
            ]}
          />
          <Select
            label="Payout Status"
            value={payoutStatusFilter}
            onChange={(e) => {
              setPayoutStatusFilter(e.target.value);
              setPage(1);
            }}
            options={[
              { value: "all", label: "All Payouts" },
              { value: "FAILED", label: "Has Failed Payouts" },
            ]}
          />
          <Input
            label="Event Date From"
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
          />
          <Input
            label="Event Date To"
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </Card>

      {/* Event-Wise Payments Table */}
      <div className="admin-table-container">
        {loading && !overview ? (
          <div style={{ padding: 48, textAlign: "center" }}>
            <Loader2 size={28} className="animate-spin" style={{ margin: "0 auto 12px", color: "var(--primary)" }} />
            <p className="muted-text">Loading event financial ledger...</p>
          </div>
        ) : (
          <table className="admin-table">
            <thead>
              <tr>
                <th>Event &amp; Organizer</th>
                <th>Event Date</th>
                <th>Verified Collected</th>
                <th>Crew Budget</th>
                <th>Paid / Pending</th>
                <th>Status</th>
                <th className="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {(overview?.events || []).map((row) => (
                <tr key={row.eventId}>
                  <td>
                    <strong>{row.eventTitle}</strong>
                    <div className="table-subtext">
                      {row.eventVenue} &middot; {row.organizerName}
                    </div>
                  </td>
                  <td>{formatDate(row.eventDate)}</td>
                  <td>
                    <strong className="text-emerald">
                      ₹{row.totalVerifiedCollected.toLocaleString("en-IN")}
                    </strong>
                    <div className="table-subtext">
                      {row.verifiedCollectionsCount} verified / {row.collectionsCount} txns
                    </div>
                  </td>
                  <td>
                    <strong>₹{row.totalCrewPayoutBudget.toLocaleString("en-IN")}</strong>
                    <div className="table-subtext">{row.registeredCrewCount} crew registered</div>
                  </td>
                  <td>
                    <span className="text-emerald font-semibold">
                      Paid: ₹{row.totalCrewPaid.toLocaleString("en-IN")}
                    </span>
                    <div className="table-subtext" style={{ color: "var(--amber)" }}>
                      Pending: ₹{row.totalCrewPending.toLocaleString("en-IN")}
                    </div>
                  </td>
                  <td>
                    <span
                      className={`badge ${row.collectionStatus === "FULLY_COLLECTED"
                        ? "badge-published"
                        : row.collectionStatus === "PARTIALLY_COLLECTED"
                          ? "badge-pending-approval"
                          : "badge-cancelled"
                        }`}
                    >
                      <span className="badge-dot" />
                      {row.collectionStatus?.replace(/_/g, " ") || "UNPAID"}
                    </span>
                  </td>
                  <td className="text-right">
                    <Button
                      variant="primary"
                      size="sm"
                      icon={<FileCheck2 size={14} />}
                      onClick={() => void loadEventDetails(row.eventId)}
                    >
                      Manage Payouts
                    </Button>
                  </td>
                </tr>
              ))}

              {(overview?.events || []).length === 0 && (
                <tr>
                  <td colSpan={7} className="text-center py-6 muted-text">
                    No events match your payment filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination */}
      {overview && overview.pagination.totalPages > 1 && (
        <div className="pagination-row">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </Button>
          <span className="muted-text">
            Page {overview.pagination.page} of {overview.pagination.totalPages} ({overview.pagination.totalItems} events)
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= overview.pagination.totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </Button>
        </div>
      )}

      {/* Event Financial Detail Modal */}
      <Modal
        isOpen={Boolean(selectedEventId)}
        onClose={() => {
          setSelectedEventId(null);
          setDetailData(null);
        }}
        title={detailData ? `Financial Ledger · ${detailData.summary.eventTitle}` : "Loading Ledger..."}
        description={
          detailData
            ? `${detailData.summary.eventVenue} · Organizer: ${detailData.summary.organizerName} (${detailData.summary.organizerContact})`
            : undefined
        }
        maxWidth="xl"
      >
        {detailLoading || !detailData ? (
          <div style={{ padding: 36, textAlign: "center" }}>
            <Loader2 size={28} className="animate-spin" style={{ margin: "0 auto 10px", color: "var(--primary)" }} />
            <p className="muted-text">Computing financial breakdown &amp; crew registrations...</p>
          </div>
        ) : (
          <div className="event-payment-detail-stack">
            {/* Summary Banner */}
            <div className="financial-summary-banner">
              <div className="fin-metric">
                <span className="fin-lbl">Verified Collected</span>
                <strong className="fin-val text-emerald">
                  ₹{detailData.summary.totalVerifiedCollected.toLocaleString("en-IN")}
                </strong>
              </div>
              <div className="fin-metric">
                <span className="fin-lbl">Crew Budget</span>
                <strong className="fin-val">
                  ₹{detailData.summary.totalCrewPayoutBudget.toLocaleString("en-IN")}
                </strong>
              </div>
              <div className="fin-metric">
                <span className="fin-lbl">Crew Paid</span>
                <strong className="fin-val text-purple">
                  ₹{detailData.summary.totalCrewPaid.toLocaleString("en-IN")}
                </strong>
              </div>
              <div className="fin-metric">
                <span className="fin-lbl">Crew Pending</span>
                <strong className="fin-val text-amber">
                  ₹{detailData.summary.totalCrewPending.toLocaleString("en-IN")}
                </strong>
              </div>
              <div className="fin-metric">
                <span className="fin-lbl">Remaining Balance</span>
                <strong
                  className={`fin-val ${detailData.summary.remainingCollectionBalance >= 0
                    ? "text-emerald"
                    : "text-danger"
                    }`}
                >
                  ₹{detailData.summary.remainingCollectionBalance.toLocaleString("en-IN")}
                </strong>
              </div>
            </div>

            {/* Incoming Organizer Collections */}
            <div>
              <h4 style={{ marginBottom: 10 }}>
                1. Organizer Incoming Collections ({detailData.collections.length})
              </h4>
              <div className="admin-table-container">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Txn ID &amp; Method</th>
                      <th>Amount</th>
                      <th>Status</th>
                      <th>UTR / Reference</th>
                      <th className="text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detailData.collections.map((col) => (
                      <tr key={col.id}>
                        <td>
                          <strong>{col.provider_transaction_id}</strong>
                          <div className="table-subtext">{col.payment_method}</div>
                        </td>
                        <td>
                          <strong>₹{col.amount.toLocaleString("en-IN")}</strong>
                        </td>
                        <td>
                          <span
                            className={`badge ${col.status === "VERIFIED" ? "badge-published" : "badge-pending-approval"
                              }`}
                          >
                            <span className="badge-dot" />
                            {col.status}
                          </span>
                        </td>
                        <td>{col.provider_reference_id || "Awaiting settlement"}</td>
                        <td className="text-right">
                          {col.status !== "VERIFIED" ? (
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => {
                                setVerifyTarget(col);
                                setVerifyUtr("");
                              }}
                            >
                              Reconcile / Verify
                            </Button>
                          ) : (
                            <span className="text-emerald font-semibold" style={{ fontSize: "0.8rem" }}>
                              ✓ Verified
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {detailData.collections.length === 0 && (
                      <tr>
                        <td colSpan={5} className="text-center muted-text py-4">
                          No organizer QR payments initiated yet for this event.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Outgoing Individual Crew Payouts */}
            <div>
              <h4 style={{ marginBottom: 10 }}>
                2. Registered Event Crew Payouts ({detailData.crewPayouts.length})
              </h4>
              <div className="admin-table-container">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Crew &amp; UPI ID</th>
                      <th>Duty &amp; Shift</th>
                      <th>Amount</th>
                      <th>Payout Status</th>
                      <th className="text-right">Disburse</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detailData.crewPayouts.map((crew) => (
                      <tr key={crew.registrationId}>
                        <td>
                          <strong>{crew.crewName}</strong>
                          <div className="table-subtext">
                            Dest: {crew.upiId || "Unverified destination"} &middot; {crew.crewContact}
                          </div>
                          {crew.failureMessage && (
                            <div className="table-subtext text-danger">{crew.failureMessage}</div>
                          )}
                        </td>
                        <td>
                          <div>{crew.duty}</div>
                          <div className="table-subtext">
                            {crew.reportingTime} - {crew.endTime} ({crew.shiftStatus})
                          </div>
                        </td>
                        <td>
                          <strong>₹{crew.individualPayoutAmount.toLocaleString("en-IN")}</strong>
                        </td>
                        <td>
                          <span
                            className={`badge ${crew.payoutStatus === "PAID"
                              ? "badge-published"
                              : crew.payoutStatus === "NOT_ELIGIBLE" || crew.payoutStatus === "FAILED"
                                ? "badge-cancelled"
                                : "badge-pending-approval"
                              }`}
                          >
                            <span className="badge-dot" />
                            {crew.payoutStatus}
                          </span>
                          {(crew.providerPayoutId || crew.paymentReference) && (
                            <div className="table-subtext">
                              Ref: {crew.providerPayoutId || crew.paymentReference}
                            </div>
                          )}
                        </td>
                        <td className="text-right">
                          {crew.payoutStatus === "FAILED" && crew.payoutId ? (
                            <Button
                              variant="primary"
                              size="sm"
                              loading={retryingPayoutId === crew.payoutId}
                              onClick={() => void handleRetryPayout(crew.payoutId!)}
                            >
                              Retry Payout
                            </Button>
                          ) : crew.payoutStatus === "PENDING" ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setPayoutTarget(crew);
                                setPayoutMethod("UPI");
                                setPayoutReference("");
                                setPayoutNotes("");
                              }}
                            >
                              Exception Reconcile
                            </Button>
                          ) : crew.payoutStatus === "PAID" ? (
                            <span className="text-emerald font-semibold" style={{ fontSize: "0.8rem" }}>
                              ✓ Paid
                            </span>
                          ) : (
                            <span className="muted-text" style={{ fontSize: "0.78rem" }}>
                              Not Eligible
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {detailData.crewPayouts.length === 0 && (
                      <tr>
                        <td colSpan={5} className="text-center muted-text py-4">
                          No crew shifts registered for this event yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Confirm Crew Payout with UTR Reference */}
      <Modal
        isOpen={Boolean(payoutTarget)}
        onClose={() => setPayoutTarget(null)}
        title="Confirm Crew Member Payout"
        description="Record an audited payout after transferring funds to the crew member's verified UPI ID."
      >
        {payoutTarget && (
          <form onSubmit={handleConfirmPayout} className="form-stack">
            <div className="upi-notice-alert-bar" style={{ background: "#FAF8FF", borderColor: "#D8C8F5", color: "#282235" }}>
              <IndianRupee size={16} className="text-purple" />
              <span>
                Paying <strong>{payoutTarget.crewName}</strong> ({(payoutTarget.upiId || "").replace(/@upi$/i, "") || "Not Set"}) &middot;{" "}
                <strong>₹{payoutTarget.individualPayoutAmount.toLocaleString("en-IN")}</strong>
              </span>
            </div>

            <Select
              label="Payment Method *"
              value={payoutMethod}
              onChange={(e) => setPayoutMethod(e.target.value)}
              options={[
                { value: "UPI", label: "UPI Direct Transfer" },
                { value: "BANK_TRANSFER", label: "NEFT / IMPS Bank Transfer" },
                { value: "CASH_CONFIRMED", label: "Cash On-Site (Admin Signed)" },
              ]}
            />

            <Input
              label="UTR / Bank Reference Number *"
              placeholder="e.g. UTR429918273645"
              value={payoutReference}
              onChange={(e) => setPayoutReference(e.target.value)}
              required
            />

            <Input
              label="Admin Audit Note (Optional)"
              placeholder="e.g. Paid after supervisor shift sign-off"
              value={payoutNotes}
              onChange={(e) => setPayoutNotes(e.target.value)}
            />

            <div className="modal-actions-row">
              <Button variant="outline" type="button" onClick={() => setPayoutTarget(null)}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" loading={submittingPayout}>
                Confirm Payout ₹{payoutTarget.individualPayoutAmount.toLocaleString("en-IN")}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: Reconcile / Verify Organizer Collection */}
      <Modal
        isOpen={Boolean(verifyTarget)}
        onClose={() => setVerifyTarget(null)}
        title="Reconcile Organizer Payment"
        description="Verify incoming collection after confirming bank/UPI settlement."
      >
        {verifyTarget && (
          <form onSubmit={handleVerifyCollection} className="form-stack">
            <div className="upi-notice-alert-bar">
              <AlertCircle size={16} />
              <span>
                Txn <strong>{verifyTarget.provider_transaction_id}</strong> &middot; Amount{" "}
                <strong>₹{verifyTarget.amount.toLocaleString("en-IN")}</strong>
              </span>
            </div>

            <Input
              label="Bank / NPCI UTR Reference *"
              placeholder="e.g. NPCI-UTR-99228811"
              value={verifyUtr}
              onChange={(e) => setVerifyUtr(e.target.value)}
              required
            />

            <div className="modal-actions-row">
              <Button variant="outline" type="button" onClick={() => setVerifyTarget(null)}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" loading={verifyingCollection}>
                Mark Collection VERIFIED
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
