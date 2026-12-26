import { useState, useEffect, useCallback } from "react";
import { RefreshCw, Wrench, X } from "lucide-react";
import { usePwaStatus } from "../../utils/pwa";
import { api } from "../../api/client";
import { Button } from "./Button";

export function MaintenancePopup() {
  const { updateReady, applyUpdate } = usePwaStatus();
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState(
    "We're currently updating EasyEvent with new improvements. Please check back in a few moments."
  );
  const [checking, setChecking] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const checkMaintenanceStatus = useCallback(async () => {
    setChecking(true);
    try {
      const health = await api.pingHealth();
      if (health?.maintenanceMode) {
        setMaintenanceMode(true);
        if (health.maintenanceMessage) {
          setMaintenanceMessage(health.maintenanceMessage);
        }
        setDismissed(false);
      } else {
        setMaintenanceMode(false);
      }
    } catch {
      // Do not falsely lock out users on transient offline/network drops
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkMaintenanceStatus();
    const interval = window.setInterval(() => {
      if (!document.hidden) {
        void checkMaintenanceStatus();
      }
    }, 45000);
    return () => window.clearInterval(interval);
  }, [checkMaintenanceStatus]);

  useEffect(() => {
    if (updateReady) {
      setDismissed(false);
    }
  }, [updateReady]);

  const isVisible = (maintenanceMode || updateReady) && !dismissed;
  if (!isVisible) return null;

  const isMaintenance = maintenanceMode;

  return (
    <div
      className="maintenance-popup-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="maintenance-popup-title"
    >
      <div className="maintenance-popup-card">
        <button
          type="button"
          className="maintenance-popup-close"
          onClick={() => setDismissed(true)}
          aria-label="Close popup"
        >
          <X size={16} />
        </button>

        <div className={`maintenance-popup-icon ${isMaintenance ? "is-maintenance" : "is-update"}`}>
          {isMaintenance ? <Wrench size={26} /> : <RefreshCw size={26} />}
        </div>

        <h3 id="maintenance-popup-title" className="maintenance-popup-title">
          {isMaintenance ? "Website Under Maintenance" : "Update Ready"}
        </h3>

        <p className="maintenance-popup-message">
          {isMaintenance
            ? maintenanceMessage
            : "A newer version of EasyEvent (SANGAM) is available with the latest features and fixes."}
        </p>

        <div className="maintenance-popup-actions">
          {isMaintenance ? (
            <Button
              type="button"
              variant="primary"
              className="btn-purple-gradient w-full"
              loading={checking}
              icon={<RefreshCw size={15} />}
              onClick={() => void checkMaintenanceStatus()}
            >
              {checking ? "Checking Status..." : "Check Again"}
            </Button>
          ) : (
            <Button
              type="button"
              variant="primary"
              className="btn-purple-gradient w-full"
              icon={<RefreshCw size={15} />}
              onClick={applyUpdate}
            >
              Update Now
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={() => setDismissed(true)}
          >
            Dismiss for Now
          </Button>
        </div>
      </div>
    </div>
  );
}
