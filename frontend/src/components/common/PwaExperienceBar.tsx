import { useEffect, useState } from "react";
import { Download, RefreshCw, WifiOff, Share, X, Smartphone, CheckCircle2 } from "lucide-react";
import { usePwaStatus } from "../../utils/pwa";

export function PwaExperienceBar() {
  const {
    isOnline,
    canInstall,
    isIosInstallEligible,
    updateReady,
    standalone,
    promptInstall,
    markInstalledManually,
    applyUpdate,
  } = usePwaStatus();

  const [hiddenThisView, setHiddenThisView] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [installBannerReady, setInstallBannerReady] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setInstallBannerReady(true), 15000);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const onOpenGuide = () => setGuideOpen(true);
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setGuideOpen(false);
    };
    window.addEventListener("sangam:open-install-guide", onOpenGuide);
    window.addEventListener("keydown", onEsc);
    return () => {
      window.removeEventListener("sangam:open-install-guide", onOpenGuide);
      window.removeEventListener("keydown", onEsc);
    };
  }, []);

  const handleDismissBannerTemporarily = () => {
    setHiddenThisView(true);
    setShowIosGuide(false);
  };

  const handleInstallClick = async () => {
    if (canInstall) {
      await promptInstall();
      return;
    }
    if (isIosInstallEligible) {
      if (showIosGuide) {
        markInstalledManually();
        return;
      }
      setShowIosGuide(true);
      return;
    }
    setGuideOpen(true);
  };

  const showInstallBanner =
    installBannerReady && !standalone && !hiddenThisView && (canInstall || isIosInstallEligible);

  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const isIos = /iPad|iPhone|iPod/.test(ua);
  const isAndroid = /Android/i.test(ua);

  return (
    <>
      {( !isOnline || updateReady || showInstallBanner ) && (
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
                    {showIosGuide ? "I Added It" : "How to Install"}
                  </button>
                )}
                <button
                  type="button"
                  className="pwa-banner-close"
                  onClick={handleDismissBannerTemporarily}
                  aria-label="Hide install card for now"
                  title="Hide for now"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {guideOpen && !standalone && (
        <div
          className="pwa-install-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Install SANGAM App"
          onClick={() => setGuideOpen(false)}
        >
          <div className="pwa-install-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pwa-install-modal-header">
              <div className="pwa-install-modal-brand">
                <img src="/images/sangam-logo.jpg" alt="SANGAM" className="pwa-install-modal-logo" />
                <div>
                  <h3>Install SANGAM App</h3>
                  <p>Launch directly from your home screen or desktop</p>
                </div>
              </div>
              <button
                type="button"
                className="pwa-install-modal-close"
                onClick={() => setGuideOpen(false)}
                aria-label="Close install instructions"
              >
                <X size={16} />
              </button>
            </div>

            <div className="pwa-install-modal-steps">
              {isIos ? (
                <>
                  <div className="pwa-install-step">
                    <span className="pwa-install-step-num">1</span>
                    <div>
                      <strong>Tap the Share button</strong> at the bottom/top of Safari.
                    </div>
                  </div>
                  <div className="pwa-install-step">
                    <span className="pwa-install-step-num">2</span>
                    <div>
                      Scroll down and tap <strong>Add to Home Screen</strong>.
                    </div>
                  </div>
                  <div className="pwa-install-step">
                    <span className="pwa-install-step-num">3</span>
                    <div>
                      Tap <strong>Add</strong> — SANGAM opens full-screen with real-time alerts.
                    </div>
                  </div>
                </>
              ) : isAndroid ? (
                <>
                  <div className="pwa-install-step">
                    <span className="pwa-install-step-num">1</span>
                    <div>
                      Tap your browser menu icon (<strong>⋮</strong>) in the top-right corner.
                    </div>
                  </div>
                  <div className="pwa-install-step">
                    <span className="pwa-install-step-num">2</span>
                    <div>
                      Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="pwa-install-step">
                    <span className="pwa-install-step-num">1</span>
                    <div>
                      Look at the right side of your browser address bar for the <strong>Install / App icon</strong> (or open the browser menu <strong>⋮ / ⋯ → Apps</strong>).
                    </div>
                  </div>
                  <div className="pwa-install-step">
                    <span className="pwa-install-step-num">2</span>
                    <div>
                      Click <strong>Install SANGAM</strong> to pin it to your Desktop, Taskbar, or Dock.
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="pwa-install-modal-footer">
              <span className="pwa-install-modal-note">
                <Smartphone size={14} /> Real-time role &amp; phone alerts work seamlessly once installed.
              </span>
              <button
                type="button"
                className="pwa-banner-btn"
                onClick={() => {
                  markInstalledManually();
                  setGuideOpen(false);
                }}
              >
                <CheckCircle2 size={15} />
                Got It
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

