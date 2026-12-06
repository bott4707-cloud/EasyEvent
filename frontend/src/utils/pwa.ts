import { useEffect, useState, useCallback } from "react";
import { isNativeMobileContainer } from "./platform";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt: () => Promise<void>;
}

const INSTALLED_STORAGE_KEY = "sangam_pwa_installed";

function writeInstalledFlag(installed: boolean) {
  try {
    if (installed) {
      window.localStorage.setItem(INSTALLED_STORAGE_KEY, "true");
    } else {
      window.localStorage.removeItem(INSTALLED_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors cleanly
  }
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let waitingWorker: ServiceWorker | null = null;
let installedFlag = false;

type Listener = () => void;
const listeners = new Set<Listener>();

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

export function isRunningStandalone(): boolean {
  if (typeof window === "undefined") return false;
  if (isNativeMobileContainer()) return true;
  const matchMediaStandalone = window.matchMedia?.("(display-mode: standalone)").matches;
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return Boolean(matchMediaStandalone || iosStandalone);
}

export function isAppInstalled(): boolean {
  return Boolean(installedFlag || isRunningStandalone());
}

export function isIosSafariBrowser(): boolean {
  if (typeof window === "undefined") return false;
  if (isNativeMobileContainer()) return false;
  const ua = window.navigator.userAgent || "";
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return isIos && isSafari && !isAppInstalled();
}

export function registerPwaLifecycle() {
  if (typeof window === "undefined") return;

  // Only mark permanently installed when actively running in standalone PWA mode.
  // Keeping deferredPrompt / Install App available in normal browser tabs ensures users
  // can still see and trigger installation whenever browsing on the web.
  if (isRunningStandalone()) {
    installedFlag = true;
    writeInstalledFlag(true);
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    if (isRunningStandalone()) {
      return;
    }
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener("appinstalled", () => {
    installedFlag = true;
    deferredPrompt = null;
    writeInstalledFlag(true);
    notifyListeners();
  });

  if (isNativeMobileContainer()) return;
  if (!("serviceWorker" in navigator)) return;

  // Register Service Worker over HTTPS (or localhost / 127.0.0.1 for testing)
  const isLocalhost =
    window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
  if (window.location.protocol !== "https:" && !isLocalhost) return;

  let refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((registration) => {
        if (registration.waiting) {
          waitingWorker = registration.waiting;
          notifyListeners();
        }

        registration.addEventListener("updatefound", () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              waitingWorker = registration.waiting || installing;
              notifyListeners();
            }
          });
        });

        // Check periodically for updates without aggressive network churn
        const intervalId = window.setInterval(() => {
          if (navigator.onLine) {
            registration.update().catch(() => {});
          }
        }, 60 * 60 * 1000);

        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible" && navigator.onLine) {
            registration.update().catch(() => {});
          }
        });

        window.addEventListener("beforeunload", () => window.clearInterval(intervalId), {
          once: true,
        });
      })
      .catch((err) => {
        console.warn("[PWA] Service Worker registration skipped:", err);
      });
  });
}

export function usePwaStatus() {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [installable, setInstallable] = useState(() => Boolean(deferredPrompt));
  const [updateReady, setUpdateReady] = useState(() => Boolean(waitingWorker));
  const [standaloneState, setStandaloneState] = useState(() => isRunningStandalone());

  useEffect(() => {
    const sync = () => {
      setInstallable(Boolean(deferredPrompt));
      setUpdateReady(Boolean(waitingWorker));
      setStandaloneState(isRunningStandalone());
    };
    listeners.add(sync);

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    const mediaQuery = window.matchMedia?.("(display-mode: standalone)");
    const handleDisplayChange = () => {
      if (isRunningStandalone()) {
        installedFlag = true;
        writeInstalledFlag(true);
      }
      setStandaloneState(isRunningStandalone());
    };
    mediaQuery?.addEventListener?.("change", handleDisplayChange);

    sync();

    return () => {
      listeners.delete(sync);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      mediaQuery?.removeEventListener?.("change", handleDisplayChange);
    };
  }, []);

  const openInstallGuide = useCallback(() => {
    window.dispatchEvent(new CustomEvent("sangam:open-install-guide"));
  }, []);

  const promptInstall = useCallback(async (): Promise<"accepted" | "dismissed" | "unavailable"> => {
    if (!deferredPrompt) {
      openInstallGuide();
      return "unavailable";
    }
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === "accepted") {
        installedFlag = true;
        deferredPrompt = null;
        writeInstalledFlag(true);
      }
      notifyListeners();
      return outcome;
    } catch {
      openInstallGuide();
      return "dismissed";
    }
  }, [openInstallGuide]);

  const markInstalledManually = useCallback(() => {
    installedFlag = true;
    deferredPrompt = null;
    writeInstalledFlag(true);
    notifyListeners();
  }, []);

  const applyUpdate = useCallback(() => {
    if (waitingWorker) {
      waitingWorker.postMessage({ type: "SKIP_WAITING" });
      waitingWorker = null;
      notifyListeners();
    } else {
      window.location.reload();
    }
  }, []);

  return {
    isOnline,
    canInstall: installable && !standaloneState,
    canShowInstallOption: !standaloneState,
    isIosInstallEligible: isIosSafariBrowser() && !standaloneState,
    updateReady,
    standalone: standaloneState,
    promptInstall,
    openInstallGuide,
    markInstalledManually,
    applyUpdate,
  };
}

