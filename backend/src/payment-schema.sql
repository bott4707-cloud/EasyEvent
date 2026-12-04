-- ==============================================================================
-- EASYEVENT Event Payment Collections & Crew Payouts Schema (with Integer Paise)
-- ==============================================================================

create table if not exists public.organizer_payments (
  id text primary key default gen_random_uuid()::text,
  organizer_id text not null references public.users(id) on delete restrict,
  event_id text not null references public.events(id) on delete restrict,
  provider_transaction_id text not null unique,
  provider_reference_id text,
  amount integer not null check (amount > 0), -- Legacy INR display amount
  amount_paise bigint generated always as (amount::bigint * 100) stored, -- Exact integer paise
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

alter table public.organizer_payments enable row level security;
alter table public.crew_payouts enable row level security;
alter table public.payment_audit_logs enable row level security;
alter table public.payment_notifications enable row level security;

drop policy if exists "Service role full access organizer_payments" on public.organizer_payments;
drop policy if exists "Service role full access crew_payouts" on public.crew_payouts;
drop policy if exists "Service role full access payment_audit_logs" on public.payment_audit_logs;
drop policy if exists "Service role full access payment_notifications" on public.payment_notifications;

create policy "Service role full access organizer_payments" on public.organizer_payments
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
create policy "Service role full access crew_payouts" on public.crew_payouts
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
create policy "Service role full access payment_audit_logs" on public.payment_audit_logs
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
create policy "Service role full access payment_notifications" on public.payment_notifications
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
