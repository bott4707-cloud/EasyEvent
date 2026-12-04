import { useEffect, useState, useCallback } from "react";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt: () => Promise<void>;
}

const INSTALLED_STORAGE_KEY = "sangam_pwa_installed";

function readInstalledFlag(): boolean {
  try {
    return window.localStorage.getItem(INSTALLED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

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
  const matchMediaStandalone = window.matchMedia?.("(display-mode: standalone)").matches;
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return Boolean(matchMediaStandalone || iosStandalone);
}

export function isAppInstalled(): boolean {
  return Boolean(installedFlag || readInstalledFlag() || isRunningStandalone());
}

export function isIosSafariBrowser(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent || "";
  const isIos = /iPad|iPhone|iPod/.test(ua);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return isIos && isSafari && !isAppInstalled();
}

export function registerPwaLifecycle() {
  if (typeof window === "undefined") return;

  if (isRunningStandalone()) {
    installedFlag = true;
    writeInstalledFlag(true);
  } else {
    installedFlag = readInstalledFlag();
  }

  // Query browser installed-related-apps API when supported
  const navWithRelated = window.navigator as Navigator & {
    getInstalledRelatedApps?: () => Promise<Array<{ platform?: string; url?: string }>>;
  };
  if (typeof navWithRelated.getInstalledRelatedApps === "function") {
    navWithRelated
      .getInstalledRelatedApps()
      .then((apps) => {
        if (Array.isArray(apps) && apps.length > 0) {
          installedFlag = true;
          deferredPrompt = null;
          writeInstalledFlag(true);
          notifyListeners();
        }
      })
      .catch(() => {});
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    if (isAppInstalled()) {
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
  const [installed, setInstalled] = useState(() => isAppInstalled());

  useEffect(() => {
    const sync = () => {
      setInstallable(Boolean(deferredPrompt));
      setUpdateReady(Boolean(waitingWorker));
      setInstalled(isAppInstalled());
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
      setInstalled(isAppInstalled());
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

  const promptInstall = useCallback(async (): Promise<"accepted" | "dismissed" | "unavailable"> => {
    if (!deferredPrompt) return "unavailable";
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
      return "dismissed";
    }
  }, []);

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
    canInstall: installable && !installed,
    isIosInstallEligible: isIosSafariBrowser() && !installed,
    updateReady,
    standalone: installed,
    promptInstall,
    markInstalledManually,
    applyUpdate,
  };
}

