import { useRef, useEffect } from "react";
import { Bell, CheckCheck, X, Smartphone } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import {
  useNotifications,
  formatRelativeNotificationTime,
} from "../../context/NotificationContext";

export function NotificationBell() {
  const { currentUser } = useAuth();
  const {
    notifications,
    unreadCount,
    isCenterOpen,
    setIsCenterOpen,
    toggleCenter,
    markAllRead,
    navigateToNotification,
  } = useNotifications();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isCenterOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setIsCenterOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsCenterOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [isCenterOpen, setIsCenterOpen]);

  if (!currentUser) return null;

  const maskedPhone = currentUser.phone
    ? `+91 ••••••${String(currentUser.phone).replace(/\D/g, "").slice(-4)}`
    : null;

  return (
    <div className="notif-bell-anchor" ref={panelRef}>
      <button
        type="button"
        className={`notif-bell-btn ${unreadCount > 0 ? "has-unread" : ""}`}
        onClick={toggleCenter}
        aria-label={`Notifications (${unreadCount} unread)`}
        aria-expanded={isCenterOpen}
        title="Notification Center"
      >
        <Bell size={17} />
        {unreadCount > 0 && (
          <span className="notif-unread-badge">{unreadCount > 99 ? "99+" : unreadCount}</span>
        )}
      </button>

      {isCenterOpen && (
        <div
          className="notif-center-popover"
          role="dialog"
          aria-label="Notification Center"
        >
          <div className="notif-center-top-bar">
            <div>
              <h3 className="notif-center-heading">Notification Center</h3>
              <p className="notif-center-sub">
                <Smartphone size={11} />
                <span>
                  Auto-enabled ({currentUser.role === "worker" ? "Crew" : currentUser.role === "organizer" ? "Organizer" : "Admin"}
                  {maskedPhone ? ` · ${maskedPhone}` : ""})
                </span>
              </p>
            </div>
            <div className="notif-center-top-actions">
              {unreadCount > 0 && (
                <button
                  type="button"
                  className="notif-mark-all-btn"
                  onClick={() => void markAllRead()}
                >
                  <CheckCheck size={13} />
                  <span>Clear all</span>
                </button>
              )}
              <button
                type="button"
                className="notif-center-close-circle"
                onClick={() => setIsCenterOpen(false)}
                aria-label="Close Notification Center"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          <div className="notif-center-cards-scroll">
            {notifications.length === 0 ? (
              <div className="sangam-notif-card sangam-notif-empty">
                <div className="sangam-notif-card-header">
                  <div className="sangam-notif-app-brand">
                    <img
                      src="/images/sangam-logo.jpg"
                      alt="SANGAM"
                      className="sangam-notif-app-logo"
                    />
                    <span className="sangam-notif-app-name">SANGAM</span>
                  </div>
                  <span className="sangam-notif-time">Live</span>
                </div>
                <div className="sangam-notif-title">No alerts yet</div>
                <div className="sangam-notif-body">
                  Real-time updates for new events, shift bookings, check-ins, and payouts appear automatically here.
                </div>
              </div>
            ) : (
              notifications.map((item) => (
                <div
                  key={item.id}
                  className={`sangam-notif-card ${!item.is_read ? "unread" : ""}`}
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
                      {!item.is_read && <span className="sangam-notif-unread-dot" />}
                    </div>
                    <span className="sangam-notif-time">
                      {formatRelativeNotificationTime(item.created_at)}
                    </span>
                  </div>
                  <div className="sangam-notif-title">{item.title}</div>
                  <div className="sangam-notif-body">{item.message}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
