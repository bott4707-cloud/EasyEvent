import { useState, type FormEvent, type ChangeEvent } from "react";
import {
  Calendar,
  Clock,
  MapPin,
  Users,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Send,
  Sparkles,
  Building2,
  Briefcase,
  ShieldAlert,
  X,
  Phone,
  Camera,
  Lock,
  Edit3,
  UserCheck,
  UserX,
  CalendarDays,
  Loader2,
  QrCode,
  Copy,
  Star,
  IndianRupee,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import { useToast } from "../context/ToastContext";
import { LanguageSelector } from "../components/common/LanguageSelector";
import { ConnectedAccountsCard } from "../components/auth/ConnectedAccountsCard";
import { OrganizerAiAssistant } from "../components/organizer/OrganizerAiAssistant";
import { DUTIES, formatDate, formatTime, dateKey } from "../data/mockData";
import { optimizeImage } from "../utils/imageOptimizer";
import { api } from "../api/client";
import { type CollectionBreakdown, type Event, type OrganizerPaymentRecord, type Shift } from "../types";
import { Button } from "../components/common/Button";
import { Card } from "../components/common/Card";
import { Badge } from "../components/common/Badge";
import { StatCard } from "../components/common/StatCard";
import { Input } from "../components/common/Input";
import { Select } from "../components/common/Select";
import { Modal } from "../components/common/Modal";

const VENUE_PRESETS = [
  {
    name: "Palace Grounds",
    url: "https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?w=800&auto=format&fit=crop&q=80",
  },
  {
    name: "BIEC Convention",
    url: "https://images.unsplash.com/photo-1511578314322-379afb476865?w=800&auto=format&fit=crop&q=80",
  },
  {
    name: "KTPO Whitefield",
    url: "https://images.unsplash.com/photo-1492684223066-81342ee5ff30?w=800&auto=format&fit=crop&q=80",
  },
  {
    name: "Jayamahal Palace",
    url: "https://images.unsplash.com/photo-1519167758481-83f550bb49b3?w=800&auto=format&fit=crop&q=80",
  },
  {
    name: "Cubbon Park",
    url: "https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=800&auto=format&fit=crop&q=80",
  },
];

export function OrganizerDashboard({ navigate }: { navigate: (route: string) => void }) {
  const {
    currentUser,
    appData,
    logout,
    createEvent,
    updateOrganizerEvent,
    createRequest,
    cancelRequest,
    verifyAttendance,
    rateCompletedShift,
    uploadImage,
  } = useAuth();
  const { t } = useLanguage();
  const { showToast } = useToast();

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);
  const [verifyingShiftId, setVerifyingShiftId] = useState<string | null>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);

  // Form states for creating event
  const [eventTitle, setEventTitle] = useState("");
  const [eventVenue, setEventVenue] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [eventTime, setEventTime] = useState("");
  const [eventEndTime, setEventEndTime] = useState("18:00");
  const [eventDuty, setEventDuty] = useState<string>(DUTIES[0]);
  const [eventRequired, setEventRequired] = useState("15");
  const [eventRateInr, setEventRateInr] = useState("550");
  const [eventImages, setEventImages] = useState<string[]>([]);
  const [eventCrewBriefing, setEventCrewBriefing] = useState("");
  const [eventDescription, setEventDescription] = useState("");
  const [isSubmittingEvent, setIsSubmittingEvent] = useState(false);

  // Modal state for editing briefing
  const [editingBriefingEvent, setEditingBriefingEvent] = useState<Event | null>(null);
  const [updatedBriefingText, setUpdatedBriefingText] = useState("");

  // Form states for staffing request
  const [selectedEventId, setSelectedEventId] = useState("");
  const [requestDuty, setRequestDuty] = useState<string>(DUTIES[0]);
  const [requestQty, setRequestQty] = useState("5");
  const [requestRateInr, setRequestRateInr] = useState("");
  const [isSubmittingRequest, setIsSubmittingRequest] = useState(false);

  // Filter for events & dynamic event crew roster filter
  const [eventFilter, setEventFilter] = useState<"all" | "active" | "shortage">("all");
  const [rosterEventId, setRosterEventId] = useState<string>("all");
  const [rosterFilterMode, setRosterFilterMode] = useState<"matching" | "all">("matching");
  const [selectedShiftIds, setSelectedShiftIds] = useState<string[]>([]);

  // QR Payment collection modal & history (server-calculated)
  const [paymentModalEvent, setPaymentModalEvent] = useState<Event | null>(null);
  const [paymentMethod, setPaymentMethod] = useState("UPI_QR");
  const [activeQrPayment, setActiveQrPayment] = useState<OrganizerPaymentRecord | null>(null);
  const [activeBreakdown, setActiveBreakdown] = useState<CollectionBreakdown | null>(null);
  const [organizerPayments, setOrganizerPayments] = useState<OrganizerPaymentRecord[]>([]);
  const [isInitiatingPayment, setIsInitiatingPayment] = useState(false);

  // Crew Rating modal
  const [ratingShift, setRatingShift] = useState<Shift | null>(null);
  const [ratingScore, setRatingScore] = useState(5);
  const [ratingFeedback, setRatingFeedback] = useState("");
  const [isSubmittingRating, setIsSubmittingRating] = useState(false);

  // STRICT ACCESS ISOLATION:
  if (!currentUser) {
    return (
      <div className="dashboard-page-container">
        <Card variant="elevated" className="access-restricted-card">
          <div className="restriction-icon-bubble">
            <Sparkles size={36} />
          </div>
          <h2 className="restriction-title">Event Organizer Sign In Required</h2>
          <p className="restriction-text">
            Please sign in with your Event Organizer credentials to publish events,
            upload venue photos, broadcast briefings, and manage crew staffing.
          </p>
          <div className="button-row justify-center">
            <Button
              variant="primary"
              icon={<Sparkles size={16} />}
              onClick={() => navigate("/auth/organizer")}
            >
              Sign In as Event Organizer
            </Button>
            <Button variant="outline" onClick={() => navigate("/")}>
              Return to Home
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  // If signed in as non-organizer (worker or admin), STRICTLY BLOCK access:
  if (currentUser.role !== "organizer") {
    return (
      <div className="dashboard-page-container">
        <Card variant="elevated" className="access-restricted-card">
          <div className="restriction-icon-bubble">
            <ShieldAlert size={36} />
          </div>
          <h2 className="restriction-title">Access Restricted · Event Organizer Studio Only</h2>
          <p className="restriction-text">
            You are signed in as <strong>{currentUser.name}</strong> with the{" "}
            <span className="restriction-role-pill">{currentUser.role === "worker" ? "CREW'S" : currentUser.role.toUpperCase()}</span> role.
            For privacy, data protection, and operational security, each role is strictly isolated.
            Crew's and event organizers cannot view each other's dashboards.
          </p>
          <div className="button-row justify-center">
            <Button
              variant="primary"
              onClick={async () => {
                await logout();
                navigate("/auth/organizer");
              }}
            >
              Sign In as Event Organizer
            </Button>
            <Button variant="outline" onClick={() => navigate("/")}>
              Back to Home
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  // Metrics
  const myEvents = appData.events.filter(
    (e) => !currentUser || e.owner_id === currentUser.id || !e.owner_id
  );

  const totalRequired = myEvents.reduce((acc, e) => acc + (e.required || 0), 0);
  const totalAssigned = myEvents.reduce((acc, e) => acc + Math.min(e.assigned || 0, e.required || 0), 0);
  const totalShortage = Math.max(0, totalRequired - totalAssigned);

  const myRequests = appData.requests.filter((r) => r.status !== "Cancelled");

  // Crew assigned to organizer's events
  const eventTitles = new Set(myEvents.map((e) => e.title));
  const assignedCrewShifts = appData.shifts.filter(
    (s) => (s.event_id && myEvents.some((e) => e.id === s.event_id)) || eventTitles.has(s.title)
  );

  const registeredWorkers = appData.users.filter((u) => u.role === "worker");
  const today = new Date();

  const selectedRosterEvent =
    rosterEventId === "all" ? null : myEvents.find((e) => e.id === rosterEventId) || null;

  const filteredRosterShifts = selectedRosterEvent
    ? assignedCrewShifts.filter(
        (s) => s.event_id === selectedRosterEvent.id || s.title === selectedRosterEvent.title
      )
    : assignedCrewShifts;

  const assignedWorkerKeys = new Set(
    filteredRosterShifts
      .map((s) => s.worker_id?.toLowerCase())
      .filter((val): val is string => Boolean(val))
  );

  const isWorkerAssignedToSelected = (worker: (typeof registeredWorkers)[number]) =>
    assignedWorkerKeys.has(worker.id.toLowerCase()) ||
    assignedWorkerKeys.has(worker.email.toLowerCase());

  const isWorkerAvailableForEventDate = (
    worker: (typeof registeredWorkers)[number],
    eventDateStr: string
  ) =>
    Boolean(worker.available) &&
    (!worker.availableDates?.length || worker.availableDates.includes(eventDateStr));

  const sortedWorkers = [...registeredWorkers].sort((a, b) => {
    if (selectedRosterEvent) {
      const aAssigned = isWorkerAssignedToSelected(a) ? 2 : 0;
      const bAssigned = isWorkerAssignedToSelected(b) ? 2 : 0;
      const aAvail = isWorkerAvailableForEventDate(a, selectedRosterEvent.date) ? 1 : 0;
      const bAvail = isWorkerAvailableForEventDate(b, selectedRosterEvent.date) ? 1 : 0;
      if (bAssigned + bAvail !== aAssigned + aAvail) return bAssigned + bAvail - (aAssigned + aAvail);
    } else if (Boolean(b.available) !== Boolean(a.available)) {
      return Number(Boolean(b.available)) - Number(Boolean(a.available));
    }
    return a.name.localeCompare(b.name);
  });

  const matchingEventWorkersCount = selectedRosterEvent
    ? sortedWorkers.filter(
        (w) =>
          isWorkerAssignedToSelected(w) ||
          isWorkerAvailableForEventDate(w, selectedRosterEvent.date)
      ).length
    : sortedWorkers.length;

  const displayedRosterWorkers =
    selectedRosterEvent && rosterFilterMode === "matching"
      ? sortedWorkers.filter(
          (w) =>
            isWorkerAssignedToSelected(w) ||
            isWorkerAvailableForEventDate(w, selectedRosterEvent.date)
        )
      : sortedWorkers;

  // Handle local image file upload with client-side WebP compression & Supabase Storage upload
  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    if (eventImages.length >= 2) {
      showToast("Maximum 2 place photos allowed per event.", "error");
      return;
    }

    const file = files[0];
    setIsUploadingPhoto(true);

    try {
      // 1. Compress image client-side to WebP (max 1280px maintaining aspect ratio)
      const optimized = await optimizeImage(file, { maxWidth: 1280, maxHeight: 1280, quality: 0.82 });

      // 2. Upload compressed image to Supabase Storage
      const uploadRes = await uploadImage(optimized.dataUrl, file.name);
      const finalUrl = uploadRes?.url || optimized.dataUrl;

      setEventImages((prev) => (prev.length < 2 ? [...prev, finalUrl] : prev));
      showToast(
        `Photo optimized & stored! Saved ${optimized.savingsPercent}% (${(optimized.optimizedSize / 1024).toFixed(0)} KB WebP)`,
        "success"
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to optimize and upload image.";
      showToast(msg, "error");
    } finally {
      setIsUploadingPhoto(false);
      e.target.value = "";
    }
  };

  const handleAddPresetPhoto = (url: string) => {
    if (eventImages.length >= 2) {
      showToast("Maximum 2 place photos allowed.", "error");
      return;
    }
    if (eventImages.includes(url)) {
      showToast("Photo already added.", "error");
      return;
    }
    setEventImages((prev) => [...prev, url]);
    showToast("Venue photo attached!");
  };

  const handleRemovePhoto = (index: number) => {
    setEventImages((prev) => prev.filter((_, i) => i !== index));
  };

  // Handle Event Creation
  const handleCreateEvent = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmittingEvent) return;
    if (!eventTitle.trim() || !eventVenue.trim()) {
      showToast("Please provide event title and venue.", "error");
      return;
    }
    const crew = Number(eventRequired);
    if (!crew || crew < 1 || crew > 5000) {
      showToast("Please specify required crew between 1 and 5000.", "error");
      return;
    }
    const rateInr = Number(eventRateInr);
    if (!rateInr || rateInr < 1) {
      showToast("Please specify a valid payment per worker (INR).", "error");
      return;
    }

    setIsSubmittingEvent(true);
    try {
      const ok = await createEvent({
        title: eventTitle.trim(),
        venue: eventVenue.trim(),
        date: eventDate,
        time: eventTime,
        endTime: eventEndTime || "18:00",
        duty: eventDuty,
        required: crew,
        ratePerWorkerInr: rateInr,
        images: Array.from(new Set(eventImages)).slice(0, 2),
        crew_briefing: eventCrewBriefing.trim(),
        description: eventDescription.trim(),
      });

      if (ok) {
        showToast("New event published with crew wage rate and briefing!");
        setIsCreateModalOpen(false);
        setEventTitle("");
        setEventVenue("");
        setEventDate("");
        setEventTime("");
        setEventEndTime("18:00");
        setEventRateInr("550");
        setEventImages([]);
        setEventCrewBriefing("");
        setEventDescription("");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to create event. Please try again.";
      showToast(msg, "error");
    } finally {
      setIsSubmittingEvent(false);
    }
  };

  // Handle Staffing Request Creation
  const handleCreateRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmittingRequest) return;
    const eventId = selectedEventId || myEvents[0]?.id;
    if (!eventId) {
      showToast("Please select an event for the crew request.", "error");
      return;
    }
    const qty = Number(requestQty);
    if (!qty || qty < 1 || qty > 500) {
      showToast("Enter extra crew needed between 1 and 500.", "error");
      return;
    }

    setIsSubmittingRequest(true);
    try {
      const parsedReqRate = requestRateInr.trim() ? Number(requestRateInr) : undefined;
      const ok = await createRequest({
        eventId,
        quantity: qty,
        duty: requestDuty,
        ...(parsedReqRate && parsedReqRate > 0 ? { ratePerWorkerInr: parsedReqRate } : {}),
      });

      if (ok) {
        showToast("Crew staffing request dispatched!");
        setIsRequestModalOpen(false);
        setRequestQty("5");
        setRequestRateInr("");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to submit request.";
      showToast(msg, "error");
    } finally {
      setIsSubmittingRequest(false);
    }
  };

  const handleCancelRequest = async (reqId: string) => {
    try {
      await cancelRequest(reqId);
      showToast("Staffing request withdrawn.");
    } catch {
      showToast("Could not cancel request.", "error");
    }
  };

  const handleSaveBriefingUpdate = async () => {
    if (!editingBriefingEvent) return;
    try {
      await updateOrganizerEvent(editingBriefingEvent.id, {
        crew_briefing: updatedBriefingText.trim(),
      });
      showToast("Private briefing updated! Visible to attending crew members.", "success");
      setEditingBriefingEvent(null);
    } catch {
      showToast("Could not update briefing.", "error");
    }
  };

  const toggleShiftSelection = (shiftId: string) => {
    setSelectedShiftIds((prev) =>
      prev.includes(shiftId) ? prev.filter((id) => id !== shiftId) : [...prev, shiftId]
    );
  };

  const handleOpenPaymentModal = async (event: Event) => {
    setPaymentModalEvent(event);
    setActiveQrPayment(null);
    setActiveBreakdown(null);
    const eligibleIds = appData.shifts
      .filter(
        (s) =>
          s.event_id === event.id &&
          s.status !== "Cancelled" &&
          s.status !== "Did Not Attend" &&
          s.funding_status !== "FUNDED"
      )
      .map((s) => s.id);
    setSelectedShiftIds((prev) => {
      const matching = prev.filter((id) => eligibleIds.includes(id));
      return matching.length > 0 ? matching : eligibleIds;
    });
    try {
      const list = await api.getOrganizerPayments();
      setOrganizerPayments(list);
    } catch {
      // ignore if offline
    }
  };

  const handleInitiatePayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!paymentModalEvent) return;
    const eventEligibleIds = appData.shifts
      .filter(
        (s) =>
          s.event_id === paymentModalEvent.id &&
          s.status !== "Cancelled" &&
          s.status !== "Did Not Attend" &&
          s.funding_status !== "FUNDED"
      )
      .map((s) => s.id);
    const targetShiftIds = selectedShiftIds.filter((id) => eventEligibleIds.includes(id));
    if (targetShiftIds.length === 0) {
      showToast("Select at least one pending/unfunded crew applicant to confirm & pay.", "error");
      return;
    }
    setIsInitiatingPayment(true);
    try {
      const res = await api.confirmEventAssignments({
        eventId: paymentModalEvent.id,
        shiftIds: targetShiftIds,
        paymentMethod,
      });
      setActiveQrPayment(res.payment);
      setActiveBreakdown(res.breakdown);
      setOrganizerPayments((prev) => [res.payment, ...prev.filter((p) => p.id !== res.payment.id)]);
      showToast("Server-calculated collection order & QR generated!", "success");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Could not generate payment order.";
      showToast(msg, "error");
    } finally {
      setIsInitiatingPayment(false);
    }
  };

  const handleSubmitRating = async (e: FormEvent) => {
    e.preventDefault();
    if (!ratingShift) return;
    setIsSubmittingRating(true);
    try {
      await rateCompletedShift(ratingShift.id, ratingScore, ratingFeedback.trim());
      showToast(`Saved ${ratingScore}★ rating for crew performance!`, "success");
      setRatingShift(null);
      setRatingFeedback("");
      setRatingScore(5);
    } catch {
      showToast("Could not submit crew rating.", "error");
    } finally {
      setIsSubmittingRating(false);
    }
  };

  const handleAttendanceCheck = async (shiftId: string, attended: boolean) => {
    setVerifyingShiftId(shiftId);
    try {
      await verifyAttendance(shiftId, attended);
      if (attended) {
        showToast("Crew attendance verified! Shift marked completed and payout credited.", "success");
      } else {
        showToast("Crew member marked as Did Not Attend. Payout delayed under review and strike recorded.", "error");
      }
    } catch {
      showToast("Could not record attendance verification.", "error");
    } finally {
      setVerifyingShiftId(null);
    }
  };

  const visibleEvents = myEvents.filter((event) => {
    if (eventFilter === "active") return event.status === "Published";
    if (eventFilter === "shortage") return event.assigned < event.required;
    return true;
  });

  return (
    <div className="dashboard-page-container">
      {/* Top Banner with Language Selector on Upper Right */}
      <div className="dashboard-header-block">
        <div>
          <span className="dashboard-eyebrow">{t("org_eyebrow")}</span>
          <h1 className="dashboard-title">
            {t("org_title", { name: currentUser?.name || "Event Organizer" })}
          </h1>
          <p className="dashboard-subtitle">{t("org_subtitle")}</p>
        </div>

        <div className="dashboard-header-actions">
          {/* Upper Right Indian Language Selector */}
          <LanguageSelector variant="header" />

          <Button
            variant="outline"
            icon={<Users size={16} />}
            onClick={() => {
              if (myEvents.length > 0) setSelectedEventId(myEvents[0].id);
              setIsRequestModalOpen(true);
            }}
          >
            {t("btn_request_crew")}
          </Button>

          <Button
            variant="primary"
            style={{ background: "var(--organizer)" }}
            icon={<Plus size={16} />}
            onClick={() => setIsCreateModalOpen(true)}
          >
            {t("btn_create_event")}
          </Button>
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div className="stat-cards-grid">
        <StatCard
          label="Events Managed"
          value={myEvents.length}
          caption="Under your orchestration"
          color="blue"
          icon={<Building2 size={22} />}
        />
        <StatCard
          label="Total Crew Needed"
          value={totalRequired}
          caption="Total on-site positions"
          color="purple"
          icon={<Users size={22} />}
        />
        <StatCard
          label="Crew Assigned"
          value={totalAssigned}
          caption="Confirmed on duty"
          color="emerald"
          icon={<CheckCircle2 size={22} />}
        />
        <StatCard
          label="Staffing Shortage"
          value={totalShortage}
          caption={totalShortage > 0 ? "Extra crew members needed" : "All positions fully filled"}
          color={totalShortage > 0 ? "amber" : "emerald"}
          icon={<AlertTriangle size={22} />}
        />
      </div>

      {/* Managed Events Section */}
      <section className="events-manage-section">
        <div className="section-filter-bar">
          <div>
            <h2 className="section-title-md">Your Managed Events</h2>
            <p className="muted-text">
              Real-time staffing status, venue entrance photos (1-2), and private crew briefings.
            </p>
          </div>

          <div className="filter-pill-group">
            <button
              type="button"
              className={`filter-pill ${eventFilter === "all" ? "active" : ""}`}
              onClick={() => setEventFilter("all")}
            >
              All Events ({myEvents.length})
            </button>
            <button
              type="button"
              className={`filter-pill ${eventFilter === "active" ? "active" : ""}`}
              onClick={() => setEventFilter("active")}
            >
              Active
            </button>
            <button
              type="button"
              className={`filter-pill ${eventFilter === "shortage" ? "active" : ""}`}
              onClick={() => setEventFilter("shortage")}
            >
              Shortage ({myEvents.filter((e) => e.assigned < e.required).length})
            </button>
          </div>
        </div>

        <div className="shifts-list-stack">
          {visibleEvents.map((event) => {
            const shortage = Math.max(0, event.required - event.assigned);
            const images = event.images && event.images.length > 0 ? event.images : null;

            return (
              <Card key={event.id} variant="default" className="shift-item-card">
                {/* 1 or 2 Venue Place Photos */}
                {images && images.length > 0 && (
                  <div
                    className={`venue-place-photos-banner ${images.length === 2 ? "dual" : "single"
                      }`}
                  >
                    {images.slice(0, 2).map((imgUrl, idx) => (
                      <div key={idx} style={{ position: "relative", height: "100%" }}>
                        <img
                          src={imgUrl}
                          alt={`${event.venue} view ${idx + 1}`}
                          className="place-photo-img-item"
                          loading="lazy"
                        />
                        <span className="photo-counter-tag">
                          <Camera size={11} style={{ marginRight: 3, verticalAlign: "middle" }} />
                          Venue Photo {idx + 1}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="shift-card-top">
                  <div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
                      <span className="shift-duty-pill">{event.duty}</span>
                    </div>
                    <h3 className="shift-title">{event.title}</h3>
                    <div className="shift-date-time-row">
                      <span>
                        <Calendar size={14} /> {formatDate(event.date)}
                      </span>
                      <span>
                        <Clock size={14} /> Reporting: {formatTime(event.time)}
                      </span>
                      <span>
                        <MapPin size={14} /> {event.venue}
                      </span>
                    </div>
                  </div>
                  <Badge status={event.status} />
                </div>

                <div className="shift-details-grid">
                  <div className="shift-detail-item">
                    <span className="detail-label">Real-Time Staffing Status</span>
                    <span className="detail-value">
                      {shortage === 0 ? (
                        <span style={{ color: "var(--emerald)", fontWeight: 700 }}>
                          FULL: {event.assigned} / {event.required} Crew Taken
                        </span>
                      ) : (
                        <span>Needs {shortage} Members ({event.assigned} / {event.required} Taken)</span>
                      )}
                    </span>
                    <div className="staffing-meter-bar" style={{ marginTop: 8 }}>
                      <div
                        className={`staffing-fill-progress ${shortage === 0 ? "full" : ""}`}
                        style={{ width: `${Math.min(100, Math.round((event.assigned / (event.required || 1)) * 100))}%` }}
                      />
                    </div>
                  </div>

                  <div className="shift-detail-item">
                    <span className="detail-label">Location & Map Address</span>
                    <span className="detail-value">{event.venue}</span>
                    <span className="detail-sub">{event.address}</span>
                  </div>
                </div>

                {/* Confidential Briefing Notice from Organizer */}
                <div className="crew-private-briefing-box">
                  <div className="briefing-box-header">
                    <span className="briefing-title-group">
                      <Lock size={14} /> {t("label_crew_briefing")}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: "2px 8px", fontSize: "0.75rem", height: "auto" }}
                      onClick={() => {
                        setEditingBriefingEvent(event);
                        setUpdatedBriefingText(event.crew_briefing || "");
                      }}
                    >
                      <Edit3 size={12} style={{ marginRight: 4 }} /> Edit Briefing
                    </button>
                  </div>
                  <p className="briefing-text-content">
                    {event.crew_briefing ||
                      "No confidential briefing added yet. Add instructions like dress code, supervisor phone, and back entrance access."}
                  </p>
                  <span className="briefing-footer-note">
                    🔒 {t("briefing_helper")}
                  </span>
                </div>

                <div className="shift-actions-row">
                  {event.checkin_code && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => {
                        navigator.clipboard?.writeText(event.checkin_code || "");
                        showToast(`Copied On-Site Check-In Code: ${event.checkin_code}`, "info");
                      }}
                      title="Share this on-site check-in code with arriving crew"
                    >
                      <QrCode size={14} />
                      <span>Check-In Code: {event.checkin_code}</span>
                      <Copy size={12} />
                    </button>
                  )}

                  <Button
                    variant="outline"
                    size="sm"
                    icon={<Users size={14} />}
                    onClick={() => {
                      setRosterEventId(event.id);
                      setRosterFilterMode("matching");
                      document
                        .getElementById("crew-roster-panel")
                        ?.scrollIntoView({ behavior: "smooth" });
                    }}
                  >
                    View Event Crew
                  </Button>

                  <Button
                    variant="outline"
                    size="sm"
                    icon={<IndianRupee size={14} />}
                    onClick={() => void handleOpenPaymentModal(event)}
                  >
                    Pay Event Fees (QR)
                  </Button>

                  {shortage > 0 && (
                    <Button
                      variant="primary"
                      size="sm"
                      icon={<Plus size={14} />}
                      onClick={() => {
                        setSelectedEventId(event.id);
                        setRequestQty(String(shortage));
                        setIsRequestModalOpen(true);
                      }}
                    >
                      Request {shortage} Extra Crew
                    </Button>
                  )}
                  <a
                    className="btn btn-ghost btn-sm external-dir-link"
                    href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
                      `${event.venue}, ${event.address}`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MapPin size={14} />
                    <span>View Venue Map</span>
                  </a>
                </div>
              </Card>
            );
          })}
          {visibleEvents.length === 0 && (
            <Card className="empty-requests-card" style={{ padding: 36, textAlign: "center" }}>
              <Building2 size={36} style={{ margin: "0 auto 12px", color: "var(--ink-muted)", opacity: 0.7 }} />
              <h3 style={{ fontSize: "1.1rem", fontWeight: 700, marginBottom: 6 }}>
                {myEvents.length === 0 ? "No Events Created Yet" : "No Events Match Filter"}
              </h3>
              <p className="muted-text" style={{ maxWidth: 460, margin: "0 auto 16px", fontSize: "0.88rem" }}>
                {myEvents.length === 0
                  ? "You haven't posted any events yet. Publish your first event to recruit verified crew in Bengaluru."
                  : "Try switching filter to 'All Events'."}
              </p>
              {myEvents.length === 0 && (
                <Button
                  variant="primary"
                  size="sm"
                  style={{ background: "var(--organizer)" }}
                  icon={<Plus size={14} />}
                  onClick={() => setIsCreateModalOpen(true)}
                >
                  Post First Event
                </Button>
              )}
            </Card>
          )}
        </div>
      </section>

      {/* Staffing Requests Section */}
      <section className="staffing-requests-section" style={{ marginTop: 40 }}>
        <div className="section-filter-bar">
          <div>
            <h2 className="section-title-md">Active Staffing Requests</h2>
            <p className="muted-text">Live dispatch requests sent to the Crew's network.</p>
          </div>
        </div>

        <div className="shifts-list-stack">
          {myRequests.map((req) => (
            <Card key={req.id} variant="default" className="shift-item-card">
              <div className="shift-card-top">
                <div>
                  <span className="shift-duty-pill">{req.duty}</span>
                  <h4 style={{ fontSize: "1.05rem", fontWeight: 700, margin: "6px 0" }}>
                    Request #{req.id}: +{req.quantity} Extra Crew Members
                  </h4>
                  <div className="shift-date-time-row">
                    <span>
                      <Calendar size={13} /> Submitted: {formatDate(req.createdAt)}
                    </span>
                    <span>
                      <Briefcase size={13} /> Duty Role: {req.duty}
                    </span>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <Badge status={req.status} />
                  {req.status === "Pending" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<X size={14} />}
                      onClick={() => handleCancelRequest(req.id)}
                    >
                      Withdraw
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          ))}
          {myRequests.length === 0 && (
            <Card className="empty-requests-card" style={{ padding: 24, textAlign: "center" }}>
              <p className="muted-text">No active crew staffing requests at this time.</p>
            </Card>
          )}
        </div>
      </section>

      {/* Live Crew Availability & Weekly Roster Feed (Dynamic Event Filter) */}
      <section className="crew-availability-roster-section" id="crew-roster-panel" style={{ marginTop: 40 }}>
        <div className="section-filter-bar" style={{ gap: 14, alignItems: "flex-end" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <h2 className="section-title-md">Crew Availability &amp; Weekly Roster</h2>
              <span className="live-roster-pill">
                <span className="pulse-indicator-dot" />
                {selectedRosterEvent
                  ? `${matchingEventWorkersCount} Matching Crew for Event`
                  : `${registeredWorkers.filter((w) => w.available).length} of ${registeredWorkers.length} Available for Duty`}
              </span>
            </div>
            <p className="muted-text">
              {selectedRosterEvent
                ? `Showing crew assigned to "${selectedRosterEvent.title}" or available on ${formatDate(selectedRosterEvent.date)}.`
                : "Select a particular event to filter assigned & available crew with profile photos and contact details."}
            </p>
          </div>

          <div className="roster-filter-controls">
            <select
              className="form-select roster-event-select"
              aria-label="Filter crew list by event"
              value={rosterEventId}
              onChange={(e) => {
                setRosterEventId(e.target.value);
                if (e.target.value !== "all") setRosterFilterMode("matching");
              }}
            >
              <option value="all">All Events (Full Crew Directory)</option>
              {myEvents.map((evt) => (
                <option key={evt.id} value={evt.id}>
                  {evt.title} · {formatDate(evt.date)}
                </option>
              ))}
            </select>

            {selectedRosterEvent && (
              <div className="filter-pills-group">
                <button
                  type="button"
                  className={`filter-pill ${rosterFilterMode === "matching" ? "active" : ""}`}
                  onClick={() => setRosterFilterMode("matching")}
                >
                  Matching ({matchingEventWorkersCount})
                </button>
                <button
                  type="button"
                  className={`filter-pill ${rosterFilterMode === "all" ? "active" : ""}`}
                  onClick={() => setRosterFilterMode("all")}
                >
                  All Crew ({registeredWorkers.length})
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="crew-roster-cards-grid">
          {displayedRosterWorkers.map((worker) => {
            const isAvail = Boolean(worker.available);
            const workerDates = worker.availableDates || [];
            const assignedHere = selectedRosterEvent
              ? isWorkerAssignedToSelected(worker)
              : false;
            const availOnEventDate = selectedRosterEvent
              ? isWorkerAvailableForEventDate(worker, selectedRosterEvent.date)
              : isAvail;

            return (
              <Card key={worker.id} variant="default" className="crew-roster-worker-card">
                <div className="roster-worker-header">
                  <div className="roster-worker-profile">
                    <div className={`roster-avatar-bubble ${isAvail ? "active" : "off"}`}>
                      {worker.avatarUrl ? (
                        <img
                          src={worker.avatarUrl}
                          alt={worker.name}
                          className="roster-avatar-photo"
                        />
                      ) : isAvail ? (
                        <UserCheck size={18} />
                      ) : (
                        <UserX size={18} />
                      )}
                    </div>
                    <div>
                      <h4 className="roster-worker-name">{worker.name}</h4>
                      <div className="roster-worker-contact-line">
                        {worker.phone ? (
                          <a href={`tel:${worker.phone}`} className="roster-worker-phone">
                            <Phone size={13} />
                            <span>{worker.phone}</span>
                          </a>
                        ) : (
                          <span className="roster-worker-email">No mobile linked</span>
                        )}
                      </div>
                      <span className="roster-worker-email">{worker.email}</span>
                    </div>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
                    {assignedHere && (
                      <span className="badge badge-published">Assigned to Event</span>
                    )}
                    <span
                      className={`roster-status-badge ${
                        availOnEventDate ? "available" : "unavailable"
                      }`}
                    >
                      <span className="status-indicator-dot" />
                      {selectedRosterEvent
                        ? availOnEventDate
                          ? `Available (${formatDate(selectedRosterEvent.date)})`
                          : isAvail
                            ? "Busy on Event Date"
                            : "Temporarily Unavailable"
                        : isAvail
                          ? "Available"
                          : "Temporarily Unavailable"}
                    </span>
                  </div>
                </div>

                <div className="roster-weekly-calendar">
                  <span className="roster-calendar-label">
                    <CalendarDays size={13} /> 7-Day Schedule Roster:
                  </span>
                  <div className="roster-days-row">
                    {Array.from({ length: 7 }, (_, i) => {
                      const d = new Date(today);
                      d.setDate(today.getDate() + i);
                      const key = dateKey(d);
                      const isSelected = workerDates.includes(key);
                      const isEventDay = selectedRosterEvent?.date === key;

                      return (
                        <div
                          key={key}
                          className={`roster-day-cell ${
                            isSelected && isAvail ? "on-duty" : "off-duty"
                          }${isEventDay ? " event-highlight-day" : ""}`}
                          title={`${worker.name}: ${isSelected && isAvail ? "Available" : "Off-duty"} on ${formatDate(key)}`}
                        >
                          <span className="cell-day-name">
                            {new Intl.DateTimeFormat("en", { weekday: "narrow" }).format(d)}
                          </span>
                          <span className="cell-day-num">{d.getDate()}</span>
                          <span className="cell-duty-dot" />
                        </div>
                      );
                    })}
                  </div>
                </div>
              </Card>
            );
          })}

          {displayedRosterWorkers.length === 0 && (
            <Card className="empty-requests-card" style={{ padding: 24, textAlign: "center" }}>
              <p className="muted-text">
                {selectedRosterEvent
                  ? `No crew members assigned to "${selectedRosterEvent.title}" or marked available on ${formatDate(selectedRosterEvent.date)} yet. Switch to "All Crew" to view the full directory.`
                  : "No registered crew members in directory yet."}
              </p>
            </Card>
          )}
        </div>
      </section>

      {/* On-Duty Crew Roster */}
      <section className="assigned-crew-section" style={{ marginTop: 40 }}>
          <div className="section-filter-bar">
          <div>
            <h2 className="section-title-md">
              On-Duty Crew Roster
              {selectedRosterEvent ? ` — ${selectedRosterEvent.title}` : ""}
            </h2>
            <p className="muted-text">
              {selectedRosterEvent
                ? `Applicants & confirmed crew for ${selectedRosterEvent.title} (${formatDate(selectedRosterEvent.date)}). Select pending crew to confirm & fund.`
                : "Select pending applicants across your events to confirm assignments and settle crew wages + 5% platform fee."}
            </p>
          </div>
          {selectedShiftIds.length > 0 && (
            <Button
              variant="primary"
              size="sm"
              icon={<QrCode size={15} />}
              onClick={() => {
                const firstShift = appData.shifts.find((s) => s.id === selectedShiftIds[0]);
                const evt =
                  myEvents.find((ev) => ev.id === firstShift?.event_id) ||
                  selectedRosterEvent ||
                  myEvents[0];
                if (evt) void handleOpenPaymentModal(evt);
              }}
            >
              Generate Payment QR &amp; Confirm ({selectedShiftIds.length})
            </Button>
          )}
        </div>

        <div className="shifts-list-stack">
          {filteredRosterShifts.map((shift) => {
            const isVerifying = verifyingShiftId === shift.id;
            const isAttended = shift.status === "Completed" && shift.attended !== false;
            const isNoShow = shift.status === "Did Not Attend" || shift.attended === false;
            const isFunded = shift.funding_status === "FUNDED";
            const isSelectable =
              shift.status !== "Cancelled" && shift.status !== "Did Not Attend" && !isFunded;
            const isSelected = selectedShiftIds.includes(shift.id);
            const wageInr =
              Math.round(((shift.agreed_wage_paise || shift.payoutAmountPaise || 0) / 100) * 100) /
              100;
            const matchedWorker = registeredWorkers.find(
              (w) =>
                w.id === shift.worker_id ||
                w.email.toLowerCase() === shift.worker_id?.toLowerCase()
            );

            return (
              <Card key={shift.id} variant="default" className="shift-item-card">
                <div className="shift-card-top">
                  <div>
                    <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
                      {isSelectable && (
                        <label className="roster-select-checkbox">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleShiftSelection(shift.id)}
                          />
                          <span>{isSelected ? "Selected" : "Select"}</span>
                        </label>
                      )}
                      {matchedWorker && (
                        <div className="onduty-worker-chip">
                          <div className="roster-avatar-bubble active" style={{ width: 32, height: 32 }}>
                            {matchedWorker.avatarUrl ? (
                              <img
                                src={matchedWorker.avatarUrl}
                                alt={matchedWorker.name}
                                className="roster-avatar-photo"
                              />
                            ) : (
                              <UserCheck size={15} />
                            )}
                          </div>
                          <div>
                            <strong>{matchedWorker.name}</strong>
                            {matchedWorker.phone && (
                              <span className="onduty-worker-phone">
                                <Phone size={12} /> {matchedWorker.phone}
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                      <span className="shift-duty-pill">{shift.duty}</span>
                      <span className="shift-duty-pill">₹{wageInr.toLocaleString("en-IN")}</span>
                      <span
                        className={`badge ${
                          isFunded ? "badge-published" : "badge-pending-approval"
                        }`}
                      >
                        <span className="badge-dot" />
                        {isFunded ? "Funded & Confirmed" : shift.assignment_status || "Pending Confirmation"}
                      </span>
                      {(() => {
                        const isWorkerAvail = matchedWorker ? Boolean(matchedWorker.available) : true;
                        return (
                          <span
                            className={`roster-status-badge ${isWorkerAvail ? "available" : "unavailable"}`}
                            style={{ fontSize: "0.72rem", padding: "2px 8px" }}
                          >
                            <span className="status-indicator-dot" />
                            {matchedWorker
                              ? isWorkerAvail
                                ? "Available for Duty"
                                : "Currently Off-Duty"
                              : "Crew Assigned"}
                          </span>
                        );
                      })()}
                    </div>
                    <h4 style={{ fontSize: "1.05rem", fontWeight: 700, margin: "6px 0" }}>{shift.title}</h4>
                    <div className="shift-date-time-row">
                      <span>
                        <Calendar size={13} /> {formatDate(shift.date)}
                      </span>
                      <span>
                        <Clock size={13} /> {shift.reporting} - {shift.endTime}
                      </span>
                      <span>
                        <MapPin size={13} /> {shift.venue}
                      </span>
                    </div>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: "0.82rem", color: "var(--ink-secondary)" }}>
                      <Phone size={13} />
                      <span>Lead: {shift.supervisor}</span>
                    </div>
                    <Badge status={shift.status} />
                  </div>
                </div>

                {/* Organizer Attendance Verification & Payout Release Control */}
                <div className="roster-attendance-panel">
                  <div className="attendance-status-header">
                    <span className="attendance-title-text">
                      <UserCheck size={14} /> Organizer Attendance Check
                    </span>
                    {isAttended ? (
                      <span className="attendance-chip attended">
                        <CheckCircle2 size={13} /> Attended · Payout Credited
                      </span>
                    ) : isNoShow ? (
                      <span className="attendance-chip noshow">
                        <AlertTriangle size={13} /> Did Not Attend · Payout Delayed & Strike Applied
                      </span>
                    ) : (
                      <span className="attendance-chip pending">
                        <Clock size={13} /> Awaiting Attendance Verification
                      </span>
                    )}
                  </div>

                  <div className="attendance-action-row">
                    <span className="attendance-instruction">
                      Confirm crew member attendance for this shift:
                    </span>
                    <div className="attendance-btn-pair">
                      <button
                        type="button"
                        className={`attendance-check-btn attend ${isAttended ? "active" : ""}`}
                        disabled={isVerifying || isAttended}
                        onClick={() => handleAttendanceCheck(shift.id, true)}
                        title="Tick to confirm worker attended on site"
                      >
                        <UserCheck size={14} />
                        <span>{isAttended ? "✓ Attended" : "Mark Attended"}</span>
                      </button>

                      <button
                        type="button"
                        className={`attendance-check-btn noshow ${isNoShow ? "active" : ""}`}
                        disabled={isVerifying || isNoShow}
                        onClick={() => handleAttendanceCheck(shift.id, false)}
                        title="Mark worker Did Not Attend (Delays payout, applies warning strike #1 or 2-day suspension #2)"
                      >
                        <UserX size={14} />
                        <span>{isNoShow ? "✗ Did Not Attend" : "Mark Did Not Attend"}</span>
                      </button>

                      {isAttended && (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => {
                            setRatingShift(shift);
                            setRatingScore(shift.rating || 5);
                            setRatingFeedback(shift.feedback || "");
                          }}
                        >
                          <Star size={14} className="text-amber" />
                          <span>{shift.rating ? `Rated ${shift.rating}★` : "Rate Crew"}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
          {filteredRosterShifts.length === 0 && (
            <Card className="empty-requests-card" style={{ padding: 24, textAlign: "center" }}>
              <p className="muted-text">
                {selectedRosterEvent
                  ? `No crew shifts currently assigned to "${selectedRosterEvent.title}".`
                  : "No crew shifts currently assigned to your events."}
              </p>
            </Card>
          )}
        </div>
      </section>

      {/* Modal: Post New Event with 1 or 2 Place Photos & Private Crew Briefing */}
      <Modal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        title="Post New Event · Crew Dispatch"
        description="Set up your event listing, attach venue entrance photos, and write private instructions for attending crew."
      >
        <form onSubmit={handleCreateEvent} className="form-stack">
          <Input
            label="Event Name *"
            placeholder="e.g. Bangalore Literature Gala 2026"
            value={eventTitle}
            onChange={(e) => setEventTitle(e.target.value)}
            required
          />

          <Input
            label="Venue & Area *"
            placeholder="e.g. Palace Grounds, Jayamahal"
            value={eventVenue}
            onChange={(e) => setEventVenue(e.target.value)}
            required
          />

          <div className="modal-form-grid-2">
            <Input
              label="Event Date *"
              type="date"
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              required
            />
            <Input
              label="Reporting Time *"
              type="time"
              value={eventTime}
              onChange={(e) => setEventTime(e.target.value)}
              required
            />
          </div>

          <div className="modal-form-grid-2">
            <Input
              label="End Time *"
              type="time"
              value={eventEndTime}
              onChange={(e) => setEventEndTime(e.target.value)}
              required
            />
            <Input
              label="Payment per Worker (INR ₹) *"
              type="number"
              min="1"
              max="500000"
              value={eventRateInr}
              onChange={(e) => setEventRateInr(e.target.value)}
              icon={<IndianRupee size={15} />}
              required
            />
          </div>

          <div className="modal-form-grid-2">
            <Select
              label="Primary Duty *"
              value={eventDuty}
              onChange={(e) => setEventDuty(e.target.value)}
              options={DUTIES}
            />
            <Input
              label="Crew Required (Count) *"
              type="number"
              min="1"
              max="5000"
              value={eventRequired}
              onChange={(e) => setEventRequired(e.target.value)}
              required
            />
          </div>

          {/* Informational Maximum Crew Budget Preview */}
          <div className="budget-estimate-card">
            <div className="budget-estimate-row">
              <span>Total required workers</span>
              <strong>{Math.max(0, Number(eventRequired) || 0)}</strong>
            </div>
            <div className="budget-estimate-row">
              <span>Payment per worker</span>
              <strong>₹{(Number(eventRateInr) || 0).toLocaleString("en-IN")}</strong>
            </div>
            <div className="budget-estimate-row">
              <span>Estimated maximum crew budget</span>
              <strong>
                ₹
                {(
                  Math.max(0, Number(eventRequired) || 0) * (Number(eventRateInr) || 0)
                ).toLocaleString("en-IN")}
              </strong>
            </div>
            <div className="budget-estimate-row">
              <span>Platform commission</span>
              <strong>5% (only on confirmed crew)</strong>
            </div>
          </div>

          {/* Place Photos Section: Exactly 1 or 2 Images */}
          <div className="form-group">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <label className="form-label">
                📷 {t("label_place_images")}
              </label>
              <span style={{ fontSize: "0.76rem", fontWeight: 700, color: eventImages.length === 2 ? "var(--amber)" : "var(--primary)" }}>
                {eventImages.length} / 2 Selected
              </span>
            </div>

            <div className="photo-uploader-box">
              <label
                className={`btn btn-outline btn-sm ${eventImages.length >= 2 || isUploadingPhoto ? "disabled" : ""}`}
                style={{ cursor: eventImages.length >= 2 || isUploadingPhoto ? "not-allowed" : "pointer" }}
              >
                {isUploadingPhoto ? (
                  <>
                    <Loader2 size={14} className="animate-spin" />
                    <span>Compressing & Uploading to Supabase...</span>
                  </>
                ) : (
                  <>
                    <Camera size={14} />
                    <span>Upload Venue Photo (File)</span>
                  </>
                )}
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFileUpload}
                  disabled={eventImages.length >= 2 || isUploadingPhoto}
                  style={{ display: "none" }}
                />
              </label>

              {isUploadingPhoto && (
                <div style={{ marginTop: "6px", fontSize: "0.78rem", color: "var(--primary)", display: "flex", alignItems: "center", gap: "6px" }}>
                  <Loader2 size={12} className="animate-spin" />
                  <span>Resizing to 1280px WebP and uploading to Supabase Storage bucket...</span>
                </div>
              )}

              <div style={{ margin: "8px 0 4px", fontSize: "0.78rem", color: "var(--ink-muted)" }}>
                Or select from iconic Bengaluru venue photo presets:
              </div>

              <div className="venue-preset-chips-row">
                {VENUE_PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    className="preset-chip-btn"
                    disabled={eventImages.length >= 2}
                    onClick={() => handleAddPresetPhoto(preset.url)}
                  >
                    + {preset.name}
                  </button>
                ))}
              </div>

              {/* Previews of Selected 1 or 2 Photos */}
              {eventImages.length > 0 && (
                <div className="selected-place-photos-preview">
                  {eventImages.map((imgUrl, idx) => (
                    <div key={idx} className="photo-preview-card">
                      <img src={imgUrl} alt={`Selected venue ${idx + 1}`} />
                      <button
                        type="button"
                        className="photo-remove-btn"
                        onClick={() => handleRemovePhoto(idx)}
                        title="Remove photo"
                      >
                        <X size={12} />
                      </button>
                      <span className="photo-counter-tag" style={{ left: 6, right: "auto", bottom: 6 }}>
                        Photo {idx + 1}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Private Crew Briefing Description */}
          <div className="form-group">
            <label className="form-label" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Lock size={14} className="text-amber" />
              <span>{t("label_crew_briefing")}</span>
            </label>
            <textarea
              className="form-textarea"
              rows={3}
              placeholder="e.g. Dress code: Black formal shirt & trousers. Report to Gate 4 back entrance by 3:30 PM. Lead supervisor Pradeep (+91 98450 12345) will distribute entry badges."
              value={eventCrewBriefing}
              onChange={(e) => setEventCrewBriefing(e.target.value)}
            />
            <span style={{ fontSize: "0.74rem", color: "var(--ink-muted)", marginTop: 4 }}>
              🔒 <strong>Confidential:</strong> {t("briefing_helper")}
            </span>
          </div>

          <div className="form-group">
            <label className="form-label">Public Event Description (Optional)</label>
            <textarea
              className="form-textarea"
              rows={2}
              placeholder="Brief overview of the gathering visible to all viewers..."
              value={eventDescription}
              onChange={(e) => setEventDescription(e.target.value)}
            />
          </div>

          <div className="modal-actions-row" style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 20 }}>
            <Button
              variant="outline"
              type="button"
              onClick={() => setIsCreateModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              style={{ background: "var(--organizer)" }}
              type="submit"
              loading={isSubmittingEvent}
              disabled={isSubmittingEvent || isUploadingPhoto}
              icon={<Sparkles size={16} />}
            >
              Save & Publish Event
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Edit Confidential Crew Briefing */}
      {editingBriefingEvent && (
        <Modal
          isOpen={true}
          onClose={() => setEditingBriefingEvent(null)}
          title={`Update Attending Crew Briefing · ${editingBriefingEvent.title}`}
          description="Update instructions, arrival desks, and supervisor contacts for attending crew members."
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div className="crew-private-briefing-box" style={{ margin: 0 }}>
              <div className="briefing-box-header">
                <span className="briefing-title-group">
                  <Lock size={14} /> Confidential Dispatch
                </span>
                <span className="briefing-lock-badge">Attending Crew Only</span>
              </div>
              <p className="briefing-text-content">
                Only workers who have accepted or are assigned to this shift will see these updated instructions.
              </p>
            </div>

            <textarea
              className="form-textarea"
              rows={4}
              value={updatedBriefingText}
              onChange={(e) => setUpdatedBriefingText(e.target.value)}
              placeholder="Enter instructions, dress code, gate numbers, and supervisor phone..."
            />

            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <Button variant="outline" onClick={() => setEditingBriefingEvent(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                style={{ background: "var(--organizer)" }}
                icon={<Send size={15} />}
                onClick={handleSaveBriefingUpdate}
              >
                Broadcast to Attending Crew
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Modal: Staffing Request */}
      <Modal
        isOpen={isRequestModalOpen}
        onClose={() => setIsRequestModalOpen(false)}
        title="Dispatch Staffing Request"
        description="Request extra crew specialists from the Crew's network."
      >
        <form onSubmit={handleCreateRequest} className="form-stack">
          <Select
            label="Target Event *"
            value={selectedEventId}
            onChange={(e) => setSelectedEventId(e.target.value)}
            options={myEvents.map((e) => ({ value: e.id, label: e.title }))}
          />

          <div className="modal-form-grid-2">
            <Select
              label="Duty Role *"
              value={requestDuty}
              onChange={(e) => setRequestDuty(e.target.value)}
              options={DUTIES}
            />
            <Input
              label="Extra Crew Needed *"
              type="number"
              min="1"
              max="500"
              value={requestQty}
              onChange={(e) => setRequestQty(e.target.value)}
              required
            />
          </div>
          <Input
            label="Role-Specific Rate per Worker (INR ₹, optional)"
            type="number"
            min="1"
            max="500000"
            placeholder="Leave blank to use event's default per-worker rate"
            value={requestRateInr}
            onChange={(e) => setRequestRateInr(e.target.value)}
            icon={<IndianRupee size={15} />}
          />

          <div className="modal-actions-row">
            <Button
              variant="outline"
              type="button"
              onClick={() => setIsRequestModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              style={{ background: "var(--organizer)" }}
              type="submit"
              loading={isSubmittingRequest}
              icon={<Send size={16} />}
            >
              Dispatch Request
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Organizer Event QR Payment Collection (Server-Calculated) */}
      <Modal
        isOpen={Boolean(paymentModalEvent)}
        onClose={() => setPaymentModalEvent(null)}
        title={paymentModalEvent ? `Confirm Crew & Pay · ${paymentModalEvent.title}` : "Pay Event Fees"}
        description="You are only charged for selected, confirmed crew assignments plus EasyEvent's 5% platform commission."
        maxWidth="lg"
      >
        {paymentModalEvent && (() => {
          const eventEligibleShifts = appData.shifts.filter(
            (s) =>
              s.event_id === paymentModalEvent.id &&
              s.status !== "Cancelled" &&
              s.status !== "Did Not Attend" &&
              s.funding_status !== "FUNDED"
          );
          const chosenShifts = eventEligibleShifts.filter((s) => selectedShiftIds.includes(s.id));
          const previewSubtotalPaise = chosenShifts.reduce(
            (sum, s) =>
              sum +
              (s.agreed_wage_paise ||
                s.payoutAmountPaise ||
                paymentModalEvent.default_crew_rate_paise ||
                0),
            0
          );
          const previewFeePaise = Math.round((previewSubtotalPaise * 500) / 10000);
          const previewTotalPaise = previewSubtotalPaise + previewFeePaise;
          const displaySubtotal = activeBreakdown?.crewSubtotalPaise ?? previewSubtotalPaise;
          const displayFee = activeBreakdown?.platformFeePaise ?? previewFeePaise;
          const displayTotal = activeBreakdown?.collectionAmountPaise ?? previewTotalPaise;
          const displayCount = activeBreakdown?.confirmedCrewCount ?? chosenShifts.length;

          return (
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div className="budget-estimate-card">
              <div className="budget-estimate-row">
                <span>Confirmed workers selected</span>
                <strong>{displayCount} crew</strong>
              </div>
              <div className="budget-estimate-row">
                <span>Crew subtotal (agreed wages)</span>
                <strong>₹{(displaySubtotal / 100).toLocaleString("en-IN", { minimumFractionDigits: displaySubtotal % 100 === 0 ? 0 : 2 })}</strong>
              </div>
              <div className="budget-estimate-row">
                <span>EasyEvent commission (5%)</span>
                <strong>₹{(displayFee / 100).toLocaleString("en-IN", { minimumFractionDigits: displayFee % 100 === 0 ? 0 : 2 })}</strong>
              </div>
              <div className="budget-estimate-row" style={{ borderTop: "1px dashed #d8ccf2", paddingTop: 8, marginTop: 4 }}>
                <strong>Final payable amount (server-calculated)</strong>
                <strong style={{ color: "var(--primary)", fontSize: "1.06rem" }}>
                  ₹{(displayTotal / 100).toLocaleString("en-IN", { minimumFractionDigits: displayTotal % 100 === 0 ? 0 : 2 })}
                </strong>
              </div>
            </div>

            <form onSubmit={handleInitiatePayment} className="form-stack">
              <Select
                label="Payment Method *"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                options={[
                  { value: "UPI_QR", label: "Dynamic Provider UPI QR" },
                  { value: "UPI", label: "UPI App Intent" },
                  { value: "NETBANKING", label: "NetBanking / NEFT" },
                  { value: "BANK_TRANSFER", label: "Bank Transfer" },
                ]}
              />

              <Button
                type="submit"
                variant="primary"
                loading={isInitiatingPayment}
                disabled={isInitiatingPayment || chosenShifts.length === 0}
                icon={<QrCode size={16} />}
              >
                Generate Payment QR &amp; Confirm Crew
              </Button>
            </form>

            {activeQrPayment && (
              <div className="organizer-qr-payment-card">
                <div className="qr-payment-visual-col">
                  <img
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
                      activeQrPayment.qr_payload || ""
                    )}`}
                    alt="SANGAM Collection QR Code"
                    width={176}
                    height={176}
                    style={{ borderRadius: 12, border: "2px solid var(--border-soft)", background: "#fff", padding: 6 }}
                  />
                </div>
                <div className="qr-payment-info-col">
                  <span className="badge badge-pending-approval">
                    <span className="badge-dot" /> {activeQrPayment.status} PROVIDER WEBHOOK
                  </span>
                  <h4 style={{ margin: "8px 0 4px" }}>
                    Payable: ₹{((activeQrPayment.amount_paise_exact || activeQrPayment.amount_paise || activeQrPayment.amount * 100) / 100).toLocaleString("en-IN", { minimumFractionDigits: (activeQrPayment.amount_paise_exact || 0) % 100 === 0 ? 0 : 2 })}
                  </h4>
                  <p className="muted-text" style={{ fontSize: "0.82rem", marginBottom: 8 }}>
                    Order ID: <code>{activeQrPayment.provider_order_id || activeQrPayment.provider_transaction_id}</code>
                  </p>
                  <p className="muted-text" style={{ fontSize: "0.8rem", marginBottom: 12 }}>
                    Assignments confirm automatically once the payment provider webhook verifies this transaction.
                  </p>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <Button
                      variant="outline"
                      size="sm"
                      icon={<Copy size={13} />}
                      onClick={() => {
                        navigator.clipboard?.writeText(activeQrPayment.qr_payload || "");
                        showToast("Payment order link copied!", "info");
                      }}
                    >
                      Copy Order Link
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {organizerPayments.filter((p) => p.event_id === paymentModalEvent.id).length > 0 && (
              <div>
                <h5 style={{ marginBottom: 8 }}>Recent Collections for This Event</h5>
                <div className="admin-table-container">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Order / Txn ID</th>
                        <th>Amount</th>
                        <th>Status</th>
                        <th>UTR Ref</th>
                      </tr>
                    </thead>
                    <tbody>
                      {organizerPayments
                        .filter((p) => p.event_id === paymentModalEvent.id)
                        .map((p) => (
                          <tr key={p.id}>
                            <td><code>{p.provider_order_id || p.provider_transaction_id}</code></td>
                            <td>₹{((p.amount_paise_exact || p.amount_paise || p.amount * 100) / 100).toLocaleString("en-IN")}</td>
                            <td>
                              <span
                                className={`badge ${
                                  p.status === "VERIFIED" ? "badge-published" : "badge-pending-approval"
                                }`}
                              >
                                <span className="badge-dot" />
                                {p.status}
                              </span>
                            </td>
                            <td>{p.provider_reference_id || "Pending verification"}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
          );
        })()}
      </Modal>

      {/* Modal: Crew Performance Rating */}
      <Modal
        isOpen={Boolean(ratingShift)}
        onClose={() => setRatingShift(null)}
        title="Rate Crew Performance"
        description={ratingShift ? `${ratingShift.title} · ${ratingShift.duty}` : undefined}
      >
        {ratingShift && (
          <form onSubmit={handleSubmitRating} className="form-stack">
            <div className="rating-stars-picker">
              {[1, 2, 3, 4, 5].map((num) => (
                <button
                  key={num}
                  type="button"
                  className={`rating-star-btn ${ratingScore >= num ? "selected" : ""}`}
                  onClick={() => setRatingScore(num)}
                >
                  <Star size={22} fill={ratingScore >= num ? "#f59e0b" : "none"} />
                </button>
              ))}
              <span className="font-semibold" style={{ marginLeft: 8 }}>
                {ratingScore} / 5 Stars
              </span>
            </div>

            <div className="form-group">
              <label className="form-label">Performance Feedback (Optional)</label>
              <textarea
                className="form-textarea"
                rows={3}
                placeholder="e.g. Punctual arrival, courteous with VIP guests..."
                value={ratingFeedback}
                onChange={(e) => setRatingFeedback(e.target.value)}
              />
            </div>

            <div className="modal-actions-row">
              <Button variant="outline" type="button" onClick={() => setRatingShift(null)}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" loading={isSubmittingRating}>
                Save Rating
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <section style={{ marginTop: 20, display: "flex", flexDirection: "column", gap: 18 }}>
        <OrganizerAiAssistant
          defaultTitle={eventTitle}
          defaultVenue={eventVenue}
          defaultDate={eventDate}
          defaultDuty={eventDuty}
          defaultRequiredCrew={Number(eventRequired) || 10}
          onApplyDescription={({ description, briefingNotes }) => {
            setEventDescription(description);
            setEventCrewBriefing(briefingNotes);
            setIsCreateModalOpen(true);
          }}
        />
        <ConnectedAccountsCard />
      </section>
    </div>
  );
}
