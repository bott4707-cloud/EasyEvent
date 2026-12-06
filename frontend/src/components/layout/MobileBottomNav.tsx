import { Home, Briefcase, Sparkles, Shield, IndianRupee, Mail, Download } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { usePwaStatus } from "../../utils/pwa";

interface MobileBottomNavProps {
  currentPath: string;
  navigate: (route: string) => void;
}

export function MobileBottomNav({ currentPath, navigate }: MobileBottomNavProps) {
  const { currentUser } = useAuth();
  const { t } = useLanguage();
  const { canShowInstallOption, promptInstall } = usePwaStatus();

  return (
    <nav className="pwa-bottom-nav" aria-label="Quick Mobile Navigation">
      <button
        type="button"
        className={`pwa-bottom-nav-item ${currentPath === "/" ? "active" : ""}`}
        onClick={() => navigate("/")}
        aria-current={currentPath === "/" ? "page" : undefined}
      >
        <Home size={18} aria-hidden="true" />
        <span>{t("nav_home")}</span>
      </button>

      {!currentUser ? (
        <>
          <button
            type="button"
            className={`pwa-bottom-nav-item ${
              currentPath.startsWith("/worker") || currentPath.startsWith("/auth/worker") ? "active" : ""
            }`}
            onClick={() => navigate("/auth/worker?mode=signin")}
          >
            <Briefcase size={18} aria-hidden="true" />
            <span>{t("nav_crews")}</span>
          </button>

          <button
            type="button"
            className={`pwa-bottom-nav-item ${
              currentPath.startsWith("/organizer") || currentPath.startsWith("/auth/organizer") ? "active" : ""
            }`}
            onClick={() => navigate("/auth/organizer?mode=signin")}
          >
            <Sparkles size={18} aria-hidden="true" />
            <span>Organizer</span>
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            className={`pwa-bottom-nav-item ${currentPath === `/${currentUser.role}` ? "active" : ""}`}
            onClick={() => navigate(`/${currentUser.role}`)}
            aria-current={currentPath === `/${currentUser.role}` ? "page" : undefined}
          >
            {currentUser.role === "admin" ? (
              <Shield size={18} aria-hidden="true" />
            ) : currentUser.role === "organizer" ? (
              <Sparkles size={18} aria-hidden="true" />
            ) : (
              <Briefcase size={18} aria-hidden="true" />
            )}
            <span>
              {currentUser.role === "admin"
                ? t("nav_admin")
                : currentUser.role === "organizer"
                  ? "Organizer"
                  : "Crew"}
            </span>
          </button>

          {currentUser.role === "admin" && (
            <button
              type="button"
              className={`pwa-bottom-nav-item ${
                currentPath.startsWith("/admin/event-payments") ? "active" : ""
              }`}
              onClick={() => navigate("/admin/event-payments")}
              aria-current={currentPath.startsWith("/admin/event-payments") ? "page" : undefined}
            >
              <IndianRupee size={18} aria-hidden="true" />
              <span>Payouts</span>
            </button>
          )}
        </>
      )}

      <button
        type="button"
        className={`pwa-bottom-nav-item ${currentPath === "/enquiry" ? "active" : ""}`}
        onClick={() => navigate("/enquiry")}
        aria-current={currentPath === "/enquiry" ? "page" : undefined}
      >
        <Mail size={18} aria-hidden="true" />
        <span>{t("nav_contact")}</span>
      </button>

      {canShowInstallOption && (
        <button
          type="button"
          className="pwa-bottom-nav-item pwa-bottom-install-item"
          onClick={() => {
            void promptInstall();
          }}
        >
          <Download size={18} aria-hidden="true" />
          <span>Install</span>
        </button>
      )}
    </nav>
  );
}

