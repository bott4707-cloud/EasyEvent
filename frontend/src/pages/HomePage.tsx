import { useState, useEffect } from "react";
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
  Layers,
  Shield,
  Check,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import { Button } from "../components/common/Button";
import { getDutyHourlyRate, parseShiftHours } from "../data/mockData";

interface HomePageProps {
  navigate: (route: string) => void;
  openRoleModal?: (mode?: "signin" | "signup") => void;
}

export function HomePage({ navigate, openRoleModal }: HomePageProps) {
  const { currentUser, publicEvents } = useAuth();
  const { t } = useLanguage();
  const [featuredIdx, setFeaturedIdx] = useState(0);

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
      {/* 1. HERO SECTION (Clean 2-Col SaaS Hero, No Inline Auth)  */}
      {/* ======================================================== */}
      <section className="hero-section hero-modern-saas" id="hero">
        <div className="hero-grid-container hero-grid-2col">
          {/* Left Column */}
          <div className="hero-content-col">
            <div className="hero-pill-badge">
              <span className="hero-pill-dot" />
              <Sparkles size={14} className="hero-pill-icon" />
              <span>India&apos;s Smart Event Staffing Platform</span>
            </div>

            <h1 className="hero-heading">
              Plan. Hire. Manage.{" "}
              <span className="hero-heading-gradient">All in One Place.</span>
            </h1>

            <p className="hero-subheading">
              Connect with verified event crew, manage your events seamlessly, and get the right
              people for every occasion.
            </p>

            {/* Three Feature Highlights */}
            <div className="hero-highlights-row">
              <div className="hero-highlight-item">
                <div className="highlight-icon-box">
                  <Zap size={16} />
                </div>
                <div>
                  <span className="highlight-title">Quick Hiring</span>
                  <span className="highlight-sub">{t("home_highlight_1_sub")}</span>
                </div>
              </div>

              <div className="hero-highlight-item">
                <div className="highlight-icon-box">
                  <ShieldCheck size={16} />
                </div>
                <div>
                  <span className="highlight-title">Verified Workers</span>
                  <span className="highlight-sub">{t("home_highlight_2_sub")}</span>
                </div>
              </div>

              <div className="hero-highlight-item">
                <div className="highlight-icon-box">
                  <IndianRupee size={16} />
                </div>
                <div>
                  <span className="highlight-title">Seamless Payments</span>
                  <span className="highlight-sub">5% fee · Verified payouts</span>
                </div>
              </div>
            </div>

            {/* Primary CTA Buttons (Auth stays in Navbar) */}
            <div className="hero-cta-group">
              <Button
                variant="primary"
                size="lg"
                className="btn-purple-gradient hero-primary-btn"
                icon={<ArrowRight size={18} />}
                onClick={() => {
                  if (currentUser) {
                    navigate(`/${currentUser.role}`);
                  } else {
                    document.getElementById("dashboard-previews")?.scrollIntoView({ behavior: "smooth" });
                  }
                }}
              >
                {currentUser ? `${currentUser.name.split(" ")[0]} · Open Dashboard` : "Explore Events"}
              </Button>
              <Button
                variant="outline"
                size="lg"
                className="hero-secondary-btn"
                icon={<Layers size={18} />}
                onClick={() => {
                  if (currentUser) {
                    document.getElementById("features")?.scrollIntoView({ behavior: "smooth" });
                  } else if (openRoleModal) {
                    openRoleModal("signup");
                  } else {
                    navigate("/auth/signup");
                  }
                }}
              >
                {currentUser ? t("home_learn_more") : t("nav_get_started")}
              </Button>
            </div>

            {/* Dynamic Live Stats Strip (real backend counts, zero fake numbers) */}
            <div className="hero-live-stats-strip">
              <div className="hero-live-stat">
                <strong>{publicEvents.length}</strong>
                <span>Live Published Events</span>
              </div>
              <div className="hero-live-stat-divider" />
              <div className="hero-live-stat">
                <strong>{totalOpenSlots}</strong>
                <span>Open Crew Positions</span>
              </div>
              <div className="hero-live-stat-divider" />
              <div className="hero-live-stat">
                <strong>11</strong>
                <span>Indian Languages</span>
              </div>
            </div>
          </div>

          {/* Right Column: Dynamic Live Event Spotlight Card (No Inline Auth Form) */}
          <div className="hero-spotlight-col">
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
                      <span>Timing</span>
                      <strong>{featuredEvent.time || "09:00"} – {featuredEvent.end_time || "17:00"}</strong>
                    </div>
                  </div>

                  <div className="hero-spotlight-progress">
                    <div className="hero-spotlight-progress-bar">
                      <div
                        className="hero-spotlight-progress-fill"
                        style={{ width: `${featuredFillPct}%` }}
                      />
                    </div>
                    <span className="hero-spotlight-progress-label">
                      {featuredFillPct}% crew assigned
                    </span>
                  </div>
                </div>
              ) : (
                <div className="hero-spotlight-body">
                  <h3 className="hero-spotlight-title">Ready for Your Next Bengaluru Event</h3>
                  <p className="hero-spotlight-venue">
                    Publish an event from Organizer Studio or sign in via the top navigation to browse upcoming shifts.
                  </p>
                  <div className="hero-spotlight-metrics">
                    <div className="hero-spotlight-metric">
                      <span>Commission</span>
                      <strong>5% Confirmed Only</strong>
                    </div>
                    <div className="hero-spotlight-metric">
                      <span>Payouts</span>
                      <strong className="text-emerald">Verified UPI / Bank</strong>
                    </div>
                  </div>
                </div>
              )}

              <Button
                variant="primary"
                className="w-full btn-purple-gradient"
                icon={<ArrowRight size={16} />}
                onClick={() => {
                  if (currentUser) {
                    navigate(`/${currentUser.role}`);
                  } else {
                    navigate("/auth/worker/login");
                  }
                }}
              >
                {currentUser ? "Go to My Console" : "Browse & Apply as Crew"}
              </Button>
            </div>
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
