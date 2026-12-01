export function LoadingFallback({ message = "Loading SANGAM..." }: { message?: string }) {
  return (
    <div className="route-loading-wrapper" role="status" aria-live="polite">
      <div className="route-loading-card">
        <div className="route-loading-icon-pulse" style={{ background: "#ffffff", border: "1.5px solid #D8CCF2", overflow: "hidden" }}>
          <img src="/images/sangam-logo.jpg" alt="SANGAM Logo" className="brand-logo-img" />
        </div>
        <div className="route-loading-spinner" />
        <span className="route-loading-text">{message}</span>
      </div>
    </div>
  );
}
