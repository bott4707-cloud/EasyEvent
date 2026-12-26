import { ArrowRight, Calendar, MapPin } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { formatDate, getDutyHourlyRate, parseShiftHours } from "../data/mockData";

interface HomePageProps {
  navigate: (route: string) => void;
  openRoleModal?: (mode?: "signin" | "signup") => void;
}

export function HomePage({ navigate, openRoleModal }: HomePageProps) {
  const { currentUser, publicEvents } = useAuth();

  const totalOpenSlots = publicEvents.reduce(
    (sum, e) => sum + Math.max(0, (e.required || 0) - (e.assigned || 0)),
    0
  );

  const handleGetStarted = () => {
    if (currentUser) {
      navigate(`/${currentUser.role}`);
      return;
    }
    if (openRoleModal) {
      openRoleModal("signup");
      return;
    }
    navigate("/auth/signup");
  };

  return (
    <div className="ed-home-wrapper">
      {/* 1. Minimal Editorial Hero */}
      <section className="ed-hero" id="hero">
        <div className="ed-hero-inner">
          <div className="ed-hero-copy">
            <h1 className="ed-hero-title">
              Welcome to <span className="ed-hero-arrow" aria-hidden="true">&rarr;</span>
              <br />
              <em className="ed-hero-brand">SANGAM</em> where
              <br />
              every event runs
              <br />
              effortlessly.
            </h1>

            <p className="ed-hero-sub">
              Verified event crew, simple shift scheduling, and transparent 5% confirmed-only
              payments built for real-world events.
            </p>

            <div className="ed-hero-actions">
              <button type="button" className="ed-btn-dark" onClick={handleGetStarted}>
                {currentUser ? "Open Dashboard" : "Get Started"}
              </button>
              <a
                href="#live-events"
                className="ed-text-link"
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById("live-events")?.scrollIntoView({ behavior: "smooth" });
                }}
              >
                Explore events <ArrowRight size={15} />
              </a>
            </div>

            <div className="ed-hero-meta">
              <span>{publicEvents.length} live events</span>
              <span className="ed-meta-dot" aria-hidden="true">&middot;</span>
              <span>{totalOpenSlots} open crew slots</span>
              <span className="ed-meta-dot" aria-hidden="true">&middot;</span>
              <span>11 Indian languages</span>
            </div>
          </div>

          <div className="ed-hero-art">
            <img
              src="/images/editorial-hero.jpg"
              alt="Minimalist editorial illustration of event organizer and crew coordinating gear"
              className="ed-hero-img"
            />
          </div>
        </div>
      </section>

      {/* 2. Dynamic Live Events Band */}
      <section className="ed-events-band" id="live-events">
        <div className="ed-sheet">
          <div className="ed-section-head">
            <h2 className="ed-section-title">Live events happening now</h2>
            <p className="ed-section-sub">
              Updated in real time from verified organizers. Pick a shift or publish your own.
            </p>
          </div>

          {publicEvents.length > 0 ? (
            <div className="ed-events-grid">
              {publicEvents.slice(0, 6).map((evt) => {
                const openSlots = Math.max(0, (evt.required || 0) - (evt.assigned || 0));
                const shiftPay = evt.default_crew_rate_paise
                  ? Math.round(evt.default_crew_rate_paise / 100)
                  : Math.round(
                      getDutyHourlyRate(evt.duty) *
                        parseShiftHours(evt.time || "09:00", evt.end_time || "17:00")
                    );

                return (
                  <article key={evt.id} className="ed-event-card">
                    <div className="ed-event-top">
                      <span className="ed-event-role">{evt.duty}</span>
                      <span className="ed-event-pay">₹{shiftPay.toLocaleString("en-IN")}</span>
                    </div>
                    <h3 className="ed-event-title">{evt.title}</h3>
                    <div className="ed-event-meta">
                      <span>
                        <MapPin size={13} /> {evt.venue}
                      </span>
                      <span>
                        <Calendar size={13} /> {formatDate(evt.date)}
                      </span>
                    </div>
                    <div className="ed-event-foot">
                      <span className="ed-event-slots">{openSlots} slots open</span>
                      <button
                        type="button"
                        className="ed-text-link ed-link-sm"
                        onClick={() => navigate(currentUser ? `/${currentUser.role}` : "/auth/worker/login")}
                      >
                        Apply <ArrowRight size={13} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="ed-empty-events">
              <p>No live events are published right now.</p>
              <button type="button" className="ed-text-link" onClick={handleGetStarted}>
                Publish the first event <ArrowRight size={14} />
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 3. Simple, Logical 3-Role Overview */}
      <section className="ed-roles-section" id="features">
        <div className="ed-container">
          <div className="ed-section-head">
            <h2 className="ed-section-title">One quiet workspace for every role</h2>
            <p className="ed-section-sub">
              Clear steps from event creation to verified crew payouts.
            </p>
          </div>

          <div className="ed-roles-grid">
            <div className="ed-role-col">
              <span className="ed-role-num">01</span>
              <h3 className="ed-role-title">For Event Crew</h3>
              <p className="ed-role-desc">
                Apply to verified shifts, check in on site with a quick code, and track every
                agreed earning and payout in real time.
              </p>
              <button
                type="button"
                className="ed-text-link ed-link-sm"
                onClick={() => navigate(currentUser?.role === "worker" ? "/worker" : "/auth/worker/login")}
              >
                Crew console <ArrowRight size={13} />
              </button>
            </div>

            <div className="ed-role-col">
              <span className="ed-role-num">02</span>
              <h3 className="ed-role-title">For Organizers</h3>
              <p className="ed-role-desc">
                Set per-worker wages, draft checklists with AI, confirm selected crew together, and
                pay only a 5% fee on confirmed assignments.
              </p>
              <button
                type="button"
                className="ed-text-link ed-link-sm"
                onClick={() =>
                  navigate(currentUser?.role === "organizer" ? "/organizer" : "/auth/organizer/login")
                }
              >
                Organizer studio <ArrowRight size={13} />
              </button>
            </div>

            <div className="ed-role-col">
              <span className="ed-role-num">03</span>
              <h3 className="ed-role-title">Built for Trust</h3>
              <p className="ed-role-desc">
                Protected by AES-256-GCM field encryption, server-verified webhook settlements,
                real-time progress updates, and instant PWA alerts.
              </p>
              <button type="button" className="ed-text-link ed-link-sm" onClick={handleGetStarted}>
                Create free account <ArrowRight size={13} />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Minimal Closing CTA */}
      <section className="ed-cta-band" id="contact">
        <div className="ed-cta-inner">
          <h2 className="ed-cta-title">Ready to run your next event calmly?</h2>
          <div className="ed-cta-actions">
            <button type="button" className="ed-btn-dark" onClick={handleGetStarted}>
              {currentUser ? "Go to Dashboard" : "Get Started"}
            </button>
            {!currentUser && (
              <button
                type="button"
                className="ed-text-link"
                onClick={() => (openRoleModal ? openRoleModal("signin") : navigate("/auth/login"))}
              >
                Sign In <ArrowRight size={14} />
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
