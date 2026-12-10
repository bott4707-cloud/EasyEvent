import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import { useAuth } from "./AuthContext";
import { api } from "../api/client";
import type { PaymentNotificationItem } from "../types";

interface NotificationContextValue {
  notifications: PaymentNotificationItem[];
  unreadCount: number;
  isCenterOpen: boolean;
  autoEnabled: boolean;
  setIsCenterOpen: (open: boolean) => void;
  toggleCenter: () => void;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  navigateToNotification: (item: PaymentNotificationItem) => void;
}

const NotificationContext = createContext<NotificationContextValue | undefined>(undefined);

function ensureAutoNotificationCookie() {
  try {
    if (!document.cookie.includes("sangam_notif_prefs=")) {
      const secureFlag = window.location.protocol === "https:" ? "; Secure" : "";
      document.cookie = `sangam_notif_prefs=auto:1; Path=/; Max-Age=31536000; SameSite=Lax${secureFlag}`;
    }
  } catch {
    // Ignore cookie access issues in restricted webviews
  }
}

export function formatRelativeNotificationTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return "Just now";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short" }).format(new Date(ts));
}

async function triggerOsDeviceNotification(
  item: PaymentNotificationItem,
  onClickNavigate: (route: string) => void
) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (window.Notification.permission !== "granted") return;

  const iconUrl = `${window.location.origin}/images/sangam-logo.jpg`;
  const badgeUrl = `${window.location.origin}/icons/icon-192.png`;
  const route = item.metadata?.route || "/";

  try {
    if ("serviceWorker" in navigator) {
      const reg =
        (await navigator.serviceWorker.getRegistration()) ||
        (await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 1000)),
        ]));
      if (reg && typeof reg.showNotification === "function") {
        await reg.showNotification(item.title, {
          body: item.message,
          icon: iconUrl,
          badge: badgeUrl,
          tag: item.id,
          data: { route },
        });
        return;
      }
    }
    const n = new window.Notification(item.title, {
      body: item.message,
      icon: iconUrl,
      tag: item.id,
    });
    n.onclick = () => {
      window.focus();
      onClickNavigate(route);
      n.close();
    };
  } catch {
    // Silently ignore restricted OS notification contexts (iOS Safari non-PWA tab)
  }
}

export function NotificationProvider({
  children,
  navigate,
}: {
  children: ReactNode;
  navigate: (route: string) => void;
}) {
  const { currentUser } = useAuth();
  const [notifications, setNotifications] = useState<PaymentNotificationItem[]>([]);
  const [liveBanners, setLiveBanners] = useState<PaymentNotificationItem[]>([]);
  const [isCenterOpen, setIsCenterOpen] = useState(false);
  const [autoEnabled] = useState(true);

  const seenIdsRef = useRef<Set<string>>(new Set());
  const initialLoadDoneRef = useRef(false);

  // Set default notification preference cookie automatically on load
  useEffect(() => {
    ensureAutoNotificationCookie();
  }, []);

  // Automatically request browser Notification permission cleanly on first pointer/key gesture
  // so users never have to hunt through settings menus.
  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (window.Notification.permission !== "default") return;

    const requestSilentlyOnGesture = () => {
      try {
        if (window.Notification.permission === "default") {
          void window.Notification.requestPermission().catch(() => {});
        }
      } catch {
        // Ignore
      }
    };

    window.addEventListener("pointerdown", requestSilentlyOnGesture, { once: true, passive: true });
    window.addEventListener("keydown", requestSilentlyOnGesture, { once: true, passive: true });
    return () => {
      window.removeEventListener("pointerdown", requestSilentlyOnGesture);
      window.removeEventListener("keydown", requestSilentlyOnGesture);
    };
  }, [currentUser?.id]);

  // Listen to Service Worker OPEN_ROUTE clicks from native device notifications
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === "OPEN_ROUTE" && typeof event.data.route === "string") {
        navigate(event.data.route);
      }
    };
    navigator.serviceWorker.addEventListener("message", handleSwMessage);
    return () => navigator.serviceWorker.removeEventListener("message", handleSwMessage);
  }, [navigate]);

  const pushBannerAlert = useCallback(
    (item: PaymentNotificationItem) => {
      setLiveBanners((prev) => {
        if (prev.some((b) => b.id === item.id)) return prev;
        return [item, ...prev].slice(0, 3);
      });
      void triggerOsDeviceNotification(item, navigate);
      window.setTimeout(() => {
        setLiveBanners((prev) => prev.filter((b) => b.id !== item.id));
      }, 6500);
    },
    [navigate]
  );

  const mergeIncomingList = useCallback(
    (items: PaymentNotificationItem[], showNewAsBanners: boolean) => {
      const freshItems: PaymentNotificationItem[] = [];
      for (const item of items) {
        if (!seenIdsRef.current.has(item.id)) {
          seenIdsRef.current.add(item.id);
          if (!item.is_read) {
            freshItems.push(item);
          }
        }
      }
      setNotifications(items);

      if (showNewAsBanners && freshItems.length > 0) {
        // Stagger live banners with a 5s gap so multiple popups never appear simultaneously
        freshItems.slice(0, 2).forEach((item, idx) => {
          const delayMs = !initialLoadDoneRef.current ? 5000 + idx * 5000 : idx * 5000;
          if (delayMs === 0) {
            pushBannerAlert(item);
          } else {
            window.setTimeout(() => pushBannerAlert(item), delayMs);
          }
        });
      }
    },
    [pushBannerAlert]
  );

  const refreshNotifications = useCallback(async () => {
    if (!currentUser) {
      setNotifications([]);
      setLiveBanners([]);
      seenIdsRef.current.clear();
      initialLoadDoneRef.current = false;
      return;
    }
    try {
      const list = await api.getNotifications();
      // If first load right after account creation (< 60s old welcome alert), pop the live card too!
      const hasBrandNewWelcome =
        !initialLoadDoneRef.current &&
        list.some(
          (n) =>
            !n.is_read &&
            Date.now() - new Date(n.created_at).getTime() < 90_000
        );
      mergeIncomingList(list, initialLoadDoneRef.current || hasBrandNewWelcome);
      initialLoadDoneRef.current = true;
    } catch {
      // Ignore transient network errors
    }
  }, [currentUser, mergeIncomingList]);

  useEffect(() => {
    if (!currentUser) {
      setNotifications([]);
      setLiveBanners([]);
      seenIdsRef.current.clear();
      initialLoadDoneRef.current = false;
      return;
    }

    ensureAutoNotificationCookie();
    void refreshNotifications();

    let stopStream: (() => void) | null = null;
    let reconnectTimer: number | null = null;
    let unmounted = false;

    const connectStream = () => {
      if (unmounted) return;
      stopStream = api.subscribeNotificationStream(
        (incoming) => {
          const isNew = !seenIdsRef.current.has(incoming.id);
          seenIdsRef.current.add(incoming.id);
          setNotifications((prev) => {
            const without = prev.filter((n) => n.id !== incoming.id);
            return [incoming, ...without].slice(0, 60);
          });
          if (isNew && !incoming.is_read) {
            pushBannerAlert(incoming);
          }
        },
        () => {
          if (!unmounted) {
            reconnectTimer = window.setTimeout(connectStream, 6000);
          }
        }
      );
    };

    connectStream();
    const pollInterval = window.setInterval(() => {
      if (!document.hidden) {
        void refreshNotifications();
      }
    }, 20000);

    return () => {
      unmounted = true;
      stopStream?.();
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      window.clearInterval(pollInterval);
    };
  }, [currentUser?.id, pushBannerAlert, refreshNotifications]);

  const markRead = useCallback(async (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
    setLiveBanners((prev) => prev.filter((b) => b.id !== id));
    try {
      await api.markNotificationRead(id);
    } catch {
      // Ignore
    }
  }, []);

  const markAllRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    setLiveBanners([]);
    try {
      await api.markAllNotificationsRead();
    } catch {
      // Ignore
    }
  }, []);

  const navigateToNotification = useCallback(
    (item: PaymentNotificationItem) => {
      void markRead(item.id);
      setIsCenterOpen(false);
      const targetRoute = item.metadata?.route || (currentUser ? `/${currentUser.role}` : "/");
      navigate(targetRoute);
    },
    [currentUser, markRead, navigate]
  );

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        isCenterOpen,
        autoEnabled,
        setIsCenterOpen,
        toggleCenter: () => setIsCenterOpen((v) => !v),
        markRead,
        markAllRead,
        refreshNotifications,
        navigateToNotification,
      }}
    >
      {children}

      {/* Floating Real-Time Notification Center Card Stack (Reference Design) */}
      {liveBanners.length > 0 && (
        <div
          className="sangam-notif-banner-stack"
          aria-live="polite"
          aria-label="Live SANGAM Device Notifications"
        >
          {liveBanners.map((item) => (
            <div
              key={item.id}
              className="sangam-notif-card sangam-notif-card-live"
              role="button"
              tabIndex={0}
              onClick={() => navigateToNotification(item)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  navigateToNotification(item);
                }
              }}
            >
              <div className="sangam-notif-card-header">
                <div className="sangam-notif-app-brand">
                  <img
                    src="/images/sangam-logo.jpg"
                    alt="SANGAM"
                    className="sangam-notif-app-logo"
                  />
                  <span className="sangam-notif-app-name">SANGAM</span>
                  {item.metadata?.roleLabel && (
                    <span className="sangam-notif-role-pill">{item.metadata.roleLabel}</span>
                  )}
                </div>
                <div className="sangam-notif-time-actions">
                  <span className="sangam-notif-time">
                    {formatRelativeNotificationTime(item.created_at)}
                  </span>
                  <button
                    type="button"
                    className="sangam-notif-dismiss"
                    aria-label="Dismiss alert"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLiveBanners((prev) => prev.filter((b) => b.id !== item.id));
                    }}
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>
              <div className="sangam-notif-title">{item.title}</div>
              <div className="sangam-notif-body">{item.message}</div>
            </div>
          ))}
        </div>
      )}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error("useNotifications must be used within a NotificationProvider");
  }
  return ctx;
}
