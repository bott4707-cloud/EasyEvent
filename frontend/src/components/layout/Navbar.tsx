import {
  LogOut,
  User,
  Shield,
  Briefcase,
  Sparkles,
  Layers,
  Info,
  ArrowRight,
  IndianRupee,
  Download,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { usePwaStatus } from "../../utils/pwa";
import { LanguageSelector } from "../common/LanguageSelector";
import { Button } from "../common/Button";
import { NotificationBell } from "../notifications/NotificationBell";

interface NavbarProps {
  currentPath: string;
  navigate: (route: string) => void;
  openRoleModal?: (mode?: "signin" | "signup") => void;
}

export function Navbar({ currentPath, navigate, openRoleModal }: NavbarProps) {
  const { currentUser, logout } = useAuth();
  const { t } = useLanguage();
  const { canShowInstallOption, promptInstall } = usePwaStatus();

  const handleNav = (route: string) => {
    navigate(route);
  };

  const scrollToSection = (sectionId: string) => {
    if (currentPath !== "/") {
      navigate("/");
      setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth" });
      }, 180);
    } else {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth" });
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate("/");
  };

  return (
    <>
      <a href="#main-content" className="skip-to-content">
        Skip to main content
      </a>

      <header className="site-header">
        <div className="header-inner">
          {/* Brand Logo */}
          <div className="brand-group">
            <button
              type="button"
              className="brand-logo"
              onClick={() => handleNav(currentUser ? `/${currentUser.role}` : "/")}
              aria-label="SANGAM Bengaluru Crew Hub Home"
            >
              <div className="brand-icon-wrapper">
                <img src="/images/sangam-logo.jpg" alt="SANGAM Logo" className="brand-logo-img" />
              </div>
              <div className="brand-text-wrapper">
                <span className="brand-name">SANGAM</span>
                <span className="brand-tagline">Bengaluru Crew Hub</span>
              </div>
            </button>
          </div>

          {/* Desktop Navigation */}
          <nav className="desktop-nav" aria-label="Main Navigation">
            {!currentUser ? (
              <>
                <button
                  type="button"
                  className={`nav-item ${currentPath === "/" ? "active" : ""}`}
                  onClick={() => handleNav("/")}
                >
                  {t("nav_home")}
                </button>

                <button
                  type="button"
                  className="nav-item"
                  onClick={() => scrollToSection("features")}
                >
                  <Layers size={14} /> {t("nav_features")}
                </button>

                <button
                  type="button"
                  className={`nav-item ${currentPath === "/enquiry" ? "active" : ""}`}
                  onClick={() => handleNav("/enquiry")}
                >
                  <Info size={14} /> {t("nav_contact")}
                </button>
              </>
            ) : (
              <>
                {currentUser.role === "worker" && (
                  <button
                    type="button"
                    className={`nav-item ${currentPath === "/worker" ? "active" : ""}`}
                    onClick={() => handleNav("/worker")}
                  >
                    <Briefcase size={14} /> {t("nav_crews_dash")}
                  </button>
                )}

                {currentUser.role === "organizer" && (
                  <button
                    type="button"
                    className={`nav-item ${currentPath === "/organizer" ? "active" : ""}`}
                    onClick={() => handleNav("/organizer")}
                  >
                    <Sparkles size={14} /> {t("nav_organizer_studio")}
                  </button>
                )}

                {currentUser.role === "admin" && (
                  <>
                    <button
                      type="button"
                      className={`nav-item ${currentPath === "/admin" ? "active" : ""}`}
                      onClick={() => handleNav("/admin")}
                    >
                      <Shield size={14} /> {t("nav_admin")}
                    </button>
                    <button
                      type="button"
                      className={`nav-item ${currentPath.startsWith("/admin/event-payments") ? "active" : ""}`}
                      onClick={() => handleNav("/admin/event-payments")}
                    >
                      <IndianRupee size={14} /> {t("nav_event_payments")}
                    </button>
                  </>
                )}

                <button
                  type="button"
                  className={`nav-item ${currentPath === "/enquiry" ? "active" : ""}`}
                  onClick={() => handleNav("/enquiry")}
                >
                  <Info size={14} /> {t("nav_help_support")}
                </button>
              </>
            )}

            <div className="nav-divider" />
            <LanguageSelector variant="header" />
            {canShowInstallOption && (
              <button
                type="button"
                className="nav-item pwa-header-install-btn"
                onClick={() => {
                  void promptInstall();
                }}
                aria-label="Install SANGAM App"
                title="Install SANGAM App"
              >
                <Download size={14} aria-hidden="true" />
                <span>Install App</span>
              </button>
            )}
            <div className="nav-divider" />

            {currentUser ? (
              <div className="user-nav-actions">
                <NotificationBell />
                <div className="user-profile-pill">
                  {currentUser.avatarUrl ? (
                    <img
                      src={currentUser.avatarUrl}
                      alt={currentUser.name}
                      className="profile-avatar-thumb"
                    />
                  ) : (
                    <User size={14} className="user-icon" />
                  )}
                  <span className="user-name">{currentUser.name.split(" ")[0]}</span>
                  <span className="user-role-tag">
                    {currentUser.role === "worker"
                      ? "Crew's"
                      : currentUser.role === "organizer"
                        ? "Organizer"
                        : "Admin"}
                  </span>
                </div>

                <button
                  type="button"
                  className="icon-logout-btn"
                  onClick={handleLogout}
                  title={t("nav_signout")}
                  aria-label={t("nav_signout")}
                >
                  <LogOut size={16} />
                </button>
              </div>
            ) : (
              <div className="auth-nav-buttons">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => (openRoleModal ? openRoleModal("signin") : handleNav("/auth/login"))}
                >
                  {t("nav_login")}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  className="btn-purple-gradient"
                  icon={<ArrowRight size={14} />}
                  onClick={() => (openRoleModal ? openRoleModal("signup") : handleNav("/auth/signup"))}
                >
                  {t("nav_get_started")}
                </Button>
              </div>
            )}
          </nav>

          {/* Compact Mobile Header Bar (Without 3-line hamburger) */}
          <div className="mobile-header-bar">
            {canShowInstallOption && (
              <button
                type="button"
                className="mobile-install-quick-btn"
                onClick={() => {
                  void promptInstall();
                }}
                title="Install SANGAM App"
                aria-label="Install SANGAM App"
              >
                <Download size={15} aria-hidden="true" />
              </button>
            )}
            <LanguageSelector variant="header" />

            {currentUser ? (
              <div className="mobile-user-quick-actions">
                <NotificationBell />
                {currentUser.role === "admin" && (
                  <button
                    type="button"
                    className="mobile-role-quick-btn"
                    onClick={() => handleNav("/admin/event-payments")}
                    title={t("nav_event_payments")}
                    aria-label={t("nav_event_payments")}
                  >
                    <IndianRupee size={16} />
                  </button>
                )}
                <button
                  type="button"
                  className="icon-logout-btn"
                  onClick={handleLogout}
                  title={t("nav_signout")}
                  aria-label={t("nav_signout")}
                >
                  <LogOut size={16} />
                </button>
              </div>
            ) : (
              <div className="mobile-user-quick-actions">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => (openRoleModal ? openRoleModal("signin") : handleNav("/auth/login"))}
                >
                  {t("nav_login")}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  className="btn-purple-gradient mobile-get-started-btn"
                  onClick={() => (openRoleModal ? openRoleModal("signup") : handleNav("/auth/signup"))}
                >
                  {t("nav_get_started")}
                </Button>
              </div>
            )}
          </div>
        </div>
      </header>
    </>
  );
}
