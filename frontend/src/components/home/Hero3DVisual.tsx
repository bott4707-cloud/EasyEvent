import { useState, useEffect, type MouseEvent } from "react";
import {
  Sparkles,
  ShieldCheck,
  CheckCircle2,
  Navigation,
  MapPin,
  TrendingUp,
  Radio,
  Clock,
  Layers,
} from "lucide-react";
import type { Event } from "../../types";
import { formatDate, formatTime, getDutyHourlyRate, parseShiftHours } from "../../data/mockData";

interface Hero3DVisualProps {
  events?: Event[];
}

export function Hero3DVisual({ events = [] }: Hero3DVisualProps) {
  const [rotate, setRotate] = useState({ x: -4, y: 6 });
  const [isHovered, setIsHovered] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);

  // Automatically cycle through live published database events cleanly
  useEffect(() => {
    if (events.length <= 1) return;
    const timer = setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % events.length);
    }, 4500);
    return () => clearInterval(timer);
  }, [events.length]);

  const currentEvent = events.length > 0 ? events[activeIdx % events.length] : null;
  const totalPositions = events.reduce((acc, e) => acc + (e.required || 0), 0);
  const filledPositions = events.reduce((acc, e) => acc + (e.assigned || 0), 0);

  const estHours = currentEvent
    ? parseShiftHours(currentEvent.time || "09:00", currentEvent.end_time || "17:00")
    : 0;
  const estRate = currentEvent ? getDutyHourlyRate(currentEvent.duty) : 0;
  const estPayout = currentEvent ? Math.round(estHours * estRate) : 0;

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setRotate({ x: -y * 16, y: x * 18 });
  };

  const handleMouseEnter = () => setIsHovered(true);

  const handleMouseLeave = () => {
    setIsHovered(false);
    setRotate({ x: -4, y: 6 });
  };

  return (
    <div
      className="hero-3d-viewport"
      onMouseMove={handleMouseMove}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      aria-label="3D Interactive Bengaluru Event Operations Stage"
    >
      {/* Ambient background glow layers */}
      <div className="hero-3d-glow-ambient" />
      <div className="hero-3d-glow-secondary" />

      {/* 3D Scene Container */}
      <div
        className={`hero-3d-scene ${isHovered ? "hovered" : "auto-float"}`}
        style={{
          transform: `perspective(1200px) rotateX(${rotate.x}deg) rotateY(${rotate.y}deg)`,
        }}
      >
        <div className="hero-3d-floor-grid" />

        {/* Central Holographic Pulsing Orb */}
        <div className="hero-3d-central-orb-wrap">
          <div className="hero-3d-central-orb">
            <div className="orb-inner-core">
              <Sparkles size={28} className="orb-core-icon" />
            </div>
            <div className="orb-orbit-ring ring-1" />
            <div className="orb-orbit-ring ring-2" />
            <div className="orb-orbit-ring ring-3" />
          </div>
        </div>

        {/* 3D Card 1: Live Bengaluru Radar synced with database events */}
        <div className="floating-3d-card card-radar animate-float-1">
          <div className="card-glass-header">
            <div className="card-badge-radar">
              <Radio size={13} className="radar-live-icon" />
              <span>LIVE OPERATIONS RADAR</span>
            </div>
            <span className="live-pulse-dot" />
          </div>

          <div className="radar-scope-circle">
            <div className="radar-sweep-beam" />
            {events.slice(0, 3).length > 0 ? (
              events.slice(0, 3).map((evt, i) => (
                <div
                  key={evt.id}
                  className={`radar-hotspot pin-${i + 1}`}
                  title={evt.venue}
                >
                  <span className="hotspot-dot" />
                  <span className="hotspot-label">
                    {evt.venue.split(" ").slice(0, 2).join(" ")}
                  </span>
                </div>
              ))
            ) : (
              <div className="radar-hotspot pin-2" title="Waiting for live organizer events">
                <span className="hotspot-dot" />
                <span className="hotspot-label">Live Sync Active</span>
              </div>
            )}
          </div>

          <div className="radar-footer-stats">
            <div className="radar-stat-item">
              <span className="stat-num">{events.length}</span>
              <span className="stat-label">Live Events</span>
            </div>
            <div className="radar-stat-divider" />
            <div className="radar-stat-item">
              <span className="stat-num">
                {filledPositions}/{totalPositions || 0}
              </span>
              <span className="stat-label">Slots Filled</span>
            </div>
          </div>
        </div>

        {/* 3D Card 2: Dynamic Shift Progression Hologram */}
        <div className="floating-3d-card card-progression animate-float-2">
          <div className="card-prog-top">
            <div className="prog-title-wrap">
              <Layers size={14} className="text-purple" />
              <span className="prog-title">
                {currentEvent ? currentEvent.title : "Bengaluru Events Network"}
              </span>
            </div>
            <span className="status-live-pill">
              {currentEvent ? formatDate(currentEvent.date) : "Live Sync"}
            </span>
          </div>

          <div className="prog-venue-line">
            <MapPin size={12} />
            <span>
              {currentEvent
                ? `${currentEvent.venue} · ${formatTime(currentEvent.time)}`
                : "Connecting to live venue database..."}
            </span>
          </div>

          <div className="prog-steps-mini-track">
            <div className="prog-node-mini done">
              <div className="node-icon-circle">&#10003;</div>
              <span>Booked</span>
            </div>
            <div className="prog-line-mini active" />
            <div className="prog-node-mini current">
              <div className="node-icon-circle pulse-violet">2</div>
              <span>Reporting</span>
            </div>
            <div className="prog-line-mini pending" />
            <div className="prog-node-mini pending">
              <div className="node-icon-circle">3</div>
              <span>Verified Payout</span>
            </div>
          </div>

          <div className="prog-nav-pill">
            <Navigation size={12} className="nav-arrow-icon" />
            <span>
              {currentEvent
                ? `${currentEvent.duty} · ${currentEvent.assigned}/${currentEvent.required} Crew Assigned`
                : "Google Maps GPS Navigation Active"}
            </span>
          </div>
        </div>

        {/* 3D Card 3: Live Duty Rate & UPI Settlement Card */}
        <div className="floating-3d-card card-payout animate-float-3">
          <div className="payout-badge-row">
            <div className="payout-verified-badge">
              <ShieldCheck size={14} />
              <span>VERIFIED UPI SETTLEMENT</span>
            </div>
            <span className="instant-settle-tag">Instant</span>
          </div>

          <div className="payout-amount-display">
            <span className="currency-symbol">&#8377;</span>
            <span className="amount-number">
              {currentEvent ? estPayout.toLocaleString("en-IN") : "—"}
            </span>
            <span className="amount-credited-label">
              {currentEvent ? "Est. Shift Payout" : "Live Duty Payouts"}
            </span>
          </div>

          <div className="payout-upi-account-info">
            <CheckCircle2 size={13} className="payout-upi-check-icon" />
            <span>
              {currentEvent
                ? `Direct to UPI-linked Mobile (${estHours}h @ ₹${estRate}/hr)`
                : "Direct settlement to registered 10-digit UPI mobile"}
            </span>
          </div>

          <div className="payout-progress-mini-bar">
            <div className="payout-bar-fill" />
          </div>
        </div>

        {/* Floating 3D Micro Chips */}
        <div className="floating-3d-chip chip-role animate-float-chip-1">
          <Sparkles size={12} className="text-purple" />
          <span>{currentEvent ? currentEvent.duty : "Verified Crew Hub"}</span>
        </div>

        <div className="floating-3d-chip chip-rating animate-float-chip-2">
          <TrendingUp size={12} className="text-purple" />
          <span>11 Indian Languages Live</span>
        </div>

        <div className="floating-3d-chip chip-lock animate-float-chip-3">
          <Clock size={12} className="text-purple" />
          <span>4h Free Cancellation Protected</span>
        </div>
      </div>
    </div>
  );
}
