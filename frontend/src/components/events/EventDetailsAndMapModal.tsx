import { useState, useEffect, useRef, type FormEvent } from "react";
import {
  Calendar,
  Clock,
  MapPin,
  Users,
  IndianRupee,
  Navigation,
  LocateFixed,
  Search,
  Play,
  Square,
  ArrowRight,
  ExternalLink,
  Lock,
  Phone,
  CheckCircle2,
  Camera,
  X,
  Compass,
  Route,
  Megaphone,
  AlertTriangle,
  XCircle,
  QrCode,
  Star,
} from "lucide-react";
import type { Event, Shift } from "../../types";
import {
  formatDate,
  formatTime,
  getDutyHourlyRate,
  parseShiftHours,
  getAutoShiftProgress,
  getShiftCancellationEligibility,
} from "../../data/mockData";
import {
  geocodePlace,
  calculateDrivingRoute,
  haversineKm,
  QUICK_ORIGIN_CHIPS,
  type ComputedRoute,
  type GeoPoint,
} from "../../utils/bengaluruGeo";
import { useToast } from "../../context/ToastContext";
import { Modal } from "../common/Modal";
import { Button } from "../common/Button";
import { Input } from "../common/Input";
import { Badge } from "../common/Badge";

export interface EventModalTarget {
  type: "event" | "shift";
  id: string;
  title: string;
  venue: string;
  address: string;
  date: string;
  reporting: string;
  endTime: string;
  duty: string;
  required?: number;
  assigned?: number;
  status: string;
  images?: string[];
  description?: string;
  crew_briefing?: string;
  supervisor?: string;
  isFull?: boolean;
  canApply?: boolean;
  shift?: Shift;
}

interface EventDetailsAndMapModalProps {
  target: EventModalTarget | null;
  initialTab?: "details" | "map";
  isSuspended?: boolean;
  applying?: boolean;
  isCheckingInOut?: boolean;
  onClose: () => void;
  onApply?: (eventId: string, duty: string) => void;
  onCheckInShift?: (shift: Shift) => void;
  onCheckOutShift?: (shift: Shift) => void;
  onCancelShift?: (shift: Shift) => void;
}

function parseSupervisor(rawSupervisor?: string) {
  const defaultPhone = "+91 98450 11223";
  if (!rawSupervisor) {
    return { name: "Ananya Rao (Event Organizer)", phone: defaultPhone };
  }
  const match = rawSupervisor.match(/(\+91[\s\d-]{9,14}|\b\d{10}\b)/);
  if (match) {
    const phone = match[0].trim();
    let name = rawSupervisor.replace(match[0], "").replace(/[()·,📞]/g, "").trim();
    if (!name.toLowerCase().includes("organizer")) {
      name = `${name} (Organizer)`;
    }
    return { name, phone };
  }
  let cleanName = rawSupervisor.replace(/[()·,📞]/g, "").trim();
  if (!cleanName.toLowerCase().includes("organizer")) {
    cleanName = `${cleanName} (Organizer)`;
  }
  return { name: cleanName, phone: defaultPhone };
}

export function eventToModalTarget(evt: Event): EventModalTarget {
  const required = evt.required || 1;
  const assigned = evt.assigned || 0;
  return {
    type: "event",
    id: evt.id,
    title: evt.title,
    venue: evt.venue,
    address: evt.address,
    date: evt.date,
    reporting: formatTime(evt.time),
    endTime: formatTime(evt.end_time || "17:00"),
    duty: evt.duty,
    required,
    assigned,
    status: evt.status,
    images: evt.images,
    description: evt.description,
    isFull: assigned >= required,
    canApply: true,
  };
}

export function shiftToModalTarget(
  shift: Shift,
  extras?: { images?: string[]; crew_briefing?: string }
): EventModalTarget {
  const resolvedImages =
    shift.images && shift.images.length > 0 ? shift.images : extras?.images;
  const resolvedBriefing = shift.crew_briefing || extras?.crew_briefing;
  return {
    type: "shift",
    id: shift.id,
    title: shift.title,
    venue: shift.venue,
    address: shift.address,
    date: shift.date,
    reporting: formatTime(shift.reporting),
    endTime: formatTime(shift.endTime || shift.end_time || "05:00 PM"),
    duty: shift.duty,
    status: shift.status,
    images: resolvedImages,
    crew_briefing: resolvedBriefing,
    supervisor: shift.supervisor,
    canApply: false,
    shift,
  };
}

// Web Mercator projection helpers to overlay OSRM route accurately on OSM Slippy Map tiles
function lngToTileX(lng: number, zoom: number) {
  return ((lng + 180) / 360) * Math.pow(2, zoom);
}

function latToTileY(lat: number, zoom: number) {
  const rad = (lat * Math.PI) / 180;
  return (
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
    Math.pow(2, zoom)
  );
}

function pickZoomForBounds(points: [number, number][]) {
  if (points.length < 2) return 13;
  let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
  for (const [lat, lng] of points) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  const span = Math.max(maxLat - minLat, maxLng - minLng);
  if (span > 0.25) return 11;
  if (span > 0.12) return 12;
  if (span > 0.05) return 13;
  return 14;
}

export function EventDetailsAndMapModal({
  target,
  initialTab = "details",
  isSuspended = false,
  applying = false,
  isCheckingInOut = false,
  onClose,
  onApply,
  onCheckInShift,
  onCheckOutShift,
  onCancelShift,
}: EventDetailsAndMapModalProps) {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<"details" | "map">(initialTab);
  const [failedImages, setFailedImages] = useState<Record<number, boolean>>({});

  // Route & Navigation states
  const [manualOrigin, setManualOrigin] = useState("");
  const [originMode, setOriginMode] = useState<"manual" | "live">("manual");
  const [searchingRoute, setSearchingRoute] = useState(false);
  const [routeData, setRouteData] = useState<ComputedRoute | null>(null);
  const [destCoords, setDestCoords] = useState<GeoPoint | null>(null);

  // "Start Popup" notification shown after user searches a route
  const [showStartPopup, setShowStartPopup] = useState(false);

  // Active live navigation states
  const [isNavigating, setIsNavigating] = useState(false);
  const [navElapsedSec, setNavElapsedSec] = useState(0);
  const [livePos, setLivePos] = useState<{ lat: number; lng: number } | null>(null);
  const watchIdRef = useRef<number | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, target?.id]);

  // Reset route when target changes & pre-resolve destination coordinates for instant preview
  useEffect(() => {
    setRouteData(null);
    setShowStartPopup(false);
    setIsNavigating(false);
    setNavElapsedSec(0);
    setLivePos(null);
    setFailedImages({});
    setManualOrigin("");

    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }

    if (target) {
      geocodePlace(`${target.venue}, ${target.address}`)
        .then(setDestCoords)
        .catch(() => { });
    }
  }, [target?.id]);

  // Clean up GPS watcher on unmount
  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  // Live navigation progress timer & geolocation watch
  useEffect(() => {
    if (!isNavigating || !routeData) return;

    const timer = setInterval(() => {
      setNavElapsedSec((prev) => prev + 1);
    }, 1000);

    if (originMode === "live" && navigator.geolocation) {
      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          setLivePos({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        },
        () => { },
        { enableHighAccuracy: true, maximumAge: 5000 }
      );
    }

    return () => {
      clearInterval(timer);
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [isNavigating, routeData, originMode]);

  if (!target) return null;

  const hours = parseShiftHours(target.reporting, target.endTime);
  const rate = getDutyHourlyRate(target.duty);
  const estPayout = Math.round(hours * rate);
  const activeShift = target.shift;
  const autoProgress = activeShift ? getAutoShiftProgress(activeShift) : null;
  const cancellationInfo = activeShift
    ? getShiftCancellationEligibility(activeShift.date, activeShift.reporting)
    : null;
  const sup = target.type === "shift" ? parseSupervisor(target.supervisor) : null;
  const cleanSupPhone = sup ? sup.phone.replace(/[\s-]/g, "") : "";
  const images =
    target.images && target.images.length > 0
      ? target.images
      : ["https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?w=800&auto=format&fit=crop&q=80"];

  const executeRouteSearch = async (originPoint: GeoPoint, mode: "manual" | "live") => {
    setSearchingRoute(true);
    setIsNavigating(false);
    setNavElapsedSec(0);
    setOriginMode(mode);

    try {
      const destination =
        destCoords || (await geocodePlace(`${target.venue}, ${target.address}`));
      setDestCoords(destination);

      const computed = await calculateDrivingRoute(originPoint, destination);
      setRouteData(computed);
      setShowStartPopup(true);
      showToast(
        `Route calculated: ${computed.distanceKm} km (~${computed.durationMinutes} mins)`,
        "info"
      );
    } catch {
      showToast("Could not compute route. Try entering a Bengaluru locality.", "error");
    } finally {
      setSearchingRoute(false);
    }
  };

  const handleManualSearch = async (e?: FormEvent, presetOrigin?: string) => {
    if (e) e.preventDefault();
    const query = (presetOrigin ?? manualOrigin).trim();
    if (!query) {
      showToast("Enter your starting location or tap Use Live Location.", "error");
      return;
    }
    if (presetOrigin) setManualOrigin(presetOrigin);
    setSearchingRoute(true);
    const originPoint = await geocodePlace(query);
    await executeRouteSearch(originPoint, "manual");
  };

  const handleUseLiveLocation = () => {
    if (!navigator.geolocation) {
      showToast("Geolocation is not supported by your browser. Enter start area manually.", "error");
      return;
    }
    setSearchingRoute(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const pt: GeoPoint = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          label: "Your Live GPS Location",
        };
        setManualOrigin("My Live Location (GPS)");
        setLivePos({ lat: pt.lat, lng: pt.lng });
        await executeRouteSearch(pt, "live");
      },
      (err) => {
        setSearchingRoute(false);
        showToast(
          err.code === 1
            ? "Location permission denied. Please type your starting location manually."
            : "Could not read GPS signal. Enter starting location manually.",
          "error"
        );
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleStartNavigation = () => {
    if (!routeData) return;
    setShowStartPopup(false);
    setIsNavigating(true);
    setNavElapsedSec(0);
    showToast(
      `Navigation started! ${routeData.distanceKm} km · Est. ${routeData.durationMinutes} mins to ${target.venue}.`,
      "success"
    );
  };

  const handleStopNavigation = () => {
    setIsNavigating(false);
    showToast("Route navigation stopped.", "info");
  };

  // Compute real-time remaining distance & time during active navigation
  const totalSec = routeData ? Math.max(60, routeData.durationMinutes * 60) : 1;
  let progressRatio = isNavigating ? Math.min(0.95, navElapsedSec / totalSec) : 0;
  let remainingKm = routeData ? routeData.distanceKm : 0;

  if (routeData && isNavigating) {
    if (originMode === "live" && livePos) {
      const gpsDist = Math.round(haversineKm(livePos, routeData.destination) * 1.25 * 10) / 10;
      remainingKm = Math.min(routeData.distanceKm, Math.max(0.1, gpsDist));
      progressRatio = Math.max(
        0,
        Math.min(1, 1 - remainingKm / Math.max(0.5, routeData.distanceKm))
      );
    } else {
      remainingKm = Math.max(0, Math.round(routeData.distanceKm * (1 - progressRatio) * 10) / 10);
    }
  }

  const remainingMinutes = routeData
    ? Math.max(1, Math.round(routeData.durationMinutes * (1 - progressRatio)))
    : 0;
  const etaTimeStr = new Date(Date.now() + remainingMinutes * 60 * 1000).toLocaleTimeString(
    "en-IN",
    { hour: "2-digit", minute: "2-digit" }
  );

  // Current active step based on progress
  const activeStepIdx =
    routeData && routeData.steps.length > 0
      ? Math.min(
        routeData.steps.length - 1,
        Math.floor(progressRatio * routeData.steps.length)
      )
      : 0;

  // Map tile & polyline geometry calculation (560x280 SVG viewport)
  const MAP_W = 600;
  const MAP_H = 300;
  const TILE_SIZE = 256;

  const renderInteractiveMap = () => {
    const centerPoint: GeoPoint = routeData
      ? {
        lat: (routeData.origin.lat + routeData.destination.lat) / 2,
        lng: (routeData.origin.lng + routeData.destination.lng) / 2,
        label: "Route Center",
      }
      : destCoords || { lat: 12.9716, lng: 77.5946, label: target.venue };

    const zoom = routeData ? pickZoomForBounds(routeData.polyline) : 13;
    const centerTileX = lngToTileX(centerPoint.lng, zoom);
    const centerTileY = latToTileY(centerPoint.lat, zoom);

    const project = (lat: number, lng: number) => {
      const tx = lngToTileX(lng, zoom);
      const ty = latToTileY(lat, zoom);
      return {
        x: MAP_W / 2 + (tx - centerTileX) * TILE_SIZE,
        y: MAP_H / 2 + (ty - centerTileY) * TILE_SIZE,
      };
    };

    const tileCols = [-1, 0, 1, 2];
    const tileRows = [-1, 0, 1];
    const baseTileX = Math.floor(centerTileX);
    const baseTileY = Math.floor(centerTileY);

    const svgPoints = routeData
      ? routeData.polyline
        .map(([lat, lng]) => {
          const p = project(lat, lng);
          return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        })
        .join(" ")
      : "";

    const origScreen = routeData
      ? project(routeData.origin.lat, routeData.origin.lng)
      : null;
    const destScreen = routeData
      ? project(routeData.destination.lat, routeData.destination.lng)
      : destCoords
        ? project(destCoords.lat, destCoords.lng)
        : null;

    // Moving live marker along route when navigating
    let liveScreen = origScreen;
    if (routeData && isNavigating) {
      if (originMode === "live" && livePos) {
        liveScreen = project(livePos.lat, livePos.lng);
      } else if (routeData.polyline.length > 1) {
        const idx = Math.min(
          routeData.polyline.length - 1,
          Math.floor(progressRatio * (routeData.polyline.length - 1))
        );
        const [mLat, mLng] = routeData.polyline[idx];
        liveScreen = project(mLat, mLng);
      }
    }

    return (
      <div className="route-map-canvas-box">
        {/* Background OpenStreetMap Slippy Tiles */}
        <div className="osm-tiles-layer" aria-hidden="true">
          {tileRows.map((dy) =>
            tileCols.map((dx) => {
              const x = baseTileX + dx;
              const y = baseTileY + dy;
              const left = MAP_W / 2 + (x - centerTileX) * TILE_SIZE;
              const top = MAP_H / 2 + (y - centerTileY) * TILE_SIZE;
              return (
                <img
                  key={`${zoom}-${x}-${y}`}
                  src={`https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`}
                  alt=""
                  width={TILE_SIZE}
                  height={TILE_SIZE}
                  loading="lazy"
                  decoding="async"
                  style={{
                    position: "absolute",
                    left: `${(left / MAP_W) * 100}%`,
                    top: `${(top / MAP_H) * 100}%`,
                    width: `${(TILE_SIZE / MAP_W) * 100}%`,
                    height: `${(TILE_SIZE / MAP_H) * 100}%`,
                    pointerEvents: "none",
                    opacity: 0.9,
                  }}
                />
              );
            })
          )}
        </div>

        {/* SVG Route Polyline & Pins Overlay */}
        <svg
          viewBox={`0 0 ${MAP_W} ${MAP_H}`}
          className="route-svg-overlay"
          preserveAspectRatio="xMidYMid slice"
        >
          {svgPoints && (
            <>
              <polyline
                points={svgPoints}
                fill="none"
                stroke="#ffffff"
                strokeWidth="7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polyline
                points={svgPoints}
                fill="none"
                stroke="#5141C9"
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          )}

          {origScreen && (
            <g transform={`translate(${origScreen.x}, ${origScreen.y})`}>
              <circle r="8" fill="#059669" stroke="#ffffff" strokeWidth="2.5" />
              <text
                x="12"
                y="4"
                fill="#282235"
                fontSize="11"
                fontWeight="800"
                paintOrder="stroke"
                stroke="#ffffff"
                strokeWidth="3"
              >
                Start
              </text>
            </g>
          )}

          {destScreen && (
            <g transform={`translate(${destScreen.x}, ${destScreen.y})`}>
              <circle r="10" fill="#7954B8" stroke="#ffffff" strokeWidth="3" />
              <circle r="4" fill="#ffffff" />
              <text
                x="13"
                y="4"
                fill="#282235"
                fontSize="11.5"
                fontWeight="800"
                paintOrder="stroke"
                stroke="#ffffff"
                strokeWidth="3"
              >
                {target.venue}
              </text>
            </g>
          )}

          {isNavigating && liveScreen && (
            <g transform={`translate(${liveScreen.x}, ${liveScreen.y})`}>
              <circle r="13" fill="rgba(81, 65, 201, 0.28)" />
              <circle r="6.5" fill="#5141C9" stroke="#ffffff" strokeWidth="2" />
            </g>
          )}
        </svg>

        <div className="map-attribution-tag">
          Map &copy; OpenStreetMap &middot; OSRM Routing
        </div>
      </div>
    );
  };

  const externalGmapsUrl = routeData
    ? `https://www.google.com/maps/dir/?api=1&origin=${routeData.origin.lat},${routeData.origin.lng}&destination=${routeData.destination.lat},${routeData.destination.lng}&travelmode=driving`
    : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
      `${target.venue}, ${target.address}`
    )}`;

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={target.title}
      description={`${target.venue} · ${target.address}`}
      maxWidth="xl"
    >
      <div className="event-details-modal-root">
        {/* View Switch Tabs: Full Event Details vs Interactive Route Map */}
        <div className="event-modal-tabs">
          <button
            type="button"
            className={`event-modal-tab-btn ${activeTab === "details" ? "active" : ""}`}
            onClick={() => setActiveTab("details")}
          >
            <Users size={15} />
            <span>Full Event Details</span>
          </button>
          <button
            type="button"
            className={`event-modal-tab-btn ${activeTab === "map" ? "active" : ""}`}
            onClick={() => setActiveTab("map")}
          >
            <Route size={15} />
            <span>Route Map &amp; Live Navigation</span>
          </button>
        </div>

        {/* ============================================================ */}
        {/* TAB 1: FULL EVENT DETAILS                                    */}
        {/* ============================================================ */}
        {activeTab === "details" && (
          <div className="event-details-body">
            {/* Venue Photo Gallery */}
            <div className={`event-modal-gallery ${images.length > 1 ? "dual" : "single"}`}>
              {images.slice(0, 2).map((src, idx) =>
                failedImages[idx] ? (
                  <div key={idx} className="event-modal-photo-fallback">
                    <Camera size={24} />
                    <span>{target.venue}</span>
                  </div>
                ) : (
                  <div key={idx} className="event-modal-photo-wrap">
                    <img
                      src={src}
                      alt={`${target.venue} view ${idx + 1}`}
                      onError={() => setFailedImages((prev) => ({ ...prev, [idx]: true }))}
                    />
                  </div>
                )
              )}
            </div>

            {/* Key Badges Row */}
            <div className="event-modal-badges">
              <span className="shift-duty-pill">{target.duty}</span>
              <Badge status={(autoProgress ? autoProgress.effectiveStatus : target.status) as any} />
              <span className="event-payout-rate-badge">
                <IndianRupee size={13} /> Est. ₹{estPayout.toLocaleString("en-IN")} ({hours}h @ ₹{rate}/hr)
              </span>
              {activeShift?.rating && (
                <span className="payout-status-chip">
                  <Star size={12} fill="#f59e0b" color="#f59e0b" /> Rated {activeShift.rating}/5
                </span>
              )}
            </div>

            {/* Live Shift Progression Stepper (Shown inside opened modal for assigned shifts) */}
            {autoProgress && (
              <div className="shift-realtime-stepper">
                <div className="stepper-header-meta">
                  <span className="stepper-title-text">
                    <span className="pulse-indicator-dot" /> Live Shift Progression
                  </span>
                  <span className="stepper-time-status">{autoProgress.statusBadgeText}</span>
                </div>

                {autoProgress.isCancelled ? (
                  <div className="stepper-alert-bar cancelled">
                    <XCircle size={15} />
                    <span>This shift booking was cancelled. The slot has been returned to the event crew pool.</span>
                  </div>
                ) : autoProgress.isDidNotAttend ? (
                  <div className="stepper-alert-bar noshow">
                    <AlertTriangle size={15} />
                    <span>Organizer marked as 'Did Not Attend'. Shift payout delayed under disciplinary review.</span>
                  </div>
                ) : (
                  <div className="stepper-steps-track">
                    {autoProgress.steps.map((step, idx) => (
                      <div
                        key={step.key}
                        className={`stepper-node ${step.isDone ? "done" : step.isCurrent ? "current" : "upcoming"}`}
                      >
                        <div className="stepper-node-marker">
                          {step.isDone ? <CheckCircle2 size={13} /> : <span>{idx + 1}</span>}
                        </div>
                        <div className="stepper-node-text">
                          <span className="node-label">{step.label}</span>
                          <span className="node-desc">{step.desc}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Complete Structured Metadata Grid */}
            <div className="event-modal-info-grid">
              <div className="info-box-tile">
                <span className="info-tile-label">
                  <Calendar size={13} /> Event Date
                </span>
                <strong className="info-tile-val">{formatDate(target.date)}</strong>
              </div>

              <div className="info-box-tile">
                <span className="info-tile-label">
                  <Clock size={13} /> Shift Timing
                </span>
                <strong className="info-tile-val">
                  {target.reporting} – {target.endTime} ({hours} hrs)
                </strong>
              </div>

              <div className="info-box-tile">
                <span className="info-tile-label">
                  <MapPin size={13} /> Venue &amp; Full Address
                </span>
                <strong className="info-tile-val">{target.venue}</strong>
                <span className="info-tile-sub">{target.address}</span>
              </div>

              {sup ? (
                <div className="info-box-tile">
                  <span className="info-tile-label">
                    <Phone size={13} /> Supervisor (Event Organizer)
                  </span>
                  <strong className="info-tile-val">{sup.name}</strong>
                  <a
                    href={`tel:${cleanSupPhone}`}
                    className="supervisor-phone-pill"
                    style={{ marginTop: 4, width: "fit-content" }}
                    title={`Call Supervisor ${sup.name}`}
                  >
                    <Phone size={13} />
                    <span>{sup.phone}</span>
                  </a>
                </div>
              ) : target.required !== undefined ? (
                <div className="info-box-tile">
                  <span className="info-tile-label">
                    <Users size={13} /> Live Staffing Status
                  </span>
                  <strong className="info-tile-val">
                    {target.assigned || 0} / {target.required} Crew Assigned
                  </strong>
                  <span className="info-tile-sub">
                    {target.isFull
                      ? "All slots filled"
                      : `${Math.max(0, target.required - (target.assigned || 0))} vacancies open`}
                  </span>
                </div>
              ) : null}
            </div>

            {target.description && (
              <div className="event-modal-description-box">
                <h4>Event Overview</h4>
                <p>{target.description}</p>
              </div>
            )}

            {target.crew_briefing ? (
              <div className="crew-private-briefing-box">
                <div className="briefing-box-header">
                  <span className="briefing-title-group">
                    <Megaphone size={15} /> Organizer's Private Briefing
                  </span>
                  <span className="briefing-lock-badge">
                    <Lock size={10} style={{ marginRight: 3 }} /> ATTENDING CREW ONLY
                  </span>
                </div>
                <p className="briefing-text-content">{target.crew_briefing}</p>
                <span className="briefing-footer-note">
                  🔒 Confidential on-site instructions from event organizer for attending crew members only.
                </span>
              </div>
            ) : target.type === "event" ? (
              <div className="briefing-locked-preview">
                <Lock size={14} className="text-amber" />
                <span>
                  Confidential gate passes &amp; supervisor contact unlock automatically once you book this shift.
                </span>
              </div>
            ) : null}

            {/* Modal Actions Footer */}
            <div className="modal-actions-row" style={{ flexWrap: "wrap" }}>
              {activeShift && autoProgress && !autoProgress.isCancelled && !autoProgress.isDidNotAttend && (
                <>
                  {!activeShift.checkinAt && onCheckInShift ? (
                    <Button
                      variant="primary"
                      icon={<QrCode size={15} />}
                      onClick={() => onCheckInShift(activeShift)}
                    >
                      On-Site Check In
                    </Button>
                  ) : !activeShift.checkoutAt && onCheckOutShift ? (
                    <Button
                      variant="outline"
                      loading={isCheckingInOut}
                      icon={<CheckCircle2 size={15} className="text-emerald" />}
                      onClick={() => onCheckOutShift(activeShift)}
                    >
                      Check Out ({new Date(activeShift.checkinAt!).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })})
                    </Button>
                  ) : activeShift.checkoutAt ? (
                    <span className="payout-status-chip">
                      <CheckCircle2 size={12} /> Timesheet Logged
                    </span>
                  ) : null}
                </>
              )}

              {activeShift && autoProgress?.isUpcomingBooked && cancellationInfo && (
                cancellationInfo.canCancel && onCancelShift ? (
                  <Button
                    variant="outline"
                    className="btn-cancel-shift"
                    icon={<XCircle size={15} />}
                    onClick={() => onCancelShift(activeShift)}
                  >
                    Cancel Shift
                  </Button>
                ) : (
                  <span className="cancellation-locked-pill" title="Cancellations are locked within 4 hours of reporting time.">
                    <Lock size={12} /> Cancellation Locked (&lt; 4h)
                  </span>
                )
              )}

              <Button
                variant="outline"
                icon={<Navigation size={15} />}
                onClick={() => setActiveTab("map")}
              >
                Map &amp; Route to Venue
              </Button>

              {target.canApply && onApply && (
                <Button
                  variant="primary"
                  disabled={target.isFull || isSuspended}
                  loading={applying}
                  icon={<ArrowRight size={15} />}
                  onClick={() => onApply(target.id, target.duty)}
                >
                  {isSuspended
                    ? "Account Suspended"
                    : target.isFull
                      ? "Members Full"
                      : "Apply for Shift"}
                </Button>
              )}
            </div>

            {activeShift && autoProgress?.isUpcomingBooked && cancellationInfo?.canCancel && (
              <div className="shift-cancellation-notice-line">
                ⏱️ Free cancellation available until 4 hours before reporting ({cancellationInfo.hoursRemaining.toFixed(1)} hours left)
              </div>
            )}
          </div>
        )}

        {/* ============================================================ */}
        {/* TAB 2: INTERACTIVE ROUTE MAP & LIVE NAVIGATION               */}
        {/* ============================================================ */}
        {activeTab === "map" && (
          <div className="event-route-map-panel">
            {/* Origin Controls: Live Location OR Manual Search */}
            <form onSubmit={(e) => void handleManualSearch(e)} className="route-search-bar-form">
              <div className="route-inputs-row">
                <Input
                  placeholder="Enter starting location (e.g. Majestic, Indiranagar)..."
                  icon={<MapPin size={15} />}
                  value={manualOrigin}
                  onChange={(e) => setManualOrigin(e.target.value)}
                />
                <Button
                  type="submit"
                  variant="primary"
                  loading={searchingRoute}
                  icon={<Search size={15} />}
                >
                  Search Route
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  loading={searchingRoute}
                  icon={<LocateFixed size={15} />}
                  onClick={handleUseLiveLocation}
                >
                  Use Live Location
                </Button>
              </div>

              <div className="quick-origin-chips-row">
                <span className="quick-chip-lbl">Quick Start:</span>
                {QUICK_ORIGIN_CHIPS.map((area) => (
                  <button
                    key={area}
                    type="button"
                    className="preset-chip-btn"
                    onClick={() => void handleManualSearch(undefined, area)}
                  >
                    {area.replace(", Bengaluru", "")}
                  </button>
                ))}
              </div>
            </form>

            {/* "Start Popup" Notification Banner (shown immediately after search!) */}
            {routeData && showStartPopup && !isNavigating && (
              <div className="route-start-popup-banner" role="alert">
                <div className="start-popup-info">
                  <div className="start-popup-icon">
                    <Compass size={22} />
                  </div>
                  <div>
                    <h4 className="start-popup-title">
                      Route Ready to {target.venue}
                    </h4>
                    <div className="start-popup-metrics">
                      <span className="metric-pill">
                        Distance: <strong>{routeData.distanceKm} km</strong>
                      </span>
                      <span className="metric-pill">
                        Estimated Time: <strong>{routeData.durationMinutes} mins</strong>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="start-popup-actions">
                  <Button
                    type="button"
                    variant="primary"
                    className="btn-purple-gradient"
                    icon={<Play size={15} />}
                    onClick={handleStartNavigation}
                  >
                    Start Navigation
                  </Button>
                  <button
                    type="button"
                    className="modal-close-btn"
                    onClick={() => setShowStartPopup(false)}
                    aria-label="Dismiss start popup"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>
            )}

            {/* Active Live Navigation HUD */}
            {routeData && isNavigating && (
              <div className="active-navigation-hud">
                <div className="nav-hud-top">
                  <div className="nav-hud-live-badge">
                    <span className="live-pulse-dot" />
                    <span>LIVE NAVIGATION ACTIVE</span>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    icon={<Square size={13} />}
                    onClick={handleStopNavigation}
                  >
                    Stop
                  </Button>
                </div>

                <div className="nav-hud-metrics-grid">
                  <div className="hud-metric-card">
                    <span className="hud-lbl">Remaining Distance</span>
                    <strong className="hud-val">{remainingKm} km</strong>
                  </div>
                  <div className="hud-metric-card">
                    <span className="hud-lbl">Estimated Time Left</span>
                    <strong className="hud-val">{remainingMinutes} mins</strong>
                  </div>
                  <div className="hud-metric-card">
                    <span className="hud-lbl">Expected Arrival</span>
                    <strong className="hud-val">{etaTimeStr}</strong>
                  </div>
                </div>

                <div className="nav-next-turn-box">
                  <Navigation size={16} className="text-purple" />
                  <span>
                    <strong>Next:</strong> {routeData.steps[activeStepIdx]?.instruction}
                  </span>
                </div>
              </div>
            )}

            {/* Interactive Route Map */}
            {renderInteractiveMap()}

            {/* Route Summary & Turn-by-Turn Steps */}
            {routeData ? (
              <div className="route-summary-footer-box">
                <div className="route-summary-stats-line">
                  <CheckCircle2 size={15} className="text-emerald" />
                  <span>
                    From <strong>{routeData.origin.label}</strong> &rarr;{" "}
                    <strong>{target.venue}</strong> ({routeData.distanceKm} km &middot;{" "}
                    {routeData.durationMinutes} mins)
                  </span>
                </div>

                <div className="route-steps-mini-list">
                  {routeData.steps.slice(0, 6).map((st, idx) => (
                    <div key={idx} className="route-step-row">
                      <span className="step-num-dot">{idx + 1}</span>
                      <span className="step-instr">{st.instruction}</span>
                      {st.distanceMeters > 0 && (
                        <span className="step-dist">
                          {st.distanceMeters >= 1000
                            ? `${(st.distanceMeters / 1000).toFixed(1)} km`
                            : `${st.distanceMeters} m`}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="muted-text" style={{ fontSize: "0.84rem", textAlign: "center" }}>
                Enter your starting area above or tap <strong>Use Live Location</strong> to display the driving route, exact distance, travel time, and Start popup.
              </p>
            )}

            <div className="modal-actions-row">
              {routeData && !isNavigating && !showStartPopup && (
                <Button
                  variant="primary"
                  icon={<Play size={15} />}
                  onClick={handleStartNavigation}
                >
                  Start Navigation ({routeData.distanceKm} km &middot; {routeData.durationMinutes} mins)
                </Button>
              )}
              <a
                href={externalGmapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-outline btn-sm"
              >
                <Navigation size={14} />
                <span>Open Turn-by-Turn in Google Maps</span>
                <ExternalLink size={12} />
              </a>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
