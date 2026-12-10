# EasyEvent (Bengaluru Crew Hub)

> Premium event crew staffing, operations governance, organizer collections, and UTR-verified crew payout platform tailored for Bengaluru's exhibitions, expos, conferences, and cultural galas.

[![Vite](https://img.shields.io/badge/Vite-6.4-646CFF?logo=vite)](https://vitejs.dev/)
[![React](https://img.shields.io/badge/React-19.1-61DAFB?logo=react)](https://react.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-22+-339933?logo=node.js)](https://nodejs.org/)
[![Supabase](https://img.shields.io/badge/Supabase-Database-3ECF8E?logo=supabase)](https://supabase.com/)

---

## Key Features & Architecture

1. **Responsive SaaS UI (Mobile-First 320px to 1920px+)**
   - Built with Outfit, Syne, Caveat, and Plus Jakarta Sans typography, fluid `clamp()` sizing, organic Vidhana Soudha event hero artwork, interactive 11-language strip, and adaptive 3-column/2-column/1-column dashboard previews.
   - Collapsible mobile hamburger drawer, horizontal-scroll tables, and touchscreen-friendly controls.

2. **11 Indian Languages Support**
   - Contextual UI translations in English, Hindi (`हिन्दी`), Kannada (`ಕನ್ನಡ`), Tamil (`தமிழ்`), Telugu (`తెలుగు`), Malayalam (`മലയാളം`), Marathi (`मराठी`), Bengali (`বাংলা`), Gujarati (`ગુજરાતી`), Punjabi (`ਪੰਜਾਬੀ`), and Odia (`ଓଡ଼ିଆ`) with persistent local preference and English fallback.

3. **Security, Auth & Role-Based Access Control (`/api/v1/`)**
   - Password hashing via Node `crypto.scrypt` + timing-safe comparison, HTTP-only `SameSite` session cookies, sliding-window rate limiting on auth routes, Zod request validation, HTTP security headers, and strict server-side ownership checks.
   - Supports signup (with UPI-connected 10-digit phone alert), login, password reset request/confirm, email verification, and profile updates.
   - Confidential `crew_briefing` and `checkin_code` fields are strictly omitted from public event listings and unassigned worker queries.

4. **Connected Role Consoles & Automated Financial Architecture**
   - **Integer-Paise Financial Engine & 5% Commission (`500 bps`)**: All monetary calculations run server-side in integer paise (`crewSubtotalPaise`, `platformFeePaise = round(crewSubtotalPaise * 500 / 10000)`, `collectionAmountPaise = crewSubtotalPaise + platformFeePaise`). Organizers are charged **only for confirmed crew assignments** (never unfilled, rejected, or cancelled slots), and the 5% commission is snapshotted per transaction.
   - **Worker Dashboard (`/worker`)**: Verified UPI / Bank payout destination onboarding (never synthetic `phone@upi` placeholders), individual earnings breakdown (Agreed, Funded, Pending, Eligible, Processing, Paid, Failed), per-assignment funding & payout status badges, notification feed, searchable/filterable Bengaluru shift opportunities, 7-day availability roster, on-site QR/code check-in & check-out, 4-hour cancellation window, and CSV earnings statement export.
   - **Organizer Studio (`/organizer`)**: Event creation with per-worker INR wage (`ratePerWorkerInr`), live informational budget estimate, WebP-compressed venue entrance photos, private crew briefing editor, on-site check-in code copy, staffing request dispatch with optional role-specific wage, batch crew applicant selection & confirmation, server-calculated QR collection orders, and attendance verification that triggers automated payout jobs.
   - **Admin Console (`/admin`) & Event Payments (`/admin/event-payments`)**: Event & staffing request approvals, user verification / suspension / role management, audit logs, system health diagnostics, gross commission vs. crew wage liabilities vs. provider fees vs. refunds vs. estimated net platform revenue, CSV financial export, failed payout retries, and audited manual reconciliation.
   - **Provider Adapter & Webhooks**: Clean provider interface (`backend/src/finance/providerAdapter.js`) with `TestSandboxPaymentProvider` for dev/test (blocked in production), raw-body HMAC-SHA256 webhook signature verification, replay/duplicate-event protection (`payment_webhook_events`), durable outbox (`payment_jobs`), and double-entry ledger (`financial_ledger_entries`).

---

## Local Development

### Prerequisites
- Node.js v20+ (tested on Node v22/v24)
- npm v10+

### 1. Environment Setup
```bash
cp backend/.env.example backend/.env
```
Populate `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`, and `PAYMENT_WEBHOOK_SECRET` in `backend/.env` (never commit `.env` files).

### 2. Supabase Migrations
Execute both SQL scripts in the Supabase SQL Editor (both are additive and idempotent):
1. [`backend/supabase-schema.sql`](backend/supabase-schema.sql) (core tables, wage/funding columns, indexes, RLS policies)
2. [`backend/src/payment-schema.sql`](backend/src/payment-schema.sql) (organizer payments, allocations, worker payout destinations, crew payouts, webhook deduplication, payment jobs outbox, financial ledger entries, audit logs, notifications)

### 3. Run Servers & Automated Tests
```bash
# Install dependencies
npm --prefix backend install
npm --prefix frontend install

# Run backend API, security, RBAC & payment tests
npm --prefix backend test

# Type-check & build frontend
npm --prefix frontend run build

# Start development servers
npm --prefix backend run dev
npm --prefix frontend run dev
```

---

## Deployment

- **Frontend**: Run `npm --prefix frontend run build` and serve the static SPA output (`frontend/dist`), configuring `VITE_API_URL` if hosted on a separate origin.
- **Backend (Render)**: Import via [`render.yaml`](render.yaml) (`rootDir: backend`, `startCommand: node src/server.js`) and configure production environment variables (`NODE_ENV=production`, `SESSION_COOKIE_SECURE=true`, `SESSION_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `FRONTEND_URL`, Supabase keys, OAuth secrets, `GEMINI_API_KEY`, `N8N_*`).

---

## Google/Facebook OAuth, Gemini AI & n8n Setup

> [!IMPORTANT]
> **Credential Separation**: `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` (Google OAuth), `GEMINI_API_KEY` (Google AI Studio), and `N8N_WEBHOOK_SECRET` (n8n HMAC signing) are **three separate credentials**. Never share or expose any of them in frontend `VITE_*` variables or Git commits.

1. **Google OAuth**:
   - Create an OAuth 2.0 Web Client in Google Cloud Console (`openid`, `email`, `profile`).
   - Add authorized redirect URI `<BACKEND_URL>/api/v1/auth/oauth/google/callback`.
   - Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` in `backend/.env` / Render.
2. **Facebook Login**:
   - Create a Facebook App with **Facebook Login** product enabled.
   - Add `<BACKEND_URL>/api/v1/auth/oauth/facebook/callback` under Valid OAuth Redirect URIs.
   - Set `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`, and `FACEBOOK_REDIRECT_URI`.
3. **Google Gemini AI (Google AI Studio)**:
   - Create an API key at [aistudio.google.com](https://aistudio.google.com/).
   - Set `GEMINI_API_KEY` and `GEMINI_MODEL=gemini-2.5-flash` in `backend/.env` / Render.
4. **n8n Automation**:
   - Install n8n (`npx n8n`) or use n8n Cloud and import [`n8n/easyevent-database-user-automation.json`](n8n/easyevent-database-user-automation.json).
   - Configure Webhook node & verify `X-EasyEvent-Signature` (`HMAC-SHA256` of `${timestamp}.${eventId}.${rawBody}` using `N8N_WEBHOOK_SECRET`).
   - Set `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_SECRET`, and `N8N_ENABLED=true`.
   - Supported backend events: `user.created`, `organizer.created`, `event.published`, `worker.selected`, `collection.verified`, `attendance.completed`, `payout.verified`, and `GET /api/v1/n8n/daily-summary`.
