import { useState } from "react";
import { Download, RefreshCw, WifiOff, Share, X } from "lucide-react";
import { usePwaStatus } from "../../utils/pwa";

const INSTALL_DISMISSED_KEY = "sangam_pwa_install_dismissed_at";

function wasRecentlyDismissed(): boolean {
  try {
    const raw = window.localStorage.getItem(INSTALL_DISMISSED_KEY);
    if (!raw) return false;
    const elapsedMs = Date.now() - Number(raw);
    return Number.isFinite(elapsedMs) && elapsedMs < 3 * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

function rememberDismissal() {
  try {
    window.localStorage.setItem(INSTALL_DISMISSED_KEY, String(Date.now()));
  } catch {
    // Ignore storage errors cleanly
  }
}

export function PwaExperienceBar() {
  const {
    isOnline,
    canInstall,
    isIosInstallEligible,
    updateReady,
    standalone,
    promptInstall,
    applyUpdate,
  } = usePwaStatus();

  const [dismissedInstall, setDismissedInstall] = useState(() => wasRecentlyDismissed());
  const [showIosGuide, setShowIosGuide] = useState(false);

  const handleDismissInstall = () => {
    rememberDismissal();
    setDismissedInstall(true);
    setShowIosGuide(false);
  };

  const handleInstallClick = async () => {
    if (canInstall) {
      await promptInstall();
      return;
    }
    if (isIosInstallEligible) {
      setShowIosGuide((prev) => !prev);
    }
  };

  const showInstallBanner = !standalone && !dismissedInstall && (canInstall || isIosInstallEligible);

  if (isOnline && !updateReady && !showInstallBanner) {
    return null;
  }

  return (
    <div className="pwa-status-stack" role="region" aria-label="Application status and installation">
      {!isOnline && (
        <div className="pwa-banner pwa-banner-offline" role="status" aria-live="polite">
          <div className="pwa-banner-content">
            <WifiOff size={18} aria-hidden="true" />
            <span>
              Offline mode — viewing cached pages. Live shifts &amp; payments sync once reconnected.
            </span>
          </div>
          <a href="/offline.html" className="pwa-banner-action-link">
            Offline Guide
          </a>
        </div>
      )}

      {updateReady && (
        <div className="pwa-banner pwa-banner-update" role="status" aria-live="polite">
          <div className="pwa-banner-content">
            <RefreshCw size={18} aria-hidden="true" />
            <span>A newer version of SANGAM is ready.</span>
          </div>
          <button type="button" className="pwa-banner-btn" onClick={applyUpdate}>
            Update Now
          </button>
        </div>
      )}

      {showInstallBanner && (
        <div className="pwa-banner pwa-banner-install" role="region" aria-label="Install SANGAM App">
          <div className="pwa-banner-content">
            <img
              src="/icons/icon-192.png"
              alt=""
              width={28}
              height={28}
              className="pwa-banner-app-icon"
            />
            <div>
              <strong>Install SANGAM App</strong>
              <span className="pwa-banner-sub">
                {showIosGuide
                  ? "Tap Share in Safari, then choose Add to Home Screen."
                  : "Quick access to Bengaluru crew shifts & instant offline launch."}
              </span>
            </div>
          </div>

          <div className="pwa-banner-actions">
            {canInstall && (
              <button type="button" className="pwa-banner-btn" onClick={handleInstallClick}>
                <Download size={15} aria-hidden="true" />
                Install
              </button>
            )}
            {isIosInstallEligible && !canInstall && (
              <button type="button" className="pwa-banner-btn" onClick={handleInstallClick}>
                <Share size={15} aria-hidden="true" />
                {showIosGuide ? "Got It" : "How to Install"}
              </button>
            )}
            <button
              type="button"
              className="pwa-banner-close"
              onClick={handleDismissInstall}
              aria-label="Dismiss install prompt"
              title="Dismiss"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

