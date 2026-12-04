-- ==============================================================================
-- EASYEVENT Supabase Database Schema (Production v2)
-- Copy and run this script in your Supabase SQL Editor:
-- https://supabase.com/dashboard/project/_/sql
-- ==============================================================================

create extension if not exists "uuid-ossp";

-- 1. Users Table
create table if not exists public.users (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  email text not null unique,
  phone text,
  role text not null check (role in ('worker', 'organizer', 'admin')),
  password_hash text not null,
  password_salt text not null,
  available boolean not null default false,
  available_dates jsonb not null default '[]'::jsonb,
  verified boolean not null default false,
  email_verified boolean not null default false,
  preferred_language text not null default 'en',
  avatar_url text,
  warnings integer not null default 0,
  warning_reason text,
  suspended_until timestamptz,
  created_at timestamptz not null default now()
);

-- Ensure columns exist if upgrading an existing table
alter table public.users add column if not exists phone text;
alter table public.users add column if not exists verified boolean not null default false;
alter table public.users add column if not exists email_verified boolean not null default false;
alter table public.users add column if not exists preferred_language text not null default 'en';
alter table public.users add column if not exists avatar_url text;
alter table public.users add column if not exists warnings integer not null default 0;
alter table public.users add column if not exists warning_reason text;
alter table public.users add column if not exists suspended_until timestamptz;

-- 2. Events Table
create table if not exists public.events (
  id text primary key default gen_random_uuid()::text,
  title text not null,
  venue text not null,
  address text not null,
  date text not null,
  time text not null,
  end_time text not null default '18:00',
  duty text not null,
  required integer not null check (required between 1 and 5000),
  assigned integer not null default 0 check (assigned >= 0),
  status text not null default 'Pending approval' check (status in ('Pending approval', 'Published', 'Rejected')),
  owner_id text references public.users(id) on delete set null,
  checkin_code text,
  images jsonb not null default '[]'::jsonb,
  crew_briefing text not null default '',
  description text not null default '',
  created_at timestamptz not null default now()
);

alter table public.events add column if not exists end_time text not null default '18:00';
alter table public.events add column if not exists checkin_code text;
alter table public.events add column if not exists images jsonb not null default '[]'::jsonb;
alter table public.events add column if not exists crew_briefing text not null default '';
alter table public.events add column if not exists description text not null default '';

-- 3. Staffing Requests Table
create table if not exists public.staffing_requests (
  id text primary key default gen_random_uuid()::text,
  event_id text not null references public.events(id) on delete cascade,
  organizer_id text not null references public.users(id) on delete cascade,
  quantity integer not null check (quantity between 1 and 500),
  duty text not null,
  status text not null default 'Pending' check (status in ('Pending', 'Approved', 'Rejected', 'Cancelled')),
  created_at text not null default to_char(now(), 'YYYY-MM-DD')
);

-- 4. Shifts Table
create table if not exists public.shifts (
  id text primary key default gen_random_uuid()::text,
  worker_id text references public.users(id) on delete set null,
  event_id text references public.events(id) on delete cascade,
  title text not null,
  venue text not null,
  address text not null,
  date text not null,
  reporting text not null,
  end_time text not null,
  duty text not null,
  supervisor text not null,
  status text not null default 'Assigned' check (status in ('Assigned', 'Accepted', 'Reporting', 'Completed', 'Cancelled', 'Did Not Attend')),
  images jsonb not null default '[]'::jsonb,
  crew_briefing text not null default '',
  attended boolean,
  payment_delayed boolean not null default false,
  payout_status text not null default 'Expected',
  checkin_at timestamptz,
  checkout_at timestamptz,
  cancelled_at timestamptz,
  rating integer check (rating between 1 and 5),
  feedback text,
  created_at timestamptz not null default now()
);

alter table public.shifts add column if not exists images jsonb not null default '[]'::jsonb;
alter table public.shifts add column if not exists crew_briefing text not null default '';
alter table public.shifts add column if not exists attended boolean;
alter table public.shifts add column if not exists payment_delayed boolean not null default false;
alter table public.shifts add column if not exists payout_status text not null default 'Expected';
alter table public.shifts add column if not exists checkin_at timestamptz;
alter table public.shifts add column if not exists checkout_at timestamptz;
alter table public.shifts add column if not exists cancelled_at timestamptz;
alter table public.shifts add column if not exists rating integer;
alter table public.shifts add column if not exists feedback text;

-- 5. Sessions Table
create table if not exists public.sessions (
  token_hash text primary key,
  user_id text not null references public.users(id) on delete cascade,
  expires_at bigint not null
);

-- 6. High-Performance Indexes & Anti-Duplicate Constraints
create index if not exists idx_users_email on public.users(email);
create unique index if not exists uq_users_email_normalized on public.users (lower(trim(email)));
create unique index if not exists uq_users_phone_normalized on public.users (right(regexp_replace(phone, '\D', '', 'g'), 10)) where phone is not null and length(regexp_replace(phone, '\D', '', 'g')) >= 10;
create index if not exists idx_users_role on public.users(role);
create index if not exists idx_events_owner on public.events(owner_id);
create index if not exists idx_events_status_date on public.events(status, date);
create unique index if not exists uq_events_identity on public.events (coalesce(owner_id, '__public__'), lower(trim(title)), lower(trim(venue)), trim(date), trim(time));
create index if not exists idx_requests_organizer on public.staffing_requests(organizer_id);
create index if not exists idx_requests_status on public.staffing_requests(status);
create unique index if not exists uq_staffing_requests_pending on public.staffing_requests (event_id, organizer_id, lower(trim(duty))) where status = 'Pending';
create index if not exists idx_shifts_worker on public.shifts(worker_id);
create index if not exists idx_shifts_event on public.shifts(event_id);
create index if not exists idx_shifts_status on public.shifts(status);
create unique index if not exists uq_shifts_active_worker_event on public.shifts (worker_id, event_id) where status <> 'Cancelled' and worker_id is not null and event_id is not null;
create index if not exists idx_sessions_expiry on public.sessions(expires_at);

-- 6b. Financial Collections, Crew Payouts & Notifications Tables
create table if not exists public.organizer_payments (
  id text primary key default gen_random_uuid()::text,
  organizer_id text not null references public.users(id) on delete restrict,
  event_id text not null references public.events(id) on delete restrict,
  provider_transaction_id text not null unique,
  provider_reference_id text,
  amount integer not null check (amount > 0),
  amount_paise bigint generated always as (amount::bigint * 100) stored,
  currency text not null default 'INR',
  payment_method text not null default 'UPI_QR' check (payment_method in ('UPI_QR', 'UPI', 'NETBANKING', 'CARD', 'BANK_TRANSFER')),
  qr_payload text,
  status text not null default 'INITIATED' check (status in ('INITIATED', 'PENDING', 'VERIFIED', 'FAILED', 'CANCELLED', 'REFUNDED')),
  metadata jsonb default '{}'::jsonb,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.crew_payouts (
  id text primary key default gen_random_uuid()::text,
  crew_user_id text not null references public.users(id) on delete restrict,
  event_id text not null references public.events(id) on delete restrict,
  registration_id text not null references public.shifts(id) on delete restrict,
  amount integer not null check (amount > 0),
  amount_paise bigint generated always as (amount::bigint * 100) stored,
  currency text not null default 'INR',
  payment_method text not null default 'UPI' check (payment_method in ('UPI', 'BANK_TRANSFER', 'CASH_CONFIRMED')),
  upi_id text,
  provider_transaction_id text unique,
  payment_reference text,
  status text not null default 'PENDING' check (status in ('NOT_ELIGIBLE', 'PENDING', 'PROCESSING', 'PAID', 'FAILED', 'REVERSED')),
  confirmed_by_admin_id text references public.users(id) on delete set null,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_crew_payout_registration unique (registration_id)
);

create table if not exists public.payment_audit_logs (
  id text primary key default gen_random_uuid()::text,
  transaction_type text not null check (transaction_type in ('ORGANIZER_COLLECTION', 'CREW_PAYOUT')),
  transaction_id text not null,
  previous_status text,
  new_status text not null,
  changed_by text references public.users(id) on delete set null,
  change_source text not null default 'API' check (change_source in ('API', 'WEBHOOK', 'MANUAL_ADMIN', 'RECONCILIATION', 'SYSTEM')),
  metadata jsonb default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.payment_notifications (
  id text primary key default gen_random_uuid()::text,
  user_id text not null references public.users(id) on delete cascade,
  event_id text references public.events(id) on delete cascade,
  notification_type text not null,
  title text not null,
  message text not null,
  is_read boolean not null default false,
  metadata jsonb default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_org_payments_event on public.organizer_payments(event_id);
create index if not exists idx_org_payments_organizer on public.organizer_payments(organizer_id);
create index if not exists idx_org_payments_status on public.organizer_payments(status);
create unique index if not exists uq_org_payments_verified_ref on public.organizer_payments (trim(provider_reference_id)) where status = 'VERIFIED' and provider_reference_id is not null;
create index if not exists idx_crew_payouts_event on public.crew_payouts(event_id);
create index if not exists idx_crew_payouts_crew on public.crew_payouts(crew_user_id);
create index if not exists idx_crew_payouts_status on public.crew_payouts(status);
create unique index if not exists uq_crew_payouts_paid_ref on public.crew_payouts (trim(payment_reference)) where status = 'PAID' and payment_reference is not null;
create index if not exists idx_audit_transaction on public.payment_audit_logs(transaction_id);
create index if not exists idx_notifications_user on public.payment_notifications(user_id, is_read);

-- 7. Row Level Security (RLS)
alter table public.events enable row level security;
alter table public.shifts enable row level security;
alter table public.staffing_requests enable row level security;
alter table public.users enable row level security;
alter table public.sessions enable row level security;
alter table public.organizer_payments enable row level security;
alter table public.crew_payouts enable row level security;
alter table public.payment_audit_logs enable row level security;
alter table public.payment_notifications enable row level security;

-- Drop policies if present before re-creating scoped policies (idempotent)
drop policy if exists "Allow public read access to published events" on public.events;
drop policy if exists "Public read published events" on public.events;
drop policy if exists "Service role full access on events" on public.events;
drop policy if exists "Service role full access events" on public.events;
drop policy if exists "Service role full access on shifts" on public.shifts;
drop policy if exists "Service role full access shifts" on public.shifts;
drop policy if exists "Service role full access on staffing_requests" on public.staffing_requests;
drop policy if exists "Service role full access requests" on public.staffing_requests;
drop policy if exists "Service role full access on users" on public.users;
drop policy if exists "Service role full access users" on public.users;
drop policy if exists "Service role full access sessions" on public.sessions;
drop policy if exists "Service role full access organizer_payments" on public.organizer_payments;
drop policy if exists "Service role full access crew_payouts" on public.crew_payouts;
drop policy if exists "Service role full access payment_audit_logs" on public.payment_audit_logs;
drop policy if exists "Service role full access payment_notifications" on public.payment_notifications;

create policy "Public read published events"
  on public.events for select
  using (status = 'Published');

create policy "Service role full access events"
  on public.events for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

create policy "Service role full access shifts"
  on public.shifts for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

create policy "Service role full access requests"
  on public.staffing_requests for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

create policy "Service role full access users"
  on public.users for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

create policy "Service role full access sessions"
  on public.sessions for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

create policy "Service role full access organizer_payments"
  on public.organizer_payments for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

create policy "Service role full access crew_payouts"
  on public.crew_payouts for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

create policy "Service role full access payment_audit_logs"
  on public.payment_audit_logs for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

create policy "Service role full access payment_notifications"
  on public.payment_notifications for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

-- Refresh PostgREST schema cache immediately
notify pgrst, 'reload schema';
