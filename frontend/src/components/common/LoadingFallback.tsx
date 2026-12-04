export function LoadingFallback({ message = "Loading SANGAM..." }: { message?: string }) {
  return (
    <div className="route-loading-wrapper" role="status" aria-live="polite" aria-busy="true">
      <div className="route-loading-card">
        <div className="route-loading-glow" aria-hidden="true" />

        <div className="route-loading-orbit-stage" aria-hidden="true">
          <div className="route-loading-orbit-outer" />
          <div className="route-loading-orbit-inner" />
          <div className="route-loading-logo-core">
            <img src="/images/sangam-logo.jpg" alt="SANGAM Logo" className="brand-logo-img" />
          </div>
        </div>

        <div className="route-loading-copy">
          <span className="route-loading-kicker">SANGAM</span>
          <div className="route-loading-status-row">
            <span className="route-loading-text">{message}</span>
            <span className="route-loading-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          </div>
        </div>

        <div className="route-loading-progress-track" aria-hidden="true">
          <div className="route-loading-progress-fill" />
        </div>
      </div>
    </div>
  );
}
