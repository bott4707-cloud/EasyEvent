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
  Globe,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useLanguage, INDIAN_LANGUAGES } from "../context/LanguageContext";
import { Button } from "../components/common/Button";
import { Hero3DVisual } from "../components/home/Hero3DVisual";
import { useToast } from "../context/ToastContext";
import { getDutyHourlyRate, parseShiftHours } from "../data/mockData";

interface HomePageProps {
  navigate: (route: string) => void;
  openRoleModal?: (mode?: "signin" | "signup") => void;
}

export function HomePage({ navigate, openRoleModal }: HomePageProps) {
  const { currentUser, publicEvents } = useAuth();
  const { language, setLanguage, t } = useLanguage();
  const { showToast } = useToast();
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
      {/* 1. HERO SECTION (Desktop 2-col, Mobile vertical stack)  */}
      {/* ======================================================== */}
      <section className="hero-section" id="hero">
        <div className="hero-grid-container">
          {/* Left Column */}
          <div className="hero-content-col">
            <div className="hero-pill-badge">
              <span className="hero-pill-dot" />
              <Sparkles size={14} className="hero-pill-icon" />
              <span>{t("hero_pill")}</span>
            </div>

            <h1 className="hero-heading">
              {t("hero_title_1")}{" "}
              <span className="hero-heading-gradient">{t("hero_title_2")}</span>
            </h1>

            <p className="hero-subheading">
              {t("hero_sub")}
            </p>

            {/* Three Feature Highlights */}
            <div className="hero-highlights-row">
              <div className="hero-highlight-item">
                <div className="highlight-icon-box">
                  <Clock size={16} />
                </div>
                <div>
                  <span className="highlight-title">{t("home_highlight_1_title")}</span>
                  <span className="highlight-sub">{t("home_highlight_1_sub")}</span>
                </div>
              </div>

              <div className="hero-highlight-item">
                <div className="highlight-icon-box">
                  <Globe size={16} />
                </div>
                <div>
                  <span className="highlight-title">{t("home_highlight_2_title")}</span>
                  <span className="highlight-sub">{t("home_highlight_2_sub")}</span>
                </div>
              </div>

              <div className="hero-highlight-item">
                <div className="highlight-icon-box">
                  <ShieldCheck size={16} />
                </div>
                <div>
                  <span className="highlight-title">{t("home_highlight_3_title")}</span>
                  <span className="highlight-sub">{t("home_highlight_3_sub")}</span>
                </div>
              </div>
            </div>

            {/* Two CTA Buttons */}
            <div className="hero-cta-group">
              <Button
                variant="primary"
                size="lg"
                className="btn-purple-gradient hero-primary-btn"
                icon={<ArrowRight size={18} />}
                onClick={() => {
                  if (currentUser) {
                    navigate(`/${currentUser.role}`);
                  } else if (openRoleModal) {
                    openRoleModal("signup");
                  } else {
                    navigate("/auth/signup");
                  }
                }}
              >
                {currentUser ? `${currentUser.name.split(" ")[0]} · ${t("nav_get_started")}` : t("nav_get_started")}
              </Button>
              {!currentUser ? (
                <Button
                  variant="outline"
                  size="lg"
                  className="hero-secondary-btn"
                  icon={<Lock size={17} />}
                  onClick={() => (openRoleModal ? openRoleModal("signin") : navigate("/auth/login"))}
                >
                  {t("nav_login")}
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="lg"
                  className="hero-secondary-btn"
                  icon={<Layers size={18} />}
                  onClick={() => {
                    document.getElementById("features")?.scrollIntoView({ behavior: "smooth" });
                  }}
                >
                  {t("home_learn_more")}
                </Button>
              )}
            </div>
          </div>

          {/* Right Column: Live Data-Driven 3D Interactive Operations Stage (No static image) */}
          <div className="hero-media-col">
            <Hero3DVisual events={publicEvents} />
          </div>
        </div>
      </section>

      {/* ======================================================== */}
      {/* 2. ROUNDED 11 INDIAN LANGUAGES STRIP                     */}
      {/* ======================================================== */}
      <section className="language-strip-section" id="languages" aria-label="Supported Languages">
        <div className="language-strip-banner">
          <div className="language-strip-label">
            <Globe size={16} className="text-purple" />
            <span>{t("home_lang_strip_label")}</span>
          </div>
          <div className="language-chips-scroll">
            {INDIAN_LANGUAGES.map((lang) => {
              const isActive = language === lang.code;
              return (
                <button
                  key={lang.code}
                  type="button"
                  className={`language-chip-btn ${isActive ? "active" : ""}`}
                  onClick={() => {
                    setLanguage(lang.code);
                    showToast(`Language switched to ${lang.nativeName} (${lang.name})`, "success");
                  }}
                >
                  <span className="chip-native">{lang.nativeName}</span>
                  {lang.nativeName !== lang.name && (
                    <span className="chip-eng">({lang.name})</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ======================================================== */}
      {/* 3. RESPONSIVE DASHBOARD PREVIEWS                         */}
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
