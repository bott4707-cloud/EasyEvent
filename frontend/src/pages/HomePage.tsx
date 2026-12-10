import { useState, useEffect, type FormEvent } from "react";
import {
  ArrowRight,
  Sparkles,
  Briefcase,
  ShieldCheck,
  Building2,
  Lock,
  IndianRupee,
  CalendarCheck,
  Zap,
  Clock,
  Shield,
  Check,
  Users,
  Mail,
  Eye,
  EyeOff,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import { useToast } from "../context/ToastContext";
import { api } from "../api/client";
import { Button } from "../components/common/Button";
import { getDutyHourlyRate, parseShiftHours } from "../data/mockData";

interface HomePageProps {
  navigate: (route: string) => void;
  openRoleModal?: (mode?: "signin" | "signup") => void;
}

export function HomePage({ navigate, openRoleModal }: HomePageProps) {
  const { currentUser, publicEvents, login } = useAuth();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const [featuredIdx, setFeaturedIdx] = useState(0);

  // Inline hero Sign-In card state (for unauthenticated visitors)
  const [heroEmail, setHeroEmail] = useState("");
  const [heroPassword, setHeroPassword] = useState("");
  const [heroShowPw, setHeroShowPw] = useState(false);
  const [heroRemember, setHeroRemember] = useState(true);
  const [heroSubmitting, setHeroSubmitting] = useState(false);
  const [heroError, setHeroError] = useState("");
  const [oauthProviders, setOauthProviders] = useState({
    googleEnabled: false,
    facebookEnabled: false,
  });

  useEffect(() => {
    api
      .getOAuthProviders()
      .then((res) => setOauthProviders(res))
      .catch(() => {});
  }, []);

  const handleHeroSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setHeroError("");
    if (!heroEmail.trim() || !heroPassword) {
      setHeroError("Enter your email address and password.");
      return;
    }
    setHeroSubmitting(true);
    try {
      const user = await login(heroEmail.trim(), heroPassword);
      showToast(`Welcome back, ${user.name}!`, "success");
      navigate(`/${user.role}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Sign in failed.";
      setHeroError(msg);
      showToast(msg, "error");
    } finally {
      setHeroSubmitting(false);
    }
  };

  const handleHeroSocial = (provider: "google" | "facebook") => {
    const enabled =
      provider === "google" ? oauthProviders.googleEnabled : oauthProviders.facebookEnabled;
    if (!enabled) {
      const msg = `${provider === "google" ? "Google" : "Facebook"} OAuth is not configured on the backend yet.`;
      setHeroError(msg);
      showToast(msg, "info");
      return;
    }
    window.location.href = api.getOAuthStartUrl(provider, { mode: "login", role: "worker" });
  };

  useEffect(() => {
    if (publicEvents.length <= 1) return;
    const timer = window.setInterval(() => {
      setFeaturedIdx((prev) => (prev + 1) % publicEvents.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [publicEvents.length]);

  const featuredEvent =
    publicEvents.length > 0 ? publicEvents[featuredIdx % publicEvents.length] : null;
  const featuredPayout = featuredEvent
    ? Math.round(
      getDutyHourlyRate(featuredEvent.duty) *
      parseShiftHours(featuredEvent.time || "09:00", featuredEvent.end_time || "17:00")
    )
    : 0;
  const featuredRemaining = featuredEvent
    ? Math.max(0, (featuredEvent.required || 0) - (featuredEvent.assigned || 0))
    : 0;
  const featuredFillPct = featuredEvent
    ? Math.min(100, Math.round(((featuredEvent.assigned || 0) / (featuredEvent.required || 1)) * 100))
    : 0;
  const totalOpenSlots = publicEvents.reduce(
    (sum, e) => sum + Math.max(0, (e.required || 0) - (e.assigned || 0)),
    0
  );

  return (
    <div className="homepage-wrapper">
      {/* ======================================================== */}
      {/* 1. HERO SECTION (Replicated Dark Concert SaaS Hero UI)   */}
      {/* ======================================================== */}
      <section className="hero-section hero-concert-dark" id="hero">
        <div className="hero-concert-overlay" aria-hidden="true" />
        <div className="hero-grid-container hero-grid-2col" style={{ position: "relative", zIndex: 2 }}>
          {/* Left Column */}
          <div className="hero-content-col">
            <div className="hero-pill-badge hero-pill-dark">
              <Zap size={13} className="hero-pill-icon" />
              <span>India&apos;s Smart Event Staffing Platform</span>
            </div>

            <h1 className="hero-heading hero-heading-light">
              Plan. Hire. Manage.{" "}
              <span className="hero-heading-violet">All in One Place.</span>
            </h1>

            <p className="hero-subheading hero-subheading-light">
              Connect with verified event crew, manage your events seamlessly, and get the right
              people for every occasion.
            </p>

            {/* Three Purple Circle-Icon Feature Badges */}
            <div className="hero-dark-features-row">
              <div className="hero-dark-feature-item">
                <div className="hero-dark-circle-icon">
                  <Users size={18} />
                </div>
                <span className="hero-dark-feature-label">
                  Verified<br />Crew
                </span>
              </div>

              <div className="hero-dark-feature-item">
                <div className="hero-dark-circle-icon">
                  <CalendarCheck size={18} />
                </div>
                <span className="hero-dark-feature-label">
                  Easy Event<br />Management
                </span>
              </div>

              <div className="hero-dark-feature-item">
                <div className="hero-dark-circle-icon">
                  <ShieldCheck size={18} />
                </div>
                <span className="hero-dark-feature-label">
                  Secure<br />Payments
                </span>
              </div>
            </div>

            {/* Primary CTA Button */}
            <div className="hero-cta-group">
              <Button
                variant="primary"
                size="lg"
                className="btn-purple-gradient hero-primary-btn hero-pill-cta"
                icon={<ArrowRight size={18} />}
                onClick={() => {
                  if (currentUser) {
                    navigate(`/${currentUser.role}`);
                  } else {
                    document.getElementById("dashboard-previews")?.scrollIntoView({ behavior: "smooth" });
                  }
                }}
              >
                {currentUser ? "Open Dashboard" : "Explore Events"}
              </Button>
            </div>

            {/* Glassmorphic Bottom Stats Bar (100% dynamic counts) */}
            <div className="hero-glass-stats-bar">
              <div className="hero-glass-stat-item">
                <Users size={20} className="hero-glass-stat-icon" />
                <div>
                  <strong>{totalOpenSlots}</strong>
                  <span>Open Crew Slots</span>
                </div>
              </div>
              <div className="hero-glass-stat-divider" />
              <div className="hero-glass-stat-item">
                <CalendarCheck size={20} className="hero-glass-stat-icon" />
                <div>
                  <strong>{publicEvents.length}</strong>
                  <span>Live Events</span>
                </div>
              </div>
              <div className="hero-glass-stat-divider" />
              <div className="hero-glass-stat-item">
                <ShieldCheck size={20} className="hero-glass-stat-icon" />
                <div>
                  <strong>5% Fee</strong>
                  <span>Confirmed Only</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Welcome to EasyEvent Card (or Live Spotlight if signed in) */}
          <div className="hero-spotlight-col">
            {!currentUser ? (
              <div className="hero-auth-card">
                <div className="hero-auth-card-head">
                  <div className="hero-auth-logo-badge" aria-hidden="true">
                    <CalendarCheck size={24} />
                  </div>
                  <h2 className="hero-auth-title">Welcome to EasyEvent</h2>
                  <p className="hero-auth-subtitle">Your event crew journey starts here.</p>
                </div>

                {heroError && (
                  <div className="hero-auth-error" role="alert">
                    {heroError}
                  </div>
                )}

                <div className="auth-social-buttons auth-social-icons-row">
                  <button
                    type="button"
                    className="auth-social-icon-btn"
                    title="Continue with Google"
                    aria-label="Continue with Google"
                    onClick={() => handleHeroSocial("google")}
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                      <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                    </svg>
                  </button>

                  <button
                    type="button"
                    className="auth-social-icon-btn"
                    title="Continue with Facebook"
                    aria-label="Continue with Facebook"
                    onClick={() => handleHeroSocial("facebook")}
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="#1877F2" d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.41c0-3.025 1.792-4.697 4.533-4.697 1.312 0 2.686.235 2.686.235v2.97h-1.513c-1.491 0-1.956.93-1.956 1.886v2.269h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073Z" />
                    </svg>
                  </button>
                </div>

                <div className="auth-divider-row">
                  <span>OR CONTINUE WITH EMAIL</span>
                </div>

                <form onSubmit={handleHeroSignIn} className="hero-auth-form">
                  <div className="hero-auth-input-wrap">
                    <Mail size={16} className="hero-auth-input-icon" />
                    <input
                      type="email"
                      placeholder="Enter your email address"
                      value={heroEmail}
                      onChange={(e) => setHeroEmail(e.target.value)}
                      required
                    />
                  </div>

                  <div className="hero-auth-input-wrap">
                    <Lock size={16} className="hero-auth-input-icon" />
                    <input
                      type={heroShowPw ? "text" : "password"}
                      placeholder="Enter your password"
                      value={heroPassword}
                      onChange={(e) => setHeroPassword(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      className="hero-auth-eye-btn"
                      onClick={() => setHeroShowPw(!heroShowPw)}
                      aria-label="Toggle password visibility"
                    >
                      {heroShowPw ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>

                  <div className="hero-auth-meta-row">
                    <label className="hero-auth-remember">
                      <input
                        type="checkbox"
                        checked={heroRemember}
                        onChange={(e) => setHeroRemember(e.target.checked)}
                      />
                      <span>Remember me</span>
                    </label>
                    <button
                      type="button"
                      className="hero-auth-link-btn"
                      onClick={() => navigate("/auth/login")}
                    >
                      Forgot Password?
                    </button>
                  </div>

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    loading={heroSubmitting}
                    className="w-full btn-purple-gradient"
                    icon={<ArrowRight size={17} />}
                  >
                    Sign In
                  </Button>
                </form>

                <p className="hero-auth-footer-note">
                  Don&apos;t have an account?{" "}
                  <button
                    type="button"
                    className="hero-auth-link-btn"
                    onClick={() => (openRoleModal ? openRoleModal("signup") : navigate("/auth/signup"))}
                  >
                    Create Account
                  </button>
                </p>
              </div>
            ) : (
              <div className="hero-spotlight-card">
                <div className="hero-spotlight-header">
                  <span className="hero-spotlight-badge">
                    <span className="hero-pill-dot" />
                    {featuredEvent ? "LIVE EVENT SPOTLIGHT" : "REAL-TIME STAFFING HUB"}
                  </span>
                  <span className="hero-spotlight-meta">
                    {publicEvents.length > 0
                      ? `${(featuredIdx % publicEvents.length) + 1} / ${publicEvents.length}`
                      : "Synced"}
                  </span>
                </div>

                {featuredEvent ? (
                  <div className="hero-spotlight-body">
                    <h3 className="hero-spotlight-title">{featuredEvent.title}</h3>
                    <p className="hero-spotlight-venue">
                      {featuredEvent.venue} · {featuredEvent.date}
                    </p>
                    <div className="hero-spotlight-metrics">
                      <div className="hero-spotlight-metric">
                        <span>Duty Role</span>
                        <strong>{featuredEvent.duty}</strong>
                      </div>
                      <div className="hero-spotlight-metric">
                        <span>Shift Pay</span>
                        <strong className="text-emerald">
                          ₹{(featuredEvent.default_crew_rate_paise
                            ? Math.round(featuredEvent.default_crew_rate_paise / 100)
                            : featuredPayout
                          ).toLocaleString("en-IN")}
                        </strong>
                      </div>
                      <div className="hero-spotlight-metric">
                        <span>Open Slots</span>
                        <strong>{featuredRemaining} / {featuredEvent.required}</strong>
                      </div>
                      <div className="hero-spotlight-metric">
                        <span>Progress</span>
                        <strong>{featuredFillPct}% filled</strong>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="hero-spotlight-body">
                    <h3 className="hero-spotlight-title">Welcome back, {currentUser.name}</h3>
                    <p className="hero-spotlight-venue">
                      Your {currentUser.role} console is synced and ready.
                    </p>
                  </div>
                )}

                <Button
                  variant="primary"
                  className="w-full btn-purple-gradient"
                  icon={<ArrowRight size={16} />}
                  onClick={() => navigate(`/${currentUser.role}`)}
                >
                  Open {currentUser.role.toUpperCase()} Dashboard
                </Button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ======================================================== */}
      {/* 2. RESPONSIVE DASHBOARD PREVIEWS                         */}
      {/* ======================================================== */}
      <section className="dashboard-previews-section" id="dashboard-previews">
        <div className="section-heading-center">
          <span className="dashboard-eyebrow">{t("home_previews_eyebrow")}</span>
          <h2 className="section-title-lg">{t("home_previews_title")}</h2>
          <p className="section-subtitle-md">
            {t("home_previews_sub")}
          </p>
        </div>

        <div className="dashboard-preview-cards-grid">
          {/* Preview 1: Worker Dashboard */}
          <div className="preview-card worker-preview">
            <div className="preview-card-header">
              <div className="preview-icon-bubble worker">
                <Briefcase size={22} />
              </div>
              <div className="preview-header-meta">
                <span className="preview-badge worker">{t("pillar_crew_tag")}</span>
                <h3 className="preview-title">{t("nav_crews_dash")}</h3>
              </div>
            </div>

            <p className="preview-desc">
              {t("pillar_crew_desc")}
            </p>

            <div className="preview-mock-window">
              <div className="mock-window-titlebar">
                <span className="mock-dot red" />
                <span className="mock-dot yellow" />
                <span className="mock-dot green" />
                <span className="mock-title">
                  {featuredEvent
                    ? `${featuredEvent.venue} · ${featuredEvent.duty}`
                    : "Connecting live schedule..."}
                </span>
              </div>
              <div className="mock-window-body">
                <div className="mock-progression-bar">
                  <div className="mock-step done">
                    <span className="mock-step-dot">&#10003;</span>
                    <span>Assigned</span>
                  </div>
                  <div className="mock-step-line done" />
                  <div className="mock-step done">
                    <span className="mock-step-dot">&#10003;</span>
                    <span>Accepted</span>
                  </div>
                  <div className="mock-step-line done" />
                  <div className="mock-step active">
                    <span className="mock-step-dot">3</span>
                    <span>Reporting</span>
                  </div>
                  <div className="mock-step-line" />
                  <div className="mock-step pending">
                    <span className="mock-step-dot">4</span>
                    <span>Completed</span>
                  </div>
                </div>

                <div className="mock-stat-mini-row">
                  <div className="mock-stat-mini-card">
                    <span className="mini-label">Shift Earnings</span>
                    <span className="mini-val">
                      {featuredEvent ? `₹${featuredPayout.toLocaleString("en-IN")}` : "Live Sync"}
                    </span>
                  </div>
                  <div className="mock-stat-mini-card">
                    <span className="mini-label">Direct Payout</span>
                    <span className="mini-val text-emerald">Verified UPI</span>
                  </div>
                </div>
              </div>
            </div>

            <ul className="preview-features-list">
              <li><Check size={14} className="text-emerald" /> QR on-site check-in &amp; live shift timeline</li>
              <li><Check size={14} className="text-emerald" /> 4-Hour cancellation grace window</li>
              <li><Check size={14} className="text-emerald" /> Downloadable earnings statement &amp; Maps GPS</li>
            </ul>

            <Button
              variant="primary"
              className="w-full preview-cta-btn"
              icon={<ArrowRight size={15} />}
              onClick={() => navigate(currentUser?.role === "worker" ? "/worker" : "/auth/worker")}
            >
              {t("btn_open_crew_portal")}
            </Button>
          </div>

          {/* Preview 2: Organizer Studio */}
          <div className="preview-card organizer-preview">
            <div className="preview-card-header">
              <div className="preview-icon-bubble organizer">
                <Sparkles size={22} />
              </div>
              <div className="preview-header-meta">
                <span className="preview-badge organizer">{t("pillar_org_tag")}</span>
                <h3 className="preview-title">{t("nav_organizer_studio")}</h3>
              </div>
            </div>

            <p className="preview-desc">
              {t("pillar_org_desc")}
            </p>

            <div className="mock-window-body" style={{ background: "var(--lavender-white)", borderRadius: 10, padding: 14 }}>
              <div className="mock-window-titlebar" style={{ padding: "0 0 10px", borderBottom: "1px solid var(--border-soft)" }}>
                <span className="mock-title font-semibold">
                  {featuredEvent ? featuredEvent.title : "Live Organizer Dispatch"}
                </span>
                <span className="badge badge-published" style={{ fontSize: "0.7rem", padding: "2px 8px" }}>
                  {featuredEvent ? featuredEvent.status : "Live"}
                </span>
              </div>

              <div className="mock-organizer-row" style={{ marginTop: 10 }}>
                <div className="mock-vacancy-bar">
                  <div className="vacancy-text-row">
                    <span>Crew Shortage Tracker:</span>
                    <strong className="text-purple">
                      {featuredEvent
                        ? `${featuredEvent.assigned} / ${featuredEvent.required} Assigned (${featuredRemaining} Needed)`
                        : "Real-Time Sync"}
                    </strong>
                  </div>
                  <div className="vacancy-progress-track">
                    <div className="vacancy-progress-fill" style={{ width: `${featuredFillPct}%` }} />
                  </div>
                </div>

                <div className="mock-confidential-briefing-pill">
                  <Lock size={12} className="text-amber" />
                  <span>Confidential Briefing Protected (Assigned Crew Only)</span>
                </div>
              </div>
            </div>

            <ul className="preview-features-list">
              <li><Check size={14} className="text-purple" /> WebP venue entrance photo uploads &amp; check-in codes</li>
              <li><Check size={14} className="text-purple" /> 1-Click attendance verification &amp; crew ratings</li>
              <li><Check size={14} className="text-purple" /> Event UPI QR fee payment integration</li>
            </ul>

            <Button
              variant="primary"
              className="w-full preview-cta-btn btn-purple-gradient"
              icon={<ArrowRight size={15} />}
              onClick={() => navigate(currentUser?.role === "organizer" ? "/organizer" : "/auth/organizer")}
            >
              {t("btn_open_org_studio")}
            </Button>
          </div>

          {/* Preview 3: Admin Console */}
          <div className="preview-card admin-preview">
            <div className="preview-card-header">
              <div className="preview-icon-bubble admin">
                <Shield size={22} />
              </div>
              <div className="preview-header-meta">
                <span className="preview-badge admin">{t("admin_eyebrow")}</span>
                <h3 className="preview-title">{t("nav_admin")}</h3>
              </div>
            </div>

            <p className="preview-desc">
              {t("admin_subtitle")}
            </p>

            <div className="mock-window-body" style={{ background: "var(--lavender-white)", borderRadius: 10, padding: 14 }}>
              <div className="mock-window-titlebar" style={{ padding: "0 0 10px", borderBottom: "1px solid var(--border-soft)" }}>
                <span className="mock-title font-semibold">Bengaluru Platform Oversight</span>
                <span className="badge badge-verified" style={{ fontSize: "0.7rem", padding: "2px 8px" }}>Live Audit</span>
              </div>

              <div className="mock-admin-kpi-grid">
                <div className="admin-kpi-mini">
                  <span className="admin-kpi-val text-purple">100%</span>
                  <span className="admin-kpi-lbl">Strict Role Isolation</span>
                </div>
                <div className="admin-kpi-mini">
                  <span className="admin-kpi-val text-emerald">UTR Audited</span>
                  <span className="admin-kpi-lbl">Crew Payouts Ledger</span>
                </div>
              </div>

              <div className="admin-n8n-tag">
                <Zap size={11} className="text-amber" />
                <span>n8n Automation &amp; Webhook Reconciliation Active</span>
              </div>
            </div>

            <ul className="preview-features-list">
              <li><Check size={14} className="text-blue" /> Strict server-side RBAC &amp; Zod request validation</li>
              <li><Check size={14} className="text-blue" /> Event-wise collections &amp; crew payout settlements</li>
              <li><Check size={14} className="text-blue" /> Immutable payment audit logs &amp; strike tracking</li>
            </ul>
          </div>
        </div>
      </section>

      {/* ======================================================== */}
      {/* 4. FEATURES & WORKFLOW SECTION                           */}
      {/* ======================================================== */}
      <section className="features-deepdive-section" id="features">
        <div className="section-heading-center">
          <span className="dashboard-eyebrow">{t("home_features_eyebrow")}</span>
          <h2 className="section-title-lg">{t("home_features_title")}</h2>
          <p className="section-subtitle-md">
            {t("home_features_sub")}
          </p>
        </div>

        <div className="features-grid-four">
          <div className="feature-block-card">
            <div className="feature-icon-wrapper bg-lavender">
              <Clock size={24} className="text-purple" />
            </div>
            <h3 className="feature-card-title">{t("home_f1_title")}</h3>
            <p className="feature-card-desc">
              {t("home_f1_desc")}
            </p>
          </div>

          <div className="feature-block-card">
            <div className="feature-icon-wrapper bg-emerald">
              <IndianRupee size={24} className="text-emerald" />
            </div>
            <h3 className="feature-card-title">{t("home_f2_title")}</h3>
            <p className="feature-card-desc">
              {t("home_f2_desc")}
            </p>
          </div>

          <div className="feature-block-card">
            <div className="feature-icon-wrapper bg-blue">
              <CalendarCheck size={24} className="text-blue" />
            </div>
            <h3 className="feature-card-title">{t("home_f3_title")}</h3>
            <p className="feature-card-desc">
              {t("home_f3_desc")}
            </p>
          </div>

          <div className="feature-block-card">
            <div className="feature-icon-wrapper bg-amber">
              <ShieldCheck size={24} className="text-amber" />
            </div>
            <h3 className="feature-card-title">{t("home_f4_title")}</h3>
            <p className="feature-card-desc">
              {t("home_f4_desc")}
            </p>
          </div>
        </div>
      </section>

      {/* ======================================================== */}
      {/* 5. HOW IT WORKS                                          */}
      {/* ======================================================== */}
      <section className="how-it-works-section" id="how-it-works">
        <div className="section-heading-center">
          <span className="dashboard-eyebrow">{t("how_eyebrow")}</span>
          <h2 className="section-title-lg">{t("how_title")}</h2>
          <p className="section-subtitle-md">
            {t("how_subtitle")}
          </p>
        </div>

        <div className="how-steps-grid">
          <div className="how-step-card step-1">
            <div className="how-step-badge">STEP 1</div>
            <h3 className="how-step-title">{t("how_s1_title")}</h3>
            <p className="how-step-desc">
              {t("how_s1_desc")}
            </p>
          </div>

          <div className="how-step-card step-2">
            <div className="how-step-badge">STEP 2</div>
            <h3 className="how-step-title">{t("how_s2_title")}</h3>
            <p className="how-step-desc">
              {t("how_s2_desc")}
            </p>
          </div>

          <div className="how-step-card step-3">
            <div className="how-step-badge">STEP 3</div>
            <h3 className="how-step-title">{t("how_s3_title")}</h3>
            <p className="how-step-desc">
              {t("how_s3_desc")}
            </p>
          </div>
        </div>
      </section>

      {/* ======================================================== */}
      {/* 6. BOTTOM PURPLE GRADIENT CTA BANNER                     */}
      {/* ======================================================== */}
      <section className="home-bottom-cta-banner">
        <div className="cta-banner-inner">
          <div className="bottom-cta-badge">
            <Zap size={14} className="text-amber" />
            <span>{t("cta_banner_badge")}</span>
          </div>
          <h2 className="bottom-cta-title">{t("cta_banner_title")}</h2>
          {publicEvents.length > 0 && (
            <div style={{ marginBottom: 10, fontSize: "0.9rem", fontWeight: 700, opacity: 0.95 }}>
              {publicEvents.length} Live Events &middot; {totalOpenSlots} Open Crew Slots
            </div>
          )}
          <p className="bottom-cta-subtitle">
            {t("cta_banner_subtitle")}
          </p>
          <div className="bottom-cta-actions">
            <Button
              variant="primary"
              size="lg"
              className="btn-cta-light"
              icon={<Briefcase size={18} />}
              onClick={() => navigate(currentUser?.role === "worker" ? "/worker" : "/auth/worker?mode=signin")}
            >
              {t("cta_btn_crew")}
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="btn-outline-white"
              icon={<Building2 size={18} />}
              onClick={() => navigate(currentUser?.role === "organizer" ? "/organizer" : "/auth/organizer?mode=signin")}
            >
              {t("cta_btn_org")}
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
