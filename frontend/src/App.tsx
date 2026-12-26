import { useState, useEffect, useCallback, lazy, Suspense, type ReactNode } from "react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ToastProvider } from "./context/ToastContext";
import { NotificationProvider } from "./context/NotificationContext";
import { LanguageProvider, useLanguage, type SupportedLanguage } from "./context/LanguageContext";
import { Navbar } from "./components/layout/Navbar";
import { Footer } from "./components/layout/Footer";
import { MobileBottomNav } from "./components/layout/MobileBottomNav";
import { PwaExperienceBar } from "./components/common/PwaExperienceBar";
import { MaintenancePopup } from "./components/common/MaintenancePopup";
import { ScrollToTopButton } from "./components/common/ScrollToTopButton";
import { HomePage } from "./pages/HomePage";
import { LoadingFallback } from "./components/common/LoadingFallback";
import { ErrorBoundary } from "./components/common/ErrorBoundary";
import { GeneralEnquiryForm } from "./components/forms/GeneralEnquiryForm";
import { RoleSelectionModal } from "./components/auth/RoleSelectionModal";
import { Card } from "./components/common/Card";
import { Mail, ArrowLeft } from "lucide-react";
import { Button } from "./components/common/Button";

// Route-level code-splitting for role dashboards and auth pages
const WorkerDashboard = lazy(() =>
  import("./pages/WorkerDashboard").then((m) => ({ default: m.WorkerDashboard }))
);
const OrganizerDashboard = lazy(() =>
  import("./pages/OrganizerDashboard").then((m) => ({ default: m.OrganizerDashboard }))
);
const AdminDashboard = lazy(() =>
  import("./pages/AdminDashboard").then((m) => ({ default: m.AdminDashboard }))
);
const AdminEventPaymentsPage = lazy(() =>
  import("./pages/AdminEventPaymentsPage").then((m) => ({ default: m.AdminEventPaymentsPage }))
);
const AuthPage = lazy(() =>
  import("./pages/AuthPage").then((m) => ({ default: m.AuthPage }))
);

function extractRecoveryAccessToken(): string {
  try {
    const rawHash = window.location.hash || "";
    if (!rawHash || rawHash.length < 2) return "";
    const hashParams = new URLSearchParams(rawHash.slice(1));
    const token = hashParams.get("access_token") || "";
    const type = hashParams.get("type") || "";
    if (token && (type === "recovery" || window.location.pathname.includes("/reset-callback"))) {
      return token;
    }
    return "";
  } catch {
    return "";
  }
}

function AppContent() {
  const [recoveryAccessToken, setRecoveryAccessToken] = useState<string>(() =>
    extractRecoveryAccessToken()
  );
  const [routeUrl, setRouteUrl] = useState(() => {
    const initialToken = extractRecoveryAccessToken();
    if (initialToken) {
      return "/auth/reset-callback";
    }
    return `${window.location.pathname}${window.location.search}`;
  });
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [roleModalMode, setRoleModalMode] = useState<"signin" | "signup">("signup");
  const { currentUser, loading } = useAuth();
  const { language, setLanguage, t } = useLanguage();

  useEffect(() => {
    document.documentElement.lang = language || "en";
  }, [language]);

  const path = routeUrl.split("?")[0];
  const search = routeUrl.includes("?") ? `?${routeUrl.split("?")[1]}` : "";
  const queryParams = new URLSearchParams(search);
  const queryMode = queryParams.get("mode") === "signup" ? "signup" : queryParams.get("mode") === "signin" ? "signin" : undefined;

  // Sync user's saved preferred language dynamically on login
  useEffect(() => {
    const validLangs: SupportedLanguage[] = [
      "en", "kn", "hi", "ta", "te", "ml", "mr", "bn", "gu", "pa", "or",
    ];
    if (
      currentUser?.preferredLanguage &&
      validLangs.includes(currentUser.preferredLanguage as SupportedLanguage)
    ) {
      setLanguage(currentUser.preferredLanguage as SupportedLanguage);
    }
  }, [currentUser?.id, currentUser?.preferredLanguage, setLanguage]);

  useEffect(() => {
    if (recoveryAccessToken && window.location.hash) {
      window.history.replaceState({}, "", "/auth/reset-callback");
    }
  }, [recoveryAccessToken]);

  useEffect(() => {
    const handlePopState = () => {
      const hashToken = extractRecoveryAccessToken();
      if (hashToken) {
        setRecoveryAccessToken(hashToken);
        window.history.replaceState({}, "", "/auth/reset-callback");
        setRouteUrl("/auth/reset-callback");
        return;
      }
      setRouteUrl(`${window.location.pathname}${window.location.search}`);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const navigate = useCallback((route: string) => {
    const current = `${window.location.pathname}${window.location.search}`;
    if (current !== route) {
      window.history.pushState({}, "", route);
    }
    setRouteUrl(route);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openRoleModal = useCallback((mode: "signin" | "signup" = "signup") => {
    setRoleModalMode(mode);
    setRoleModalOpen(true);
  }, []);

  const handleSelectRoleFromModal = useCallback(
    (selectedRole: "organizer" | "worker") => {
      setRoleModalOpen(false);
      navigate(`/auth/${selectedRole}?mode=${roleModalMode}`);
    },
    [navigate, roleModalMode]
  );

  let pageContent: ReactNode;

  if (path === "/worker") {
    pageContent = loading ? (
      <LoadingFallback message="Preparing Event Crew workspace" />
    ) : !currentUser ? (
      <AuthPage
        initialRole="worker"
        initialMode="signin"
        lockRole={true}
        redirectTo="/worker"
        navigate={navigate}
      />
    ) : (
      <WorkerDashboard navigate={navigate} />
    );
  } else if (path === "/organizer") {
    pageContent = loading ? (
      <LoadingFallback message="Preparing Organizer studio" />
    ) : !currentUser ? (
      <AuthPage
        initialRole="organizer"
        initialMode="signin"
        lockRole={true}
        redirectTo="/organizer"
        navigate={navigate}
      />
    ) : (
      <OrganizerDashboard navigate={navigate} />
    );
  } else if (path.startsWith("/admin/event-payments")) {
    pageContent = loading ? (
      <LoadingFallback message="Loading Admin finance portal" />
    ) : !currentUser ? (
      <AuthPage
        initialRole="admin"
        initialMode="signin"
        lockRole={true}
        redirectTo={path}
        navigate={navigate}
      />
    ) : (
      <AdminEventPaymentsPage navigate={navigate} />
    );
  } else if (path === "/admin") {
    pageContent = loading ? (
      <LoadingFallback message="Loading Admin control center" />
    ) : !currentUser ? (
      <AuthPage
        initialRole="admin"
        initialMode="signin"
        lockRole={true}
        redirectTo="/admin"
        navigate={navigate}
      />
    ) : (
      <AdminDashboard navigate={navigate} />
    );
  } else if (path.startsWith("/auth/signup")) {
    pageContent = (
      <AuthPage
        initialRole="worker"
        initialMode="signup"
        navigate={navigate}
      />
    );
  } else if (path.startsWith("/auth/login")) {
    pageContent = (
      <AuthPage
        initialRole="worker"
        initialMode="signin"
        navigate={navigate}
      />
    );
  } else if (path.startsWith("/auth/reset-callback")) {
    pageContent = (
      <AuthPage
        initialRole="worker"
        initialMode="reset"
        recoveryAccessToken={recoveryAccessToken}
        onClearRecoveryToken={() => setRecoveryAccessToken("")}
        navigate={navigate}
      />
    );
  } else if (path.startsWith("/auth/worker")) {
    pageContent = (
      <AuthPage
        initialRole="worker"
        initialMode={queryMode || "signup"}
        lockRole={true}
        navigate={navigate}
      />
    );
  } else if (path.startsWith("/auth/organizer")) {
    pageContent = (
      <AuthPage
        initialRole="organizer"
        initialMode={queryMode || "signup"}
        lockRole={true}
        navigate={navigate}
      />
    );
  } else if (path.startsWith("/auth/admin")) {
    pageContent = (
      <AuthPage
        initialRole="admin"
        initialMode="signin"
        lockRole={true}
        navigate={navigate}
      />
    );
  } else if (path.startsWith("/auth")) {
    pageContent = (
      <AuthPage
        initialRole="worker"
        navigate={navigate}
      />
    );
  } else if (path === "/enquiry") {
    pageContent = (
      <div className="dashboard-page-container enquiry-page-container">
        <div className="dashboard-header-block text-center">
          <div>
            <span className="dashboard-eyebrow">{t("enquiry_eyebrow")}</span>
            <h1 className="dashboard-title">{t("enquiry_title")}</h1>
            <p className="dashboard-subtitle">{t("enquiry_subtitle")}</p>
          </div>
        </div>

        <Card variant="elevated" className="enquiry-card-wrapper">
          <div className="enquiry-card-header">
            <Mail className="enquiry-header-icon" size={24} />
            <div>
              <h3>{t("enquiry_card_title")}</h3>
              <p className="muted-text">{t("enquiry_card_subtitle")}</p>
            </div>
          </div>
          <GeneralEnquiryForm />
          <div className="enquiry-back-row">
            <Button
              variant="ghost"
              icon={<ArrowLeft size={16} />}
              onClick={() => navigate("/")}
            >
              {t("btn_back_home")}
            </Button>
          </div>
        </Card>
      </div>
    );
  } else {
    pageContent = <HomePage navigate={navigate} openRoleModal={openRoleModal} />;
  }

  return (
    <NotificationProvider navigate={navigate}>
      <div className="app-shell">
        <Navbar currentPath={path} navigate={navigate} openRoleModal={openRoleModal} />
        <PwaExperienceBar />
        <main className="main-viewport" id="main-content" tabIndex={-1}>
          <ErrorBoundary>
            <Suspense fallback={<LoadingFallback />}>
              <div key={path} className="pwa-page-transition">
                {pageContent}
              </div>
            </Suspense>
          </ErrorBoundary>
        </main>
        <Footer navigate={navigate} />
        <MobileBottomNav currentPath={path} navigate={navigate} />
        <ScrollToTopButton />
        <MaintenancePopup />

        <RoleSelectionModal
          isOpen={roleModalOpen}
          mode={roleModalMode}
          onClose={() => setRoleModalOpen(false)}
          onSelectRole={handleSelectRoleFromModal}
          onSwitchMode={(nextMode) => setRoleModalMode(nextMode)}
          onAdminLogin={() => {
            setRoleModalOpen(false);
            navigate("/auth/admin");
          }}
        />
      </div>
    </NotificationProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <LanguageProvider>
        <AuthProvider>
          <ToastProvider>
            <AppContent />
          </ToastProvider>
        </AuthProvider>
      </LanguageProvider>
    </ErrorBoundary>
  );
}
