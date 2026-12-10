import { useState, useEffect, useRef, type ChangeEvent, type FormEvent } from "react";
import {
  Calendar,
  Clock,
  MapPin,
  Navigation,
  CheckCircle2,
  CalendarCheck,
  AlertCircle,
  Briefcase,
  ShieldAlert,
  IndianRupee,
  ArrowRight,
  FileText,
  CheckCircle,
  Camera,
  Users,
  AlertTriangle,
  XCircle,
  Download,
  Bell,
  QrCode,
  Edit3,
  BadgeCheck,
  Search,
  Lock,
  Upload,
  User,
  Trash2,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import { useToast } from "../context/ToastContext";
import { LanguageSelector } from "../components/common/LanguageSelector";
import { ConnectedAccountsCard } from "../components/auth/ConnectedAccountsCard";
import { api } from "../api/client";
import {
  dateKey,
  formatDate,
  formatTime,
  getDutyHourlyRate,
  parseShiftHours,
  getAutoShiftProgress,
  DUTIES,
} from "../data/mockData";
import type { PaymentNotificationItem, Shift, WorkerEarningsSummary } from "../types";
import { Button } from "../components/common/Button";
import { Card } from "../components/common/Card";
import { Badge } from "../components/common/Badge";
import { StatCard } from "../components/common/StatCard";
import { Modal } from "../components/common/Modal";
import { Input } from "../components/common/Input";
import { Select } from "../components/common/Select";
import {
  EventDetailsAndMapModal,
  eventToModalTarget,
  shiftToModalTarget,
  type EventModalTarget,
} from "../components/events/EventDetailsAndMapModal";
import { generateCrewEarningsPdf } from "../utils/pdfStatement";
import { optimizeImage } from "../utils/imageOptimizer";

type ShiftFilter = "all" | "upcoming" | "completed";

export function WorkerDashboard({ navigate }: { navigate: (route: string) => void }) {
  const {
    currentUser,
    appData,
    publicEvents,
    logout,
    updateAvailability,
    applyForShift,
    cancelWorkerShift,
    workerCheckIn,
    workerCheckOut,
    updateProfile,
    uploadImage,
  } = useAuth();
  const { t } = useLanguage();
  const { showToast } = useToast();

  const [filter, setFilter] = useState<ShiftFilter>("all");
  const [applyingEventId, setApplyingEventId] = useState<string | null>(null);
  const [cancellingShift, setCancellingShift] = useState<Shift | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);

  // Check-in / profile / notifications / opportunities filter state
  const [checkinShift, setCheckinShift] = useState<Shift | null>(null);
  const [checkinCodeInput, setCheckinCodeInput] = useState("");
  const [isCheckingInOut, setIsCheckingInOut] = useState(false);

  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isAvailabilityModalOpen, setIsAvailabilityModalOpen] = useState(false);
  const [isConfirmTurnOffModalOpen, setIsConfirmTurnOffModalOpen] = useState(false);
  const [turningOffAvailability, setTurningOffAvailability] = useState(false);
  const availabilityPromptedForUserRef = useRef<string | null>(null);
  const profilePromptedForUserRef = useRef<string | null>(null);
  const [profileName, setProfileName] = useState(currentUser?.name || "");
  const [profileEmail, setProfileEmail] = useState(currentUser?.email || "");
  const [profilePhone, setProfilePhone] = useState(currentUser?.phone || "");
  const [profileAvatarUrl, setProfileAvatarUrl] = useState<string>(currentUser?.avatarUrl || "");
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  const [notifications, setNotifications] = useState<PaymentNotificationItem[]>([]);
  const [workerEarnings, setWorkerEarnings] = useState<WorkerEarningsSummary | null>(null);
  const [destModalOpen, setDestModalOpen] = useState(false);
  const [destType, setDestType] = useState<"UPI" | "BANK_ACCOUNT">("UPI");
  const [destHolderName, setDestHolderName] = useState(currentUser?.name || "");
  const [destUpiVpa, setDestUpiVpa] = useState("");
  const [destBankAcc, setDestBankAcc] = useState("");
  const [destBankIfsc, setDestBankIfsc] = useState("");
  const [savingDest, setSavingDest] = useState(false);
  const [oppSearch, setOppSearch] = useState("");
  const [oppDuty, setOppDuty] = useState("all");
  const [inspectTarget, setInspectTarget] = useState<{
    target: EventModalTarget;
    tab: "details" | "map";
  } | null>(null);

  useEffect(() => {
    if (currentUser?.role === "worker") {
      api.getNotifications().then(setNotifications).catch(() => {});
      api.getWorkerEarnings().then(setWorkerEarnings).catch(() => {});
      setProfileName(currentUser.name || "");
      setProfileEmail(currentUser.email || "");
      setProfilePhone(currentUser.phone || "");
      setProfileAvatarUrl(currentUser.avatarUrl || "");
      setDestHolderName(currentUser.name || "");
    }
  }, [currentUser]);

  useEffect(() => {
    if (currentUser?.role !== "worker") return;
    const scheduledTimers: number[] = [];

    if (availabilityPromptedForUserRef.current !== currentUser.id) {
      availabilityPromptedForUserRef.current = currentUser.id;
      const base = new Date();
      const next7Keys = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(base);
        d.setDate(base.getDate() + i);
        return dateKey(d);
      });
      const upcomingSelected = (appData.availableDates || []).filter((k) =>
        next7Keys.includes(k)
      );

      if (!appData.available) {
        scheduledTimers.push(
          window.setTimeout(() => {
            showToast(
              "You're currently marked Temporarily Unavailable. Turn ON availability or select open days in Weekly Availability to receive Bengaluru shift offers.",
              "info"
            );
          }, 5000)
        );
      } else if (upcomingSelected.length === 0) {
        scheduledTimers.push(
          window.setTimeout(() => {
            showToast(
              "You're marked Available, but haven't picked your upcoming open days yet. Select dates in your Weekly Availability Roster!",
              "info"
            );
          }, 5000)
        );
      } else {
        const preview = upcomingSelected
          .slice(0, 3)
          .map((k) => formatDate(k))
          .join(", ");
        const suffix =
          upcomingSelected.length > 3 ? ` +${upcomingSelected.length - 3} more` : "";
        scheduledTimers.push(
          window.setTimeout(() => {
            showToast(
              `Weekly Roster Active: You are available for ${upcomingSelected.length} day(s) (${preview}${suffix}).`,
              "success"
            );
          }, 5000)
        );
      }
    }

    if (profilePromptedForUserRef.current !== currentUser.id) {
      profilePromptedForUserRef.current = currentUser.id;
      if (!currentUser.avatarUrl || !currentUser.phone || !currentUser.name?.trim()) {
        scheduledTimers.push(
          window.setTimeout(() => {
            showToast(
              "Please complete your profile setup — add a profile picture and verify your name & email.",
              "info"
            );
          }, 10000)
        );
      }
    }

    return () => {
      scheduledTimers.forEach((id) => window.clearTimeout(id));
    };
  }, [currentUser?.id]);

  const isSuspended = Boolean(
    currentUser?.suspendedUntil && new Date(currentUser.suspendedUntil) > new Date()
  );

  const today = new Date();
  const todayKey = dateKey(today);

  // STRICT ACCESS ISOLATION:
  // If not authenticated, require Crew's sign in
  if (!currentUser) {
    return (
      <div className="dashboard-page-container">
        <Card variant="elevated" className="access-restricted-card">
          <div className="restriction-icon-bubble">
            <Briefcase size={36} />
          </div>
          <h2 className="restriction-title">Crew's Sign In Required</h2>
          <p className="restriction-text">
            Please sign in with your Crew's account to access your assigned shifts,
            on-site organizer briefings, availability schedule, and daily earnings ledger.
          </p>
          <div className="button-row justify-center">
            <Button
              variant="primary"
              icon={<Briefcase size={16} />}
              onClick={() => navigate("/auth/worker")}
            >
              Sign In as Crew's
            </Button>
            <Button
              variant="outline"
              onClick={() => navigate("/")}
            >
              Return to Home
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  // If signed in with a non-worker role (e.g. Organizer or Admin), STRICTLY BLOCK access.
  if (currentUser.role !== "worker") {
    return (
      <div className="dashboard-page-container">
        <Card variant="elevated" className="access-restricted-card">
          <div className="restriction-icon-bubble">
            <ShieldAlert size={36} />
          </div>
          <h2 className="restriction-title">Access Restricted · Crew's Hub Only</h2>
          <p className="restriction-text">
            You are signed in as <strong>{currentUser.name}</strong> with the{" "}
            <span className="restriction-role-pill">{currentUser.role === "organizer" ? "EVENT ORGANIZER" : currentUser.role.toUpperCase()}</span> role.
            For privacy, data protection, and operational security, each role is strictly isolated.
            Crew's and event organizers cannot view each other's dashboards.
          </p>
          <div className="button-row justify-center">
            <Button
              variant="primary"
              onClick={async () => {
                await logout();
                navigate("/auth/worker");
              }}
            >
              Sign In as Crew
            </Button>
            <Button
              variant="outline"
              onClick={() => navigate("/")}
            >
              Back to Home
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const isUpcoming = (shift: Shift) => {
    const prog = getAutoShiftProgress(shift);
    return !prog.isCompletedEvent && !prog.isCancelled && !prog.isDidNotAttend;
  };

  const isCompleted = (shift: Shift) => {
    const prog = getAutoShiftProgress(shift);
    return prog.isCompletedEvent;
  };

  const visibleShifts = appData.shifts
    .filter((s) => {
      if (filter === "upcoming") return isUpcoming(s);
      if (filter === "completed") return isCompleted(s);
      return true;
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  const completedShifts = appData.shifts.filter(isCompleted);
  const upcomingCount = appData.shifts.filter(isUpcoming).length;
  const completedCount = completedShifts.length;

  // Calculate hours worked this month
  const hoursThisMonth = appData.shifts.reduce((total, shift) => {
    const currentMonthPrefix = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
    if (!shift.date.startsWith(currentMonthPrefix) || shift.status === "Cancelled") return total;
    return total + parseShiftHours(shift.reporting, shift.endTime || shift.end_time || "05:00 PM");
  }, 0);

  // Shifts attended / ongoing today
  const attendedTodayShifts = appData.shifts.filter((s) => {
    const prog = getAutoShiftProgress(s);
    return s.date === todayKey && (prog.isCompletedEvent || prog.isOngoingReporting);
  });

  const todayDailyEarnings = attendedTodayShifts.reduce((acc, shift) => {
    const agreedPaise = shift.agreed_wage_paise || shift.payoutAmountPaise || 0;
    return acc + Math.round(agreedPaise / 100);
  }, 0);

  // Use authoritative backend payout/agreed earnings rather than frontend hourly guesses
  const totalEarnings = workerEarnings
    ? Math.round((workerEarnings.paidPaise || workerEarnings.fundedPaise || 0) / 100)
    : completedShifts.reduce((acc, shift) => {
        const agreedPaise = shift.agreed_wage_paise || shift.payoutAmountPaise || 0;
        return acc + Math.round(agreedPaise / 100);
      }, 0);

  const handleSaveDestination = async (e: FormEvent) => {
    e.preventDefault();
    if (savingDest) return;
    setSavingDest(true);
    try {
      await api.saveWorkerPayoutDestination({
        destinationType: destType,
        accountHolderName: destHolderName.trim(),
        ...(destType === "UPI"
          ? { upiVpa: destUpiVpa.trim() }
          : { bankAccountNumber: destBankAcc.trim(), bankIfsc: destBankIfsc.trim() }),
        isDefault: true,
      });
      const updated = await api.getWorkerEarnings();
      setWorkerEarnings(updated);
      setDestModalOpen(false);
      setDestUpiVpa("");
      setDestBankAcc("");
      setDestBankIfsc("");
      showToast("Verified payout destination saved!", "success");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Could not verify payout destination.";
      showToast(msg, "error");
    } finally {
      setSavingDest(false);
    }
  };

  // All attended events for the Ledger (completed or active on duty)
  const attendedLedgerShifts = appData.shifts
    .filter((s) => {
      const prog = getAutoShiftProgress(s);
      return prog.isCompletedEvent || prog.isOngoingReporting;
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const next7DateKeys = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    return dateKey(d);
  });

  const selectedUpcomingCount = (appData.availableDates || []).filter((d) =>
    next7DateKeys.includes(d)
  ).length;

  const allDatesSelected =
    next7DateKeys.length > 0 &&
    next7DateKeys.every((k) => Boolean(appData.availableDates?.includes(k)));

  const handleToggleAllDates = () => {
    if (allDatesSelected) {
      void updateAvailability({ available: true, availableDates: [] });
      showToast("Cleared selected dates. Pick specific days below.", "info");
    } else {
      void updateAvailability({ available: true, availableDates: next7DateKeys });
      showToast("All 7 upcoming dates selected automatically! Ready for shifts.", "success");
    }
  };

  const handleAvailabilitySwitchChange = (nextAvailable: boolean) => {
    if (nextAvailable) {
      void updateAvailability({ available: true });
      showToast(
        "Marked Available! Select specific dates or tap 'All Dates Available' below.",
        "success"
      );
    } else {
      setIsConfirmTurnOffModalOpen(true);
      showToast(
        "Confirm turning off availability — selected dates will be automatically removed.",
        "info"
      );
    }
  };

  const handleConfirmTurnOffAvailability = async () => {
    setTurningOffAvailability(true);
    try {
      await updateAvailability({ available: false, availableDates: [] });
      setIsConfirmTurnOffModalOpen(false);
      setIsAvailabilityModalOpen(false);
      showToast(
        "Marked as Temporarily Unavailable — all selected dates have been removed.",
        "info"
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to update availability.";
      showToast(msg, "error");
    } finally {
      setTurningOffAvailability(false);
    }
  };

  const handleToggleDate = (key: string) => {
    const current = appData.availableDates || [];
    const isAlreadySelected = current.includes(key);
    const updated = isAlreadySelected
      ? current.filter((d) => d !== key)
      : [...current, key];

    const formattedDate = formatDate(key);

    if (!appData.available && !isAlreadySelected) {
      void updateAvailability({ available: true, availableDates: updated });
      showToast(`Marked Available! Selected ${formattedDate} for event duties.`, "success");
      return;
    }

    void updateAvailability({ availableDates: updated });

    if (!isAlreadySelected) {
      showToast(`Selected ${formattedDate}! Marked available for duties as you need.`, "success");
    } else {
      showToast(`Removed ${formattedDate} from your availability roster.`, "info");
    }
  };

  const handleApply = async (eventId: string, duty: string) => {
    if (applyingEventId === eventId) return;
    if (isSuspended) {
      showToast(
        "Account Suspended: You cannot accept new shifts due to repeat unattended shift violations.",
        "error"
      );
      return;
    }
    setApplyingEventId(eventId);
    try {
      await applyForShift(eventId, duty);
      showToast(
        "Shift Confirmed! 🎉 Your slot is booked. Note: You can cancel free up to 4 hours before reporting time.",
        "success"
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Could not apply for shift.";
      showToast(msg, "error");
    } finally {
      setApplyingEventId(null);
    }
  };

  const handleConfirmCancelShift = async () => {
    if (!cancellingShift) return;
    setIsCancelling(true);
    try {
      await cancelWorkerShift(cancellingShift.id);
      showToast("Shift cancelled successfully. Your position has been released for another crew member.");
      setCancellingShift(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Could not cancel shift.";
      showToast(msg, "error");
    } finally {
      setIsCancelling(false);
    }
  };

  const handleConfirmCheckIn = async (e: FormEvent) => {
    e.preventDefault();
    if (!checkinShift) return;
    setIsCheckingInOut(true);
    try {
      await workerCheckIn(checkinShift.id, checkinCodeInput.trim() || undefined);
      showToast(`Checked in on-site for ${checkinShift.title}!`, "success");
      setCheckinShift(null);
      setCheckinCodeInput("");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Check-in failed.";
      showToast(msg, "error");
    } finally {
      setIsCheckingInOut(false);
    }
  };

  const handleCheckOut = async (shift: Shift) => {
    setIsCheckingInOut(true);
    try {
      await workerCheckOut(shift.id);
      showToast(`Check-out timestamp logged for ${shift.title}. Awaiting payout confirmation.`, "success");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Check-out failed.";
      showToast(msg, "error");
    } finally {
      setIsCheckingInOut(false);
    }
  };

  const handleProfilePhotoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const optimized = await optimizeImage(file, {
        maxWidth: 480,
        maxHeight: 480,
        quality: 0.84,
      });
      const uploaded = await uploadImage(optimized.dataUrl, file.name, "avatars");
      setProfileAvatarUrl(uploaded.url);
      showToast("Profile photo uploaded! Click Save Profile to apply.", "success");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Could not upload profile photo.";
      showToast(msg, "error");
    } finally {
      setUploadingAvatar(false);
      e.target.value = "";
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (savingProfile) return;
    const trimmedName = profileName.trim();
    const trimmedEmail = profileEmail.trim().toLowerCase();
    if (!trimmedName) {
      showToast("Full name is required.", "error");
      return;
    }
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      showToast("Enter a valid email address.", "error");
      return;
    }

    setSavingProfile(true);
    try {
      const payload: {
        name?: string;
        email?: string;
        avatarUrl?: string | null;
        phone?: string;
      } = {
        name: trimmedName,
        email: trimmedEmail,
        avatarUrl: profileAvatarUrl || null,
      };
      // Only allow setting phone if not previously locked on registration
      if (!currentUser?.phone) {
        const cleanPhone = profilePhone.replace(/\D/g, "").slice(0, 10);
        if (cleanPhone.length !== 10) {
          showToast("Enter a valid 10-digit UPI-linked mobile number.", "error");
          setSavingProfile(false);
          return;
        }
        payload.phone = cleanPhone;
      }

      await updateProfile(payload);
      showToast("Crew profile updated successfully!", "success");
      setIsProfileModalOpen(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to update profile.";
      showToast(msg, "error");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDownloadStatement = () => {
    const header = "Event,Venue,Date,Time,Duty,Hours,Payout (INR),Status\n";
    const rows = attendedLedgerShifts
      .map((s) => {
        const startTime = s.reporting || "09:00 AM";
        const endTime = s.endTime || s.end_time || "05:00 PM";
        const hrs = parseShiftHours(startTime, endTime);
        const pay = Math.round(hrs * getDutyHourlyRate(s.duty));
        return `"${s.title.replace(/"/g, '""')}","${s.venue.replace(/"/g, '""')}","${s.date}","${startTime} - ${endTime}","${s.duty}",${hrs},${pay},"${s.payoutStatus || s.status}"`;
      })
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `SANGAM-Earnings-${todayKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Downloaded verified earnings statement (CSV).", "success");
  };

  const handleDownloadPdfStatement = () => {
    try {
      generateCrewEarningsPdf({
        workerName: currentUser?.name || "Crew Member",
        workerEmail: currentUser?.email || "",
        upiNumber: upiPhoneNumber,
        todayDailyEarnings,
        totalEarned: totalEarnings,
        attendedShifts: attendedLedgerShifts,
        generatedDateKey: todayKey,
      });
      showToast("Downloaded Earnings & Attendance PDF Statement!", "success");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Could not generate PDF statement.";
      showToast(msg, "error");
    }
  };

  const openEvents = publicEvents.filter((e) => {
    const alreadyBooked = appData.shifts.some(
      (s) => (s.event_id === e.id || s.title === e.title) && s.status !== "Cancelled"
    );
    if (alreadyBooked) return false;
    if (oppDuty !== "all" && e.duty.toLowerCase() !== oppDuty.toLowerCase()) return false;
    if (oppSearch.trim()) {
      const q = oppSearch.toLowerCase().trim();
      return (
        e.title.toLowerCase().includes(q) ||
        e.venue.toLowerCase().includes(q) ||
        e.duty.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const upiPhoneNumber = currentUser?.phone
    ? currentUser.phone.replace(/@upi$/i, "").trim()
    : "";

  return (
    <div className="dashboard-page-container">
      {/* Top Banner with Indian Language Selector on Upper Right */}
      <div className="dashboard-header-block">
        <div>
          <span className="dashboard-eyebrow">{t("crew_eyebrow")}</span>
          <h1 className="dashboard-title">
            {t("crew_title", { name: currentUser?.name || "Crew Member" })}
          </h1>
          <p className="dashboard-subtitle">{t("crew_subtitle")}</p>
        </div>

        <div className="dashboard-header-actions">
          {/* Upper Right Indian Language Selector */}
          <LanguageSelector variant="header" />
          <Button
            variant="outline"
            size="sm"
            icon={
              currentUser?.avatarUrl ? (
                <img
                  src={currentUser.avatarUrl}
                  alt=""
                  className="profile-avatar-thumb"
                />
              ) : (
                <Edit3 size={14} />
              )
            }
            onClick={() => setIsProfileModalOpen(true)}
          >
            Profile &amp; UPI ({upiPhoneNumber || "Add UPI Phone"})
          </Button>
        </div>
      </div>

      {(!currentUser?.avatarUrl || !currentUser?.phone || !currentUser?.name?.trim()) && (
        <div className="profile-setup-alert-bar" role="status">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <AlertCircle size={18} style={{ color: "var(--saffron-deep)", flexShrink: 0 }} />
            <span>
              Please complete your profile setup (upload a profile photo and confirm your name &amp; email).
            </span>
          </div>
          <Button
            variant="primary"
            size="sm"
            className="btn-purple-gradient"
            onClick={() => setIsProfileModalOpen(true)}
          >
            Complete Profile Setup
          </Button>
        </div>
      )}

      {/* Verification & Notifications Strip */}
      <div className="worker-profile-status-strip">
        <div className="profile-verification-badges">
          <span className="badge badge-verified">
            <BadgeCheck size={13} />
            {currentUser?.verified ? "Verified Bengaluru Crew" : "Crew Active Profile"}
          </span>
          <span className="upi-handle-chip">
            <IndianRupee size={12} /> UPI ID:{" "}
            <strong>{upiPhoneNumber || "Not Linked"}</strong>
          </span>
        </div>

        {notifications.filter((n) => !n.is_read).length > 0 && (
          <div className="worker-unread-notif-bar">
            <Bell size={14} className="text-purple" />
            <span>{notifications.find((n) => !n.is_read)?.message}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: "2px 8px", height: "auto", fontSize: "0.75rem" }}
              onClick={() => {
                const unread = notifications.find((n) => !n.is_read);
                if (unread) {
                  api.markNotificationRead(unread.id).catch(() => {});
                  setNotifications((prev) =>
                    prev.map((n) => (n.id === unread.id ? { ...n, is_read: true } : n))
                  );
                }
              }}
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* Disciplinary Notice / Suspension Alert Banner */}
      {isSuspended ? (
        <div className="disciplinary-banner suspension-alert-banner">
          <div className="alert-icon-box">
            <AlertTriangle size={24} />
          </div>
          <div className="alert-content-box">
            <h4>Account Suspended for 2 Days</h4>
            <p>
              Your account has been temporarily suspended until{" "}
              <strong>
                {currentUser?.suspendedUntil
                  ? new Date(currentUser.suspendedUntil).toLocaleString("en-IN")
                  : "in 2 days"}
              </strong>{" "}
              due to 2 unattended shift violations. During this period, you cannot accept new event shifts.
            </p>
          </div>
        </div>
      ) : currentUser?.warnings && currentUser.warnings > 0 ? (
        <div className="disciplinary-banner warning-alert-banner">
          <div className="alert-icon-box">
            <AlertCircle size={24} />
          </div>
          <div className="alert-content-box">
            <h4>Disciplinary Notice: Warning #{currentUser.warnings} Issued</h4>
            <p>
              {currentUser.warningReason ||
                "An organizer marked you as 'Did Not Attend' for a booked shift. Your payout for that shift is delayed under review."}
              <br />
              <strong>Notice:</strong> A second unattended shift violation will trigger an automatic 2-day account suspension.
            </p>
          </div>
        </div>
      ) : null}

      {/* KPI Stats Grid */}
      <div className="stat-cards-grid">
        <StatCard
          label={t("stat_today_earning")}
          value={`₹${todayDailyEarnings.toLocaleString("en-IN")}`}
          caption={
            attendedTodayShifts.length > 0
              ? t("stat_today_caption", { count: attendedTodayShifts.length })
              : t("stat_today_none")
          }
          color="emerald"
          icon={<IndianRupee size={22} />}
        />
        <StatCard
          label={t("stat_total_earning")}
          value={`₹${totalEarnings.toLocaleString("en-IN")}`}
          caption={t("stat_total_caption", { count: completedCount })}
          color="purple"
          icon={<CheckCircle size={22} />}
        />
        <StatCard
          label={t("stat_upcoming_shifts")}
          value={upcomingCount}
          caption={t("stat_upcoming_caption")}
          color="blue"
          icon={<CalendarCheck size={22} />}
        />
        <StatCard
          label={t("stat_monthly_hours")}
          value={`${hoursThisMonth.toFixed(1)}h`}
          caption={t("stat_monthly_caption")}
          color="amber"
          icon={<Clock size={22} />}
        />
      </div>

      {/* Individual Earnings & Verified Payout Destination Section */}
      <section className="worker-earnings-section" style={{ marginBottom: 32 }}>
        <div className="section-filter-bar">
          <div>
            <h2 className="section-title-md">Individual Earnings &amp; Verified Payouts</h2>
            <p className="muted-text">
              Server-verified wages, funding status, and direct UPI/bank payout tracking.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            icon={<BadgeCheck size={15} />}
            onClick={() => setDestModalOpen(true)}
          >
            {workerEarnings?.destinations?.length
              ? `Payout Dest: ${workerEarnings.destinations.find((d) => d.is_default)?.masked_label || workerEarnings.destinations[0].masked_label}`
              : "Add Verified UPI / Bank"}
          </Button>
        </div>

        <div className="worker-earnings-pills-grid">
          <Card className="worker-earning-mini-card">
            <span className="table-subtext">Total Agreed</span>
            <strong>₹{((workerEarnings?.totalAgreedPaise || 0) / 100).toLocaleString("en-IN")}</strong>
          </Card>
          <Card className="worker-earning-mini-card">
            <span className="table-subtext">Funded</span>
            <strong className="text-emerald">₹{((workerEarnings?.fundedPaise || 0) / 100).toLocaleString("en-IN")}</strong>
          </Card>
          <Card className="worker-earning-mini-card">
            <span className="table-subtext">Pending Funding</span>
            <strong>₹{((workerEarnings?.pendingPaise || 0) / 100).toLocaleString("en-IN")}</strong>
          </Card>
          <Card className="worker-earning-mini-card">
            <span className="table-subtext">Eligible</span>
            <strong>₹{((workerEarnings?.eligiblePaise || 0) / 100).toLocaleString("en-IN")}</strong>
          </Card>
          <Card className="worker-earning-mini-card">
            <span className="table-subtext">Processing</span>
            <strong className="text-purple">₹{((workerEarnings?.processingPaise || 0) / 100).toLocaleString("en-IN")}</strong>
          </Card>
          <Card className="worker-earning-mini-card">
            <span className="table-subtext">Successfully Paid</span>
            <strong className="text-emerald">₹{((workerEarnings?.paidPaise || 0) / 100).toLocaleString("en-IN")}</strong>
          </Card>
          <Card className="worker-earning-mini-card">
            <span className="table-subtext">Failed</span>
            <strong className="text-danger">₹{((workerEarnings?.failedPaise || 0) / 100).toLocaleString("en-IN")}</strong>
          </Card>
        </div>

        {workerEarnings && workerEarnings.assignments.length > 0 && (
          <div className="shifts-list-stack" style={{ marginTop: 14 }}>
            {workerEarnings.assignments.map((a) => (
              <Card key={a.shiftId} variant="default" className="shift-item-card">
                <div className="shift-card-top">
                  <div>
                    <h4 style={{ margin: "0 0 4px" }}>{a.eventTitle}</h4>
                    <div className="shift-date-time-row">
                      <span><Calendar size={13} /> {formatDate(a.eventDate)}</span>
                      <span><Briefcase size={13} /> {a.duty}</span>
                    </div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <strong style={{ fontSize: "1.08rem" }}>
                      ₹{(a.agreedWagePaise / 100).toLocaleString("en-IN")}
                    </strong>
                    <div className="table-subtext">Agreed wage</div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                  <span className="badge badge-verified">Assignment: {a.assignmentStatus}</span>
                  <span className={`badge ${a.fundingStatus === "FUNDED" ? "badge-published" : "badge-pending-approval"}`}>
                    Funding: {a.fundingStatus}
                  </span>
                  <span className="badge badge-verified">Attendance: {a.attendanceStatus}</span>
                  <span className={`badge ${a.payoutStatus === "PAID" ? "badge-published" : a.payoutStatus === "FAILED" ? "badge-cancelled" : "badge-pending-approval"}`}>
                    Payout: {a.payoutStatus}
                  </span>
                </div>
                {a.failureMessage && (
                  <p className="table-subtext text-danger" style={{ marginTop: 8 }}>
                    {a.failureMessage}
                  </p>
                )}
              </Card>
            ))}
          </div>
        )}
      </section>

      <Modal
        isOpen={destModalOpen}
        onClose={() => setDestModalOpen(false)}
        title="Verified Payout Destination"
        description="Add your real UPI ID or Bank Account for verified automated crew payouts."
      >
        <form onSubmit={handleSaveDestination} className="form-stack">
          <Select
            label="Destination Type *"
            value={destType}
            onChange={(e) => setDestType(e.target.value as "UPI" | "BANK_ACCOUNT")}
            options={[
              { value: "UPI", label: "Verified UPI VPA" },
              { value: "BANK_ACCOUNT", label: "Bank Account (IMPS / NEFT)" },
            ]}
          />
          <Input
            label="Account Holder Name *"
            value={destHolderName}
            onChange={(e) => setDestHolderName(e.target.value)}
            required
          />
          {destType === "UPI" ? (
            <Input
              label="UPI ID (VPA) *"
              placeholder="e.g. name@okicici"
              value={destUpiVpa}
              onChange={(e) => setDestUpiVpa(e.target.value)}
              required
            />
          ) : (
            <div className="modal-form-grid-2">
              <Input
                label="Bank Account Number *"
                value={destBankAcc}
                onChange={(e) => setDestBankAcc(e.target.value)}
                required
              />
              <Input
                label="IFSC Code *"
                placeholder="e.g. HDFC0001234"
                value={destBankIfsc}
                onChange={(e) => setDestBankIfsc(e.target.value)}
                required
              />
            </div>
          )}
          <div className="modal-actions-row">
            <Button variant="outline" type="button" onClick={() => setDestModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" loading={savingDest} disabled={savingDest}>
              Verify &amp; Save Destination
            </Button>
          </div>
        </form>
      </Modal>

      <section style={{ marginTop: 18, marginBottom: 18 }}>
        <ConnectedAccountsCard />
      </section>

      {/* Attended Events & Daily Earnings Ledger */}
      <section className="earnings-ledger-section">
        <div className="section-filter-bar">
          <div>
            <h2 className="section-title-md">{t("ledger_title")}</h2>
            <p className="muted-text">{t("ledger_subtitle")}</p>
          </div>
          <div className="payout-summary-pill" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span className="payout-status-chip">
              <CheckCircle2 size={13} /> {t("ledger_payout_active")}
            </span>
            <Button
              variant="primary"
              size="sm"
              className="btn-purple-gradient"
              icon={<Download size={14} />}
              onClick={handleDownloadPdfStatement}
            >
              {t("btn_download_pdf")}
            </Button>
            {attendedLedgerShifts.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                icon={<FileText size={14} />}
                onClick={handleDownloadStatement}
              >
                {t("btn_download_csv")}
              </Button>
            )}
          </div>
        </div>

        <Card variant="default" className="ledger-table-card">
          {attendedLedgerShifts.length > 0 ? (
            <div className="ledger-table-wrapper">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>{t("col_event")}</th>
                    <th>{t("col_date")}</th>
                    <th>{t("col_duty")}</th>
                    <th>{t("col_hours")}</th>
                    <th>{t("col_payout")}</th>
                    <th>{t("col_status")}</th>
                  </tr>
                </thead>
                <tbody>
                  {attendedLedgerShifts.map((shift) => {
                    const hours = parseShiftHours(shift.reporting, shift.endTime || shift.end_time || "05:00 PM");
                    const rate = getDutyHourlyRate(shift.duty);
                    const payout = Math.round(hours * rate);
                    const isToday = shift.date === todayKey;
                    const isReporting = shift.status === "Reporting";

                    return (
                      <tr key={shift.id}>
                        <td>
                          <div className="ledger-event-cell">
                            <span className="ledger-event-name">{shift.title}</span>
                            <span className="ledger-event-venue">
                              <MapPin size={12} /> {shift.venue}
                            </span>
                          </div>
                        </td>
                        <td>
                          <span>{formatDate(shift.date)}</span>
                          {isToday && (
                            <span className="payout-status-chip" style={{ marginLeft: 6, fontSize: "0.68rem" }}>
                              Today
                            </span>
                          )}
                        </td>
                        <td>
                          <span className="shift-duty-pill">{shift.duty}</span>
                        </td>
                        <td>
                          <strong>{hours.toFixed(1)} hrs</strong>
                          <div style={{ fontSize: "0.74rem", color: "var(--ink-muted)" }}>
                            {shift.reporting} - {shift.endTime || shift.end_time || "05:00 PM"}
                          </div>
                        </td>
                        <td>
                          <span className="ledger-payout-cell">
                            ₹{payout.toLocaleString("en-IN")}
                          </span>
                        </td>
                        <td>
                          {isReporting ? (
                            <span className="payout-status-chip reporting">
                              <Clock size={12} /> {t("status_in_progress")}
                            </span>
                          ) : (
                            <span className="payout-status-chip">
                              <CheckCircle2 size={12} /> {t("status_credited")}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={{ padding: "36px 24px", textAlign: "center" }}>
              <FileText size={36} style={{ color: "var(--ink-muted)", margin: "0 auto 12px" }} />
              <h4>{t("ledger_empty_title")}</h4>
              <p className="muted-text" style={{ maxWidth: 440, margin: "0 auto" }}>
                {t("ledger_empty_sub")}
              </p>
            </div>
          )}
        </Card>
      </section>

      {/* 7-Day Availability Card */}
      <Card variant="elevated" className="availability-card" id="weekly-availability-roster">
        <div className="availability-header">
          <div>
            <h3 className="section-title-sm">{t("avail_title")}</h3>
            <p className="muted-text">{t("avail_subtitle")}</p>
          </div>
          <div className="availability-controls-row">
            {appData.available && (
              <button
                type="button"
                className={`all-dates-chip-btn ${allDatesSelected ? "active" : ""}`}
                onClick={handleToggleAllDates}
              >
                <CheckCircle2 size={15} />
                <span>
                  {allDatesSelected ? "All Dates Selected (7/7)" : "All Dates Available"}
                </span>
              </button>
            )}
            <label className="toggle-switch-wrapper">
              <input
                type="checkbox"
                checked={appData.available}
                onChange={(e) => handleAvailabilitySwitchChange(e.target.checked)}
              />
              <span className="toggle-switch-slider" />
              <span className="toggle-label-text">
                {appData.available ? t("avail_open") : t("avail_off")}
              </span>
            </label>
          </div>
        </div>

        <div className="date-chips-row">
          {Array.from({ length: 7 }, (_, i) => {
            const date = new Date(today);
            date.setDate(today.getDate() + i);
            const key = dateKey(date);
            const isSelected = appData.availableDates?.includes(key);

            return (
              <button
                key={key}
                type="button"
                className={`date-select-chip ${isSelected ? "selected" : ""}`}
                onClick={() => handleToggleDate(key)}
              >
                <span className="chip-day">
                  {new Intl.DateTimeFormat("en", { weekday: "short" }).format(date)}
                </span>
                <span className="chip-date">{date.getDate()}</span>
                <span className="chip-indicator" />
              </button>
            );
          })}
        </div>
      </Card>

      {/* Assigned Shifts Section */}
      <section className="shifts-section" style={{ marginTop: 36 }}>
        <div className="section-filter-bar">
          <div>
            <h2 className="section-title-md">{t("shifts_title")}</h2>
            <p className="muted-text">{t("shifts_subtitle")}</p>
          </div>

          <div className="filter-pill-group">
            <button
              type="button"
              className={`filter-pill ${filter === "all" ? "active" : ""}`}
              onClick={() => setFilter("all")}
            >
              {t("filter_all")} ({appData.shifts.length})
            </button>
            <button
              type="button"
              className={`filter-pill ${filter === "upcoming" ? "active" : ""}`}
              onClick={() => setFilter("upcoming")}
            >
              {t("filter_upcoming")} ({upcomingCount})
            </button>
            <button
              type="button"
              className={`filter-pill ${filter === "completed" ? "active" : ""}`}
              onClick={() => setFilter("completed")}
            >
              {t("filter_completed")} ({completedCount})
            </button>
          </div>
        </div>

        <div className="shifts-list-stack">
          {visibleShifts.map((shift) => {
            const autoProgress = getAutoShiftProgress(shift);
            const hours = parseShiftHours(shift.reporting, shift.endTime || shift.end_time || "05:00 PM");
            const rate = getDutyHourlyRate(shift.duty);
            const payout = Math.round(hours * rate);

            // Match place photos (1 or 2) & briefing from linked public event when opening modal
            const matchedEvent = publicEvents.find(
              (e) => e.id === shift.event_id || e.title === shift.title
            );
            const modalPayload = shiftToModalTarget(shift, {
              images: matchedEvent?.images,
              crew_briefing: matchedEvent?.crew_briefing,
            });

            return (
              <Card
                key={shift.id}
                variant="default"
                className="shift-item-card clickable-shift-card"
                role="button"
                tabIndex={0}
                onClick={() =>
                  setInspectTarget({
                    target: modalPayload,
                    tab: "details",
                  })
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setInspectTarget({
                      target: modalPayload,
                      tab: "details",
                    });
                  }
                }}
              >
                <div className="shift-card-top">
                  <div className="shift-main-info">
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 6 }}>
                      <span className="shift-duty-pill">{shift.duty}</span>
                      {autoProgress.isCompletedEvent ? (
                        <span className="shift-card-payout-badge">
                          <CheckCircle2 size={13} /> ₹{payout.toLocaleString("en-IN")} Credited
                        </span>
                      ) : autoProgress.isOngoingReporting ? (
                        <span className="shift-card-payout-badge in-progress">
                          <Clock size={13} /> ₹{payout.toLocaleString("en-IN")} In Progress
                        </span>
                      ) : autoProgress.isDidNotAttend ? (
                        <span className="shift-card-payout-badge penalty">
                          <AlertTriangle size={13} /> Payout Delayed
                        </span>
                      ) : autoProgress.isCancelled ? (
                        <span className="shift-card-payout-badge cancelled">
                          <XCircle size={13} /> Cancelled
                        </span>
                      ) : (
                        <span className="shift-card-payout-badge estimated">
                          <IndianRupee size={12} /> ₹{payout.toLocaleString("en-IN")} ({hours}h)
                        </span>
                      )}
                    </div>

                    <h3 className="shift-title">{shift.title}</h3>

                    <div className="shift-date-time-row">
                      <span>
                        <Calendar size={14} /> {formatDate(shift.date)}
                      </span>
                      <span>
                        <Clock size={14} /> {shift.reporting} – {shift.endTime || shift.end_time || "05:00 PM"}
                      </span>
                      <span>
                        <MapPin size={14} /> {shift.venue}
                      </span>
                    </div>
                  </div>
                  <Badge status={autoProgress.effectiveStatus} />
                </div>

                <div className="shift-compact-footer">
                  <span className="shift-tap-hint">
                    <span className="pulse-indicator-dot" />
                    {autoProgress.statusBadgeText} · Click card for briefing, check-in &amp; route
                  </span>

                  <div className="shift-compact-actions">
                    <Button
                      variant="outline"
                      size="sm"
                      icon={<Navigation size={14} />}
                      onClick={(e) => {
                        e.stopPropagation();
                        setInspectTarget({
                          target: modalPayload,
                          tab: "map",
                        });
                      }}
                    >
                      Map &amp; Route
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      icon={<ArrowRight size={14} />}
                      onClick={(e) => {
                        e.stopPropagation();
                        setInspectTarget({
                          target: modalPayload,
                          tab: "details",
                        });
                      }}
                    >
                      View Details
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}

          {visibleShifts.length === 0 && (
            <Card className="empty-shifts-card" style={{ textAlign: "center", padding: "36px 20px" }}>
              <CalendarCheck size={40} className="empty-shifts-icon" style={{ margin: "0 auto 12px", color: "var(--primary)" }} />
              <h3 style={{ fontSize: "1.15rem", fontWeight: 700, marginBottom: "6px" }}>
                {filter === "all" ? "No shifts booked yet" : `No ${filter} shifts`}
              </h3>
              <p style={{ maxWidth: 440, margin: "0 auto 16px", color: "var(--ink-muted)", fontSize: "0.9rem" }}>
                {filter === "all"
                  ? "You haven't booked any event shifts yet. Browse the open event opportunities below and apply to join the on-site crew!"
                  : `You currently have no ${filter} shifts logged.`}
              </p>
              <Button
                variant="primary"
                size="sm"
                icon={<ArrowRight size={14} />}
                onClick={() => {
                  document.getElementById("available-shifts-section")?.scrollIntoView({ behavior: "smooth" });
                }}
              >
                Browse Open Shifts Below
              </Button>
            </Card>
          )}
        </div>
      </section>

      {/* Available Shift Opportunities Section */}
      <section className="open-shifts-section" id="available-shifts-section" style={{ marginTop: 40 }}>
        <div className="section-filter-bar">
          <div>
            <h2 className="section-title-md">{t("opp_title")}</h2>
            <p className="muted-text">{t("opp_subtitle")}</p>
          </div>
          <div className="opp-search-filter-group">
            <Input
              placeholder="Search venue, event..."
              icon={<Search size={14} />}
              value={oppSearch}
              onChange={(e) => setOppSearch(e.target.value)}
            />
            <Select
              value={oppDuty}
              onChange={(e) => setOppDuty(e.target.value)}
              options={[
                { value: "all", label: "All Duties" },
                ...DUTIES.map((d) => ({ value: d, label: d })),
              ]}
            />
          </div>
        </div>

        {openEvents.length === 0 ? (
          <Card variant="default" className="empty-state-card" style={{ padding: "36px 24px", textAlign: "center" }}>
            <Calendar size={32} style={{ color: "var(--royal-lavender)", margin: "0 auto 10px" }} />
            <h3 style={{ margin: "0 0 6px", fontSize: "1.08rem", fontWeight: 700 }}>
              No Live Events Posted Yet
            </h3>
            <p className="muted-text" style={{ maxWidth: 440, margin: "0 auto 14px" }}>
              {oppSearch || oppDuty !== "all"
                ? "No published events match your current search or duty filter."
                : "Upcoming events created and approved by Bengaluru organizers will appear here in real time."}
            </p>
            {(oppSearch || oppDuty !== "all") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setOppSearch("");
                  setOppDuty("all");
                }}
              >
                Clear Filters
              </Button>
            )}
          </Card>
        ) : (
          <div className="events-cards-grid">
            {openEvents.map((evt) => {
              const isApp = applyingEventId === evt.id;
              const rate = getDutyHourlyRate(evt.duty);
              const hours = parseShiftHours(evt.time || "09:00 AM", evt.end_time || "05:00 PM");
              const estPayout = Math.round(rate * hours);
              const images = Array.isArray(evt.images) ? evt.images.filter(Boolean) : [];
              const required = evt.required || 1;
              const assigned = evt.assigned || 0;
              const remaining = Math.max(0, required - assigned);
              const isFull = assigned >= required;
              const fillPct = Math.min(100, Math.round((assigned / required) * 100));

              return (
                <div
                  key={evt.id}
                  className="event-opportunity-card clickable-event-card"
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    setInspectTarget({
                      target: eventToModalTarget(evt),
                      tab: "details",
                    })
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setInspectTarget({
                        target: eventToModalTarget(evt),
                        tab: "details",
                      });
                    }
                  }}
                >
                  <div className="event-card-media">
                    {images[0] ? (
                      <img
                        src={images[0]}
                        alt={evt.venue}
                        className="event-card-img"
                        loading="lazy"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = "none";
                        }}
                      />
                    ) : (
                      <div className="event-card-media-placeholder">
                        <MapPin size={22} />
                        <span>{evt.venue}</span>
                      </div>
                    )}
                    {images.length > 1 && (
                      <span className="photo-counter-tag">
                        <Camera size={11} style={{ marginRight: 3, verticalAlign: "middle" }} /> {images.length} Photos
                      </span>
                    )}
                    {isFull && (
                      <span className="event-full-media-badge">
                        FULL · {assigned}/{required} Taken
                      </span>
                    )}
                  </div>

                  <div className="event-card-body">
                    <div className="event-card-badges-row">
                      <span className="event-duty-tag">{evt.duty}</span>
                      <span className="event-payout-rate-badge">
                        ~₹{estPayout.toLocaleString("en-IN")} payout
                      </span>
                    </div>

                    <h3 className="event-card-title">{evt.title}</h3>

                    <div className="event-card-meta-list">
                      <span>
                        <Calendar size={13} /> {formatDate(evt.date)}
                      </span>
                      <span>
                        <Clock size={13} /> Reporting: {formatTime(evt.time)}
                      </span>
                      <span>
                        <MapPin size={13} /> {evt.venue}, Bengaluru
                      </span>
                    </div>

                    {/* Real-time Staffing Numbers & Fill Meter */}
                    <div className="event-staffing-meter-box">
                      <div className="staffing-meter-header">
                        <span className="staffing-count-label">
                          <Users size={13} />
                          {isFull ? (
                            <strong className="text-danger">FULL: {assigned} / {required} Members Taken</strong>
                          ) : (
                            <span><strong>Needs {remaining} Members</strong> ({assigned} / {required} Taken)</span>
                          )}
                        </span>
                        <span className="staffing-percentage">{fillPct}%</span>
                      </div>
                      <div className="staffing-meter-bar">
                        <div
                          className={`staffing-fill-progress ${isFull ? "full" : ""}`}
                          style={{ width: `${fillPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="event-card-footer-btns">
                      <div className="event-card-secondary-btns">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            setInspectTarget({
                              target: eventToModalTarget(evt),
                              tab: "details",
                            });
                          }}
                        >
                          View Details
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          icon={<Navigation size={14} />}
                          onClick={(e) => {
                            e.stopPropagation();
                            setInspectTarget({
                              target: eventToModalTarget(evt),
                              tab: "map",
                            });
                          }}
                        >
                          Map &amp; Route
                        </Button>
                      </div>
                      <Button
                        variant={isFull ? "outline" : "primary"}
                        size="sm"
                        className="w-full"
                        disabled={isFull || isSuspended}
                        loading={isApp}
                        icon={<ArrowRight size={14} />}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleApply(evt.id, evt.duty);
                        }}
                      >
                        {isSuspended
                          ? "Account Suspended"
                          : isFull
                            ? `Members Full (${assigned}/${required} Taken)`
                            : t("btn_apply")}
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Confirmation Modal for Shift Cancellation */}
      <Modal
        isOpen={Boolean(cancellingShift)}
        onClose={() => setCancellingShift(null)}
        title="Confirm Shift Cancellation"
      >
        {cancellingShift && (
          <div className="cancellation-modal-content">
            <div className="cancellation-warning-callout">
              <AlertTriangle size={24} className="warning-callout-icon" />
              <div>
                <h4 style={{ margin: "0 0 6px 0", fontSize: "0.98rem", fontWeight: 700 }}>
                  Release shift for {cancellingShift.title}?
                </h4>
                <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--ink-secondary)" }}>
                  Date: <strong>{formatDate(cancellingShift.date)}</strong> · Reporting: <strong>{cancellingShift.reporting}</strong>
                </p>
              </div>
            </div>

            <p style={{ fontSize: "0.86rem", color: "var(--ink-secondary)", lineHeight: 1.5, margin: "14px 0" }}>
              ✓ You are cancelling more than 4 hours before reporting time. Your booking will be cancelled with no disciplinary strikes, and your position will be immediately made available to other crew members in real-time.
            </p>

            <div className="button-row justify-end" style={{ gap: 10, marginTop: 18 }}>
              <Button
                variant="outline"
                disabled={isCancelling}
                onClick={() => setCancellingShift(null)}
              >
                Keep My Shift
              </Button>
              <Button
                variant="danger"
                loading={isCancelling}
                icon={<XCircle size={15} />}
                onClick={handleConfirmCancelShift}
              >
                Confirm Cancellation
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: On-Site QR / Event Code Check-In */}
      <Modal
        isOpen={Boolean(checkinShift)}
        onClose={() => setCheckinShift(null)}
        title="On-Site Shift Check-In"
        description={checkinShift ? `${checkinShift.title} · ${checkinShift.venue}` : undefined}
      >
        {checkinShift && (
          <form onSubmit={handleConfirmCheckIn} className="form-stack">
            <Input
              label="Organizer Check-In Code (Optional if Supervisor Signed)"
              placeholder="e.g. EE-A1B2C3"
              icon={<QrCode size={15} />}
              value={checkinCodeInput}
              onChange={(e) => setCheckinCodeInput(e.target.value.toUpperCase())}
            />
            <div className="modal-actions-row">
              <Button variant="outline" type="button" onClick={() => setCheckinShift(null)}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" loading={isCheckingInOut}>
                Confirm On-Site Arrival
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: Crew Profile Settings */}
      <Modal
        isOpen={isProfileModalOpen}
        onClose={() => setIsProfileModalOpen(false)}
        title="Crew Profile Settings"
        description="Update your display name, email ID, or profile photo. Your UPI-linked mobile number is locked for payout security."
      >
        <form onSubmit={handleSaveProfile} className="form-stack">
          <div className="profile-avatar-upload-box">
            <div className="profile-avatar-preview">
              {profileAvatarUrl ? (
                <img src={profileAvatarUrl} alt="Profile preview" />
              ) : (
                <User size={28} />
              )}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1, minWidth: 180 }}>
              <span className="form-label">Profile Picture</span>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <label className="btn btn-outline btn-sm" style={{ cursor: "pointer" }}>
                  <Upload size={14} />
                  <span>{uploadingAvatar ? "Uploading..." : profileAvatarUrl ? "Change Photo" : "Add Profile Photo"}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleProfilePhotoChange}
                    disabled={uploadingAvatar}
                    style={{ display: "none" }}
                  />
                </label>
                {profileAvatarUrl && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    icon={<Trash2 size={14} />}
                    onClick={() => setProfileAvatarUrl("")}
                  >
                    Remove
                  </Button>
                )}
              </div>
            </div>
          </div>

          <Input
            label="Full Name *"
            value={profileName}
            onChange={(e) => setProfileName(e.target.value)}
            required
          />
          <Input
            label="Email Address *"
            type="email"
            value={profileEmail}
            onChange={(e) => setProfileEmail(e.target.value)}
            required
          />
          <Input
            label="UPI-Linked 10-Digit Mobile *"
            type="tel"
            value={profilePhone}
            onChange={(e) => {
              if (!currentUser?.phone) {
                setProfilePhone(e.target.value.replace(/\D/g, "").slice(0, 10));
              }
            }}
            disabled={Boolean(currentUser?.phone)}
            readOnly={Boolean(currentUser?.phone)}
            required
          />
          {currentUser?.phone ? (
            <div className="input-locked-note">
              <Lock size={14} />
              <span>Locked after registration so payouts remain verified. You cannot edit this number.</span>
            </div>
          ) : (
            <div className="upi-notice-alert-bar">
              <AlertCircle size={15} className="upi-alert-icon" />
              <span>Use that Number which is Connected to your UPI id only</span>
            </div>
          )}
          <div className="modal-actions-row">
            <Button variant="outline" type="button" onClick={() => setIsProfileModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" loading={savingProfile} disabled={uploadingAvatar}>
              Save Profile
            </Button>
          </div>
        </form>
      </Modal>

      {/* Interactive Event Details + Live Location / Manual Route Map + Start Navigation Popup */}
      {/* Weekly Availability Entry Popup Notification Modal */}
      <Modal
        isOpen={isAvailabilityModalOpen}
        onClose={() => setIsAvailabilityModalOpen(false)}
        title={t("avail_title")}
        description={
          !appData.available
            ? "You are currently marked Temporarily Unavailable. Enable availability or tap your open days below to receive Bengaluru event shifts."
            : "No upcoming days are selected in your 7-day roster yet. Select the days when you are ready for event duties."
        }
        maxWidth="md"
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
              padding: "12px 14px",
              borderRadius: "var(--radius-md)",
              background: appData.available ? "#ecfdf5" : "#fff4ec",
              border: `1.5px solid ${appData.available ? "#6ee7b7" : "#f2af88"}`,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Calendar size={18} />
              <strong style={{ color: appData.available ? "#064e3b" : "#9a3412" }}>
                {appData.available ? t("avail_open") : t("avail_off")}
              </strong>
            </div>

            <label className="toggle-switch-wrapper">
              <input
                type="checkbox"
                checked={appData.available}
                onChange={(e) => handleAvailabilitySwitchChange(e.target.checked)}
              />
              <span className="toggle-switch-slider" />
              <span className="toggle-label-text">
                {appData.available ? "On" : "Off"}
              </span>
            </label>
          </div>

          {appData.available && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <span className="muted-text">Quick action: select every upcoming day at once</span>
              <button
                type="button"
                className={`all-dates-chip-btn ${allDatesSelected ? "active" : ""}`}
                onClick={handleToggleAllDates}
              >
                <CheckCircle2 size={15} />
                <span>
                  {allDatesSelected ? "All Dates Selected (7/7)" : "All Dates Available"}
                </span>
              </button>
            </div>
          )}

          <div>
            <p className="muted-text" style={{ marginBottom: 10 }}>
              {t("avail_subtitle")}
            </p>
            <div className="date-chips-row">
              {Array.from({ length: 7 }, (_, i) => {
                const date = new Date(today);
                date.setDate(today.getDate() + i);
                const key = dateKey(date);
                const isSelected = appData.availableDates?.includes(key);

                return (
                  <button
                    key={key}
                    type="button"
                    className={`date-select-chip ${isSelected ? "selected" : ""}`}
                    onClick={() => handleToggleDate(key)}
                  >
                    <span className="chip-day">
                      {new Intl.DateTimeFormat("en", { weekday: "short" }).format(date)}
                    </span>
                    <span className="chip-date">{date.getDate()}</span>
                    <span className="chip-indicator" />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="button-row" style={{ justifyContent: "flex-end" }}>
            {!appData.available && (
              <Button
                variant="primary"
                className="btn-purple-gradient"
                onClick={() => {
                  void updateAvailability({ available: true });
                  showToast(
                    "Marked Available for Bengaluru shifts! Tap any days you're free.",
                    "success"
                  );
                }}
              >
                Mark Me Available
              </Button>
            )}
            <Button
              variant={appData.available ? "primary" : "outline"}
              className={appData.available ? "btn-purple-gradient" : ""}
              onClick={() => setIsAvailabilityModalOpen(false)}
            >
              {appData.available ? "Save & Continue" : "Remind Me Later"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Confirm Turn Off Availability & Auto-Remove Selected Dates Modal */}
      <Modal
        isOpen={isConfirmTurnOffModalOpen}
        onClose={() => setIsConfirmTurnOffModalOpen(false)}
        title="Turn Off Availability?"
        description="Please confirm before switching to Temporarily Unavailable."
        maxWidth="sm"
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="upi-notice-alert-bar" style={{ background: "#fff1f2", borderColor: "#fda4af", color: "#881337" }}>
            <AlertTriangle size={17} style={{ flexShrink: 0 }} />
            <span>
              {selectedUpcomingCount > 0
                ? `Are you sure you want to turn off availability? All ${selectedUpcomingCount} selected date(s) in your roster will be automatically removed.`
                : "Are you sure you want to turn off availability and mark yourself as Temporarily Unavailable?"}
            </span>
          </div>
          <div className="modal-actions-row">
            <Button
              variant="outline"
              type="button"
              onClick={() => setIsConfirmTurnOffModalOpen(false)}
              disabled={turningOffAvailability}
            >
              Keep Available
            </Button>
            <Button
              variant="danger"
              type="button"
              loading={turningOffAvailability}
              onClick={handleConfirmTurnOffAvailability}
            >
              Yes, Turn Off &amp; Remove Dates
            </Button>
          </div>
        </div>
      </Modal>

      <EventDetailsAndMapModal
        target={(() => {
          if (!inspectTarget) return null;
          if (inspectTarget.target.type === "shift") {
            const latestShift = appData.shifts.find((s) => s.id === inspectTarget.target.id);
            if (!latestShift) return null;
            const matchedEvent = publicEvents.find(
              (e) => e.id === latestShift.event_id || e.title === latestShift.title
            );
            return shiftToModalTarget(latestShift, {
              images: matchedEvent?.images,
              crew_briefing: matchedEvent?.crew_briefing,
            });
          }
          return inspectTarget.target;
        })()}
        initialTab={inspectTarget?.tab || "details"}
        isSuspended={isSuspended}
        applying={Boolean(inspectTarget && applyingEventId === inspectTarget.target.id)}
        isCheckingInOut={isCheckingInOut}
        onClose={() => setInspectTarget(null)}
        onApply={async (eventId, duty) => {
          await handleApply(eventId, duty);
          setInspectTarget(null);
        }}
        onCheckInShift={(shift) => {
          setInspectTarget(null);
          setCheckinShift(shift);
          setCheckinCodeInput("");
        }}
        onCheckOutShift={(shift) => {
          void handleCheckOut(shift);
        }}
        onCancelShift={(shift) => {
          setInspectTarget(null);
          setCancellingShift(shift);
        }}
      />
    </div>
  );
}
