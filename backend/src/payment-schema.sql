-- ==============================================================================
-- EASYEVENT Automated Financial Collections, Allocations, Payouts & Ledger Schema
-- Safe, additive migrations preserving text-based identifiers & historical rows
-- ==============================================================================

-- Additive columns on existing core tables
alter table if exists public.events add column if not exists default_crew_rate_paise bigint not null default 0;
alter table if exists public.events add column if not exists currency text not null default 'INR';
alter table if exists public.events add column if not exists commission_bps_snapshot integer not null default 500;

alter table if exists public.staffing_requests add column if not exists rate_per_worker_paise bigint;

alter table if exists public.shifts add column if not exists staffing_request_id text;
alter table if exists public.shifts add column if not exists agreed_wage_paise bigint not null default 0;
alter table if exists public.shifts add column if not exists assignment_status text not null default 'PENDING'
  check (assignment_status in ('PENDING', 'SELECTED', 'CONFIRMED', 'REJECTED', 'CANCELLED'));
alter table if exists public.shifts add column if not exists funding_status text not null default 'UNFUNDED'
  check (funding_status in ('UNFUNDED', 'AWAITING_FUNDING', 'FUNDED', 'REFUNDED'));
alter table if exists public.shifts add column if not exists confirmed_at timestamptz;
alter table if exists public.shifts add column if not exists funded_at timestamptz;

create table if not exists public.organizer_payments (
  id text primary key default gen_random_uuid()::text,
  organizer_id text not null references public.users(id) on delete restrict,
  event_id text not null references public.events(id) on delete restrict,
  provider_transaction_id text not null unique,
  provider_order_id text,
  provider_payment_id text,
  provider_reference_id text,
  idempotency_key text unique,
  amount numeric(12,2) not null check (amount > 0),
  amount_paise bigint not null default 0,
  crew_subtotal_paise bigint not null default 0,
  platform_fee_paise bigint not null default 0,
  provider_fee_paise bigint not null default 0,
  tax_paise bigint not null default 0,
  commission_bps_snapshot integer not null default 500,
  currency text not null default 'INR',
  payment_method text not null default 'UPI_QR' check (payment_method in ('UPI_QR', 'UPI', 'NETBANKING', 'CARD', 'BANK_TRANSFER')),
  qr_payload text,
  status text not null default 'INITIATED' check (status in ('INITIATED', 'PENDING', 'VERIFIED', 'FAILED', 'CANCELLED', 'REFUNDED')),
  metadata jsonb default '{}'::jsonb,
  verified_at timestamptz,
  failed_at timestamptz,
  refunded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.organizer_payments add column if not exists provider_order_id text;
alter table public.organizer_payments add column if not exists provider_payment_id text;
alter table public.organizer_payments add column if not exists idempotency_key text;
alter table public.organizer_payments add column if not exists crew_subtotal_paise bigint not null default 0;
alter table public.organizer_payments add column if not exists platform_fee_paise bigint not null default 0;
alter table public.organizer_payments add column if not exists provider_fee_paise bigint not null default 0;
alter table public.organizer_payments add column if not exists tax_paise bigint not null default 0;
alter table public.organizer_payments add column if not exists commission_bps_snapshot integer not null default 500;
alter table public.organizer_payments add column if not exists failed_at timestamptz;
alter table public.organizer_payments add column if not exists refunded_at timestamptz;
alter table public.organizer_payments add column if not exists amount_paise_exact bigint;

create table if not exists public.crew_payouts (
  id text primary key default gen_random_uuid()::text,
  crew_user_id text not null references public.users(id) on delete restrict,
  event_id text not null references public.events(id) on delete restrict,
  registration_id text not null references public.shifts(id) on delete restrict,
  destination_id text,
  amount numeric(12,2) not null check (amount > 0),
  amount_paise bigint not null default 0,
  currency text not null default 'INR',
  payment_method text not null default 'UPI' check (payment_method in ('UPI', 'BANK_TRANSFER', 'CASH_CONFIRMED')),
  upi_id text,
  provider_transaction_id text unique,
  provider_payout_id text,
  idempotency_key text unique,
  payment_reference text,
  status text not null default 'PENDING' check (status in ('NOT_ELIGIBLE', 'PENDING', 'PROCESSING', 'PAID', 'FAILED', 'REVERSED')),
  attempt_count integer not null default 0,
  failure_code text,
  failure_message text,
  eligible_at timestamptz,
  confirmed_by_admin_id text references public.users(id) on delete set null,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_crew_payout_registration unique (registration_id)
);

alter table public.crew_payouts add column if not exists destination_id text;
alter table public.crew_payouts add column if not exists provider_payout_id text;
alter table public.crew_payouts add column if not exists idempotency_key text;
alter table public.crew_payouts add column if not exists attempt_count integer not null default 0;
alter table public.crew_payouts add column if not exists failure_code text;
alter table public.crew_payouts add column if not exists failure_message text;
alter table public.crew_payouts add column if not exists eligible_at timestamptz;

create table if not exists public.organizer_payment_allocations (
  id text primary key default gen_random_uuid()::text,
  organizer_payment_id text not null references public.organizer_payments(id) on delete cascade,
  event_id text not null references public.events(id) on delete cascade,
  shift_id text not null references public.shifts(id) on delete cascade,
  agreed_wage_paise bigint not null check (agreed_wage_paise > 0),
  platform_fee_paise bigint not null default 0,
  allocation_status text not null default 'AWAITING_FUNDING'
    check (allocation_status in ('AWAITING_FUNDING', 'FUNDED', 'RELEASED', 'REFUNDED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_allocation_payment_shift unique (organizer_payment_id, shift_id)
);

create table if not exists public.worker_payout_destinations (
  id text primary key default gen_random_uuid()::text,
  worker_id text not null references public.users(id) on delete cascade,
  destination_type text not null check (destination_type in ('UPI', 'BANK_ACCOUNT')),
  account_holder_name text not null,
  upi_vpa text,
  bank_account_last4 text,
  bank_ifsc text,
  masked_label text not null,
  provider_beneficiary_id text,
  verification_status text not null default 'PENDING' check (verification_status in ('PENDING', 'VERIFIED', 'FAILED')),
  is_default boolean not null default true,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_webhook_events (
  id text primary key default gen_random_uuid()::text,
  provider text not null,
  event_id text not null unique,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'PROCESSED' check (status in ('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED')),
  processed_at timestamptz not null default now()
);

create table if not exists public.payment_jobs (
  id text primary key default gen_random_uuid()::text,
  job_type text not null check (job_type in ('SUBMIT_PAYOUT', 'RECONCILE_COLLECTION', 'REFUND_ALLOCATION')),
  reference_id text not null,
  idempotency_key text not null unique,
  status text not null default 'PENDING' check (status in ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED')),
  attempts integer not null default 0,
  last_error text,
  next_run_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.financial_ledger_entries (
  id text primary key default gen_random_uuid()::text,
  entry_type text not null check (entry_type in ('COLLECTION_GROSS', 'CREW_LIABILITY', 'COMMISSION_REVENUE', 'PROVIDER_FEE', 'PAYOUT_DISBURSED', 'REFUND')),
  event_id text references public.events(id) on delete set null,
  reference_id text not null,
  amount_paise bigint not null check (amount_paise >= 0),
  direction text not null check (direction in ('CREDIT', 'DEBIT')),
  currency text not null default 'INR',
  metadata jsonb default '{}'::jsonb,
  created_at timestamptz not null default now()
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
create index if not exists idx_allocations_payment on public.organizer_payment_allocations(organizer_payment_id);
create index if not exists idx_allocations_shift on public.organizer_payment_allocations(shift_id);
create index if not exists idx_worker_dest_worker on public.worker_payout_destinations(worker_id);
create index if not exists idx_payment_jobs_status on public.payment_jobs(status, next_run_at);
create index if not exists idx_ledger_event on public.financial_ledger_entries(event_id);
create index if not exists idx_ledger_type on public.financial_ledger_entries(entry_type);

alter table public.organizer_payments enable row level security;
alter table public.crew_payouts enable row level security;
alter table public.organizer_payment_allocations enable row level security;
alter table public.worker_payout_destinations enable row level security;
alter table public.payment_webhook_events enable row level security;
alter table public.payment_jobs enable row level security;
alter table public.financial_ledger_entries enable row level security;
alter table public.payment_audit_logs enable row level security;
alter table public.payment_notifications enable row level security;

drop policy if exists "Service role full access organizer_payments" on public.organizer_payments;
drop policy if exists "Service role full access crew_payouts" on public.crew_payouts;
drop policy if exists "Service role full access organizer_payment_allocations" on public.organizer_payment_allocations;
drop policy if exists "Service role full access worker_payout_destinations" on public.worker_payout_destinations;
drop policy if exists "Service role full access payment_webhook_events" on public.payment_webhook_events;
drop policy if exists "Service role full access payment_jobs" on public.payment_jobs;
drop policy if exists "Service role full access financial_ledger_entries" on public.financial_ledger_entries;
drop policy if exists "Service role full access payment_audit_logs" on public.payment_audit_logs;
drop policy if exists "Service role full access payment_notifications" on public.payment_notifications;

create policy "Service role full access organizer_payments" on public.organizer_payments
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
create policy "Service role full access crew_payouts" on public.crew_payouts
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
create policy "Service role full access organizer_payment_allocations" on public.organizer_payment_allocations
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
create policy "Service role full access worker_payout_destinations" on public.worker_payout_destinations
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
create policy "Service role full access payment_webhook_events" on public.payment_webhook_events
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
create policy "Service role full access payment_jobs" on public.payment_jobs
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
create policy "Service role full access financial_ledger_entries" on public.financial_ledger_entries
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
create policy "Service role full access payment_audit_logs" on public.payment_audit_logs
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
create policy "Service role full access payment_notifications" on public.payment_notifications
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
