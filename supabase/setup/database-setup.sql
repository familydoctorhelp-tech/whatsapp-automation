-- =====================================================================
-- Dr. Trimurthy Family Doctor: complete database setup
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- Run it ONCE on a new, empty project.
--
-- It is all-or-nothing: if any line fails, nothing is saved, so it is
-- safe to fix the problem and run it again.
--
-- Contents (generated 2026-12-17 from supabase/migrations + seed.sql):
--   1. 20261130000001_schema    tables, enums, indexes
--   2. 20261130000002_security  row-level security and grants
--   3. 20261130000003_booking   slot booking functions
--   4. 20261130000004_storage   private "documents" storage bucket
--   5. seed                     starter specialisations
--
-- If the Supabase CLI (`supabase db push`) is used on this project later,
-- first mark these as already applied:
--   npx supabase migration repair --status applied 20261130000001 20261130000002 20261130000003 20261130000004
-- =====================================================================

begin;

-- =====================================================================
-- migrations/20261130000001_schema.sql
-- =====================================================================

-- Dr. Trimurthy Family Doctor: core schema (Phase 1, SC-SOW-2026-001)
-- Every timestamp is timestamptz (UTC); clinic-local times use settings.timezone (Asia/Kolkata).

create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;

-- ---------------------------------------------------------------- enums
create type public.app_role as enum ('admin', 'staff', 'doctor');
create type public.appointment_status as enum ('held', 'confirmed', 'completed', 'cancelled', 'expired', 'no_show');
create type public.payment_status as enum ('created', 'paid', 'expired', 'cancelled', 'refunded');
create type public.request_type as enum ('follow_up', 'support', 'cancel', 'reschedule', 'payment_issue');
create type public.request_status as enum ('open', 'in_progress', 'resolved');
create type public.doc_source as enum ('whatsapp', 'doctor', 'admin');
create type public.gender as enum ('female', 'male', 'other');

-- ---------------------------------------------------------------- settings (single row)
create table public.settings (
  id                     boolean primary key default true check (id),
  clinic_name            text not null default 'Dr. Trimurthy Family Doctor',
  clinic_name_kn         text not null default 'ಡಾ. ತ್ರಿಮೂರ್ತಿ ಫ್ಯಾಮಿಲಿ ಡಾಕ್ಟರ್',
  short_name             text not null default 'Family Doctor',
  short_name_kn          text not null default 'ಫ್ಯಾಮಿಲಿ ಡಾಕ್ಟರ್',
  pharmacy_name          text not null default 'GVK Herbals Pharmacy',
  pharmacy_whatsapp      text check (pharmacy_whatsapp ~ '^[0-9]{10,15}$'),
  clinic_alert_whatsapp  text check (clinic_alert_whatsapp ~ '^[0-9]{10,15}$'),
  booking_days_ahead     int  not null default 7  check (booking_days_ahead between 1 and 60),
  booking_cutoff_minutes int  not null default 30 check (booking_cutoff_minutes between 0 and 1440),
  -- PhonePe v2 orders expire between 5 and 60 minutes ahead; keep default hold at 16 minutes.
  hold_minutes           int  not null default 16 check (hold_minutes between 16 and 60),
  reminder_minutes       int[] not null default '{60,15}',
  feedback_delay_minutes int  not null default 60 check (feedback_delay_minutes between 0 and 1440),
  min_ratings_to_show    int  not null default 5  check (min_ratings_to_show >= 1),
  max_upload_mb          int  not null default 5  check (max_upload_mb between 1 and 16),
  max_files_per_booking  int  not null default 5  check (max_files_per_booking between 0 and 20),
  rx_link_days           int  not null default 30 check (rx_link_days between 1 and 365),
  timezone               text not null default 'Asia/Kolkata',
  updated_at             timestamptz not null default now()
);
insert into public.settings default values;

-- ---------------------------------------------------------------- WhatsApp contacts & family patients
-- A contact is the WhatsApp number (the booking representative), NOT a patient identity (SOW 3.3).
create table public.contacts (
  id              uuid primary key default gen_random_uuid(),
  wa_id           text not null unique check (wa_id ~ '^[0-9]{8,15}$'),
  profile_name    text,
  lang            text not null default 'kn' check (lang in ('kn', 'en')),
  consent_at      timestamptz,
  last_inbound_at timestamptz,
  created_at      timestamptz not null default now()
);

create sequence public.patient_code_seq start 1001;
create table public.patients (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique default ('FD-' || lpad(nextval('public.patient_code_seq')::text, 6, '0')),
  contact_id uuid not null references public.contacts (id) on delete restrict,
  full_name  text not null check (length(btrim(full_name)) between 1 and 80),
  age        int check (age between 0 and 120),
  gender     public.gender,
  relation   text not null default 'self' check (relation in ('self', 'spouse', 'child', 'parent', 'other')),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create index patients_contact_idx on public.patients (contact_id);

-- ---------------------------------------------------------------- doctors & specialisations
create table public.specialisations (
  id         uuid primary key default gen_random_uuid(),
  name_en    text not null unique check (length(btrim(name_en)) between 1 and 60),
  name_kn    text not null check (length(btrim(name_kn)) between 1 and 60),
  active     boolean not null default true,
  sort_order int not null default 100,
  created_at timestamptz not null default now()
);

create table public.doctors (
  id                 uuid primary key default gen_random_uuid(),
  full_name          text not null check (length(btrim(full_name)) between 3 and 80),
  qualifications     text not null,
  registration_no    text,
  bio                text,
  languages          text not null default 'ಕನ್ನಡ, English',
  fee_inr            int  not null check (fee_inr between 1 and 100000),   -- minimum ₹1
  slot_minutes       int  not null default 15 check (slot_minutes in (10, 15, 20, 30, 45, 60)),
  google_email       text,               -- added to the Meet event so the doctor can join directly
  whatsapp_number    text check (whatsapp_number ~ '^[0-9]{10,15}$'), -- optional WhatsApp number for booking alerts
  accepting_bookings boolean not null default true,  -- doctor's "offline" switch: hides slots immediately
  active             boolean not null default true,  -- admin listing switch
  created_at         timestamptz not null default now()
);

create table public.doctor_specialisations (
  doctor_id         uuid not null references public.doctors (id) on delete cascade,
  specialisation_id uuid not null references public.specialisations (id) on delete restrict,
  primary key (doctor_id, specialisation_id)
);

create table public.doctor_hours (
  id         uuid primary key default gen_random_uuid(),
  doctor_id  uuid not null references public.doctors (id) on delete cascade,
  weekday    smallint not null check (weekday between 0 and 6),   -- 0 = Sunday
  start_time time not null,
  end_time   time not null,
  check (end_time > start_time)
);
create index doctor_hours_doctor_idx on public.doctor_hours (doctor_id, weekday);

create table public.doctor_leave (
  id         uuid primary key default gen_random_uuid(),
  doctor_id  uuid not null references public.doctors (id) on delete cascade,
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  reason     text,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index doctor_leave_doctor_idx on public.doctor_leave (doctor_id, starts_at);

-- ---------------------------------------------------------------- staff accounts (doctor / admin logins)
create table public.staff (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  role       public.app_role not null,
  full_name  text not null,
  email      text not null,
  doctor_id  uuid unique references public.doctors (id) on delete restrict,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  check (role <> 'doctor' or doctor_id is not null)
);

-- ---------------------------------------------------------------- appointments & payments
create sequence public.appointment_code_seq start 1001;
create table public.appointments (
  id                    uuid primary key default gen_random_uuid(),
  code                  text not null unique default ('A' || nextval('public.appointment_code_seq')),
  contact_id            uuid not null references public.contacts (id),
  patient_id            uuid not null references public.patients (id),
  doctor_id             uuid not null references public.doctors (id),
  specialisation_id     uuid references public.specialisations (id),
  specialisation_name   text,     -- snapshot, so history survives renames/deactivation (SOW 3.6)
  slot_start            timestamptz not null,
  slot_end              timestamptz not null,
  status                public.appointment_status not null default 'held',
  hold_expires_at       timestamptz,
  fee_inr               int not null,
  meet_link             text,
  calendar_event_id     text,
  reminders_sent        int[] not null default '{}',
  feedback_requested_at timestamptz,
  payment_failed_notified_at timestamptz,
  cancel_reason         text,
  created_at            timestamptz not null default now(),
  confirmed_at          timestamptz,
  check (slot_end > slot_start),
  -- One doctor can never have two live bookings that overlap (duplicate / simultaneous booking guard, SOW 3.2).
  constraint appointments_no_overlap exclude using gist (
    doctor_id with =,
    tstzrange(slot_start, slot_end) with &&
  ) where (status in ('held', 'confirmed', 'completed'))
);
create index appointments_patient_idx on public.appointments (patient_id, slot_start desc);
create index appointments_contact_idx on public.appointments (contact_id, slot_start desc);
create index appointments_doctor_idx  on public.appointments (doctor_id, slot_start);
create index appointments_held_idx    on public.appointments (hold_expires_at) where status = 'held';

create table public.payments (
  id                  uuid primary key default gen_random_uuid(),
  appointment_id      uuid not null references public.appointments (id),
  provider            text not null default 'phonepe',
  link_id             text unique,
  link_url            text,
  provider_payment_id text unique,
  amount_inr          int not null,
  status              public.payment_status not null default 'created',
  paid_at             timestamptz,
  raw                 jsonb,
  created_at          timestamptz not null default now()
);
create index payments_appointment_idx on public.payments (appointment_id);

-- ---------------------------------------------------------------- prescriptions
create sequence public.rx_code_seq start 1001;
create table public.prescriptions (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique default ('RX' || nextval('public.rx_code_seq')),
  appointment_id    uuid not null unique references public.appointments (id),
  patient_id        uuid not null references public.patients (id),
  doctor_id         uuid not null references public.doctors (id),
  diagnosis         text,
  advice            text,
  follow_up_on      date,
  -- Patients have no login: they open /rx/<token> (an unguessable, expiring share link).
  -- Issued only by server code; doctors cannot write these columns (see column grants).
  access_token      text unique check (access_token is null or length(access_token) >= 24),
  token_expires_at  timestamptz,
  issued_at         timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index prescriptions_patient_idx on public.prescriptions (patient_id, issued_at desc);

create table public.prescription_items (
  id              uuid primary key default gen_random_uuid(),
  prescription_id uuid not null references public.prescriptions (id) on delete cascade,
  position        int not null,
  medicine        text not null check (length(btrim(medicine)) between 1 and 120),
  dose            text,
  frequency       text,
  duration        text,
  instructions    text
);
create index prescription_items_rx_idx on public.prescription_items (prescription_id, position);

-- ---------------------------------------------------------------- medical documents (SOW 3.9)
create table public.documents (
  id             uuid primary key default gen_random_uuid(),
  patient_id     uuid not null references public.patients (id),
  appointment_id uuid references public.appointments (id),
  source         public.doc_source not null,
  storage_path   text not null unique,
  file_name      text,
  mime_type      text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes     int,
  uploaded_by    uuid references auth.users (id),
  created_at     timestamptz not null default now()
);
create index documents_patient_idx on public.documents (patient_id, created_at desc);

-- ---------------------------------------------------------------- follow-up / support queue (SOW 3.11)
create sequence public.request_code_seq start 1001;
create table public.requests (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique default ('R' || nextval('public.request_code_seq')),
  type            public.request_type not null,
  status          public.request_status not null default 'open',
  contact_id      uuid not null references public.contacts (id),
  patient_id      uuid references public.patients (id),
  appointment_id  uuid references public.appointments (id),
  message         text,
  media_path      text unique,
  media_mime      text,
  assigned_to     uuid references auth.users (id),
  resolution_note text,
  created_at      timestamptz not null default now(),
  resolved_at     timestamptz
);
create index requests_status_idx on public.requests (status, created_at desc);

create table public.request_replies (
  id            uuid primary key default gen_random_uuid(),
  request_id    uuid not null references public.requests (id) on delete cascade,
  author        uuid references auth.users (id),
  body          text not null check (length(btrim(body)) between 1 and 1000),
  wa_message_id text,
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------- pharmacy handoff log (SOW 3.10)
create table public.pharmacy_handoffs (
  id              uuid primary key default gen_random_uuid(),
  prescription_id uuid not null references public.prescriptions (id),
  created_at      timestamptz not null default now()
);
create index pharmacy_handoffs_created_idx on public.pharmacy_handoffs (created_at desc);

-- ---------------------------------------------------------------- feedback (SOW 3.14: genuine only)
create table public.feedback (
  id             uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references public.appointments (id),
  rating         smallint not null check (rating between 1 and 5),
  comment        text check (comment is null or length(comment) <= 1000),
  created_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------- bot internals (service role only)
create table public.bot_sessions (
  contact_id uuid primary key references public.contacts (id) on delete cascade,
  state      text not null default 'menu',
  data       jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

create table public.message_log (
  id            bigint generated always as identity primary key,
  wa_message_id text unique,
  contact_id    uuid references public.contacts (id) on delete set null,
  direction     text not null check (direction in ('in', 'out')),
  kind          text not null,
  body          jsonb,
  status        text,
  error         text,
  created_at    timestamptz not null default now()
);
create index message_log_contact_idx on public.message_log (contact_id, created_at desc);

-- ---------------------------------------------------------------- doctor ratings (only shown once enough genuine ratings exist)
create view public.doctor_ratings with (security_invoker = true) as
  select a.doctor_id,
         round(avg(f.rating)::numeric, 1) as avg_rating,
         count(*)::int                    as ratings
  from public.feedback f
  join public.appointments a on a.id = f.appointment_id
  group by a.doctor_id;


-- =====================================================================
-- migrations/20261130000002_security.sql
-- =====================================================================

-- Row Level Security & privileges.
-- Edge Functions use the service role (bypasses RLS). The web dashboards use the signed-in user's JWT.
-- Principles: doctors see only their own appointments and the patients/records linked to them,
-- and never see phone numbers (contacts table is staff-only). Patients never log in.

-- ---------------------------------------------------------------- helper functions
create or replace function public.my_role() returns public.app_role
language sql stable security definer set search_path = public
as $$ select role from public.staff where user_id = auth.uid() and active $$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public
as $$ select coalesce(public.my_role() = 'admin', false) $$;

create or replace function public.is_staff() returns boolean   -- admin or front-desk staff
language sql stable security definer set search_path = public
as $$ select coalesce(public.my_role() in ('admin', 'staff'), false) $$;

create or replace function public.my_doctor_id() returns uuid
language sql stable security definer set search_path = public
as $$ select doctor_id from public.staff where user_id = auth.uid() and active and role = 'doctor' $$;

-- A doctor may see a patient once that patient has a paid appointment with them.
create or replace function public.doctor_sees_patient(p_patient uuid) returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.appointments a
    where a.patient_id = p_patient
      and a.doctor_id = public.my_doctor_id()
      and a.status in ('confirmed', 'completed', 'no_show')
  )
$$;

-- ---------------------------------------------------------------- privileges
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- Doctors may write clinical fields only; tokens are issued by the server.
revoke insert, update on public.prescriptions from authenticated;
grant insert (appointment_id, patient_id, doctor_id, diagnosis, advice, follow_up_on) on public.prescriptions to authenticated;
grant update (diagnosis, advice, follow_up_on, updated_at) on public.prescriptions to authenticated;

-- ---------------------------------------------------------------- enable RLS everywhere
alter table public.settings               enable row level security;
alter table public.contacts               enable row level security;
alter table public.patients               enable row level security;
alter table public.specialisations        enable row level security;
alter table public.doctors                enable row level security;
alter table public.doctor_specialisations enable row level security;
alter table public.doctor_hours           enable row level security;
alter table public.doctor_leave           enable row level security;
alter table public.staff                  enable row level security;
alter table public.appointments           enable row level security;
alter table public.payments               enable row level security;
alter table public.prescriptions          enable row level security;
alter table public.prescription_items     enable row level security;
alter table public.documents              enable row level security;
alter table public.requests               enable row level security;
alter table public.request_replies        enable row level security;
alter table public.pharmacy_handoffs      enable row level security;
alter table public.feedback               enable row level security;
alter table public.bot_sessions           enable row level security;  -- no policies: service role only
alter table public.message_log            enable row level security;  -- no policies: service role only

-- ---------------------------------------------------------------- policies
create policy settings_read  on public.settings for select to authenticated using (public.my_role() is not null);
create policy settings_admin on public.settings for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy spec_read   on public.specialisations for select to authenticated using (public.my_role() is not null);
create policy spec_insert on public.specialisations for insert to authenticated with check (public.is_admin());
create policy spec_update on public.specialisations for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Any signed-in clinic user may read the doctor directory (names on a shared patient's history).
create policy doctors_read   on public.doctors for select to authenticated using (public.my_role() is not null);
create policy doctors_insert on public.doctors for insert to authenticated with check (public.is_admin());
create policy doctors_update on public.doctors for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy dspec_read   on public.doctor_specialisations for select to authenticated using (public.is_staff() or doctor_id = public.my_doctor_id());
create policy dspec_insert on public.doctor_specialisations for insert to authenticated with check (public.is_admin());
create policy dspec_delete on public.doctor_specialisations for delete to authenticated using (public.is_admin());

create policy hours_read  on public.doctor_hours for select to authenticated using (public.is_staff() or doctor_id = public.my_doctor_id());
create policy hours_write on public.doctor_hours for insert to authenticated with check (public.is_admin() or doctor_id = public.my_doctor_id());
create policy hours_edit  on public.doctor_hours for update to authenticated using (public.is_admin() or doctor_id = public.my_doctor_id()) with check (public.is_admin() or doctor_id = public.my_doctor_id());
create policy hours_del   on public.doctor_hours for delete to authenticated using (public.is_admin() or doctor_id = public.my_doctor_id());

create policy leave_read  on public.doctor_leave for select to authenticated using (public.is_staff() or doctor_id = public.my_doctor_id());
create policy leave_write on public.doctor_leave for insert to authenticated with check (public.is_admin() or doctor_id = public.my_doctor_id());
create policy leave_del   on public.doctor_leave for delete to authenticated using (public.is_admin() or doctor_id = public.my_doctor_id());

create policy staff_read   on public.staff for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy staff_update on public.staff for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy contacts_read on public.contacts for select to authenticated using (public.is_staff());

create policy patients_read   on public.patients for select to authenticated using (public.is_staff() or public.doctor_sees_patient(id));
create policy patients_insert on public.patients for insert to authenticated with check (public.is_staff());
create policy patients_update on public.patients for update to authenticated using (public.is_staff()) with check (public.is_staff());

create policy appts_read   on public.appointments for select to authenticated using (public.is_staff() or doctor_id = public.my_doctor_id());
create policy appts_update on public.appointments for update to authenticated using (public.is_staff()) with check (public.is_staff());

create policy payments_read   on public.payments for select to authenticated using (public.is_staff());
create policy payments_update on public.payments for update to authenticated using (public.is_staff()) with check (public.is_staff());

create policy rx_read on public.prescriptions for select to authenticated
  using (public.is_staff() or public.doctor_sees_patient(patient_id));
create policy rx_insert on public.prescriptions for insert to authenticated
  with check (
    doctor_id = public.my_doctor_id()
    and exists (select 1 from public.appointments a
                where a.id = appointment_id and a.doctor_id = public.my_doctor_id()
                  and a.patient_id = prescriptions.patient_id
                  and a.status in ('confirmed', 'completed'))
  );
create policy rx_update on public.prescriptions for update to authenticated
  using (doctor_id = public.my_doctor_id()) with check (doctor_id = public.my_doctor_id());

create policy rxi_read on public.prescription_items for select to authenticated
  using (exists (select 1 from public.prescriptions p where p.id = prescription_id
                 and (public.is_staff() or public.doctor_sees_patient(p.patient_id))));
create policy rxi_insert on public.prescription_items for insert to authenticated
  with check (exists (select 1 from public.prescriptions p where p.id = prescription_id and p.doctor_id = public.my_doctor_id()));
create policy rxi_update on public.prescription_items for update to authenticated
  using (exists (select 1 from public.prescriptions p where p.id = prescription_id and p.doctor_id = public.my_doctor_id()));
create policy rxi_delete on public.prescription_items for delete to authenticated
  using (exists (select 1 from public.prescriptions p where p.id = prescription_id and p.doctor_id = public.my_doctor_id()));

create policy docs_read on public.documents for select to authenticated
  using (public.is_staff() or public.doctor_sees_patient(patient_id));
create policy docs_insert on public.documents for insert to authenticated
  with check ((public.is_staff() or public.doctor_sees_patient(patient_id)) and uploaded_by = auth.uid());

create policy req_read   on public.requests for select to authenticated using (public.is_staff());
create policy req_insert on public.requests for insert to authenticated with check (public.is_staff());
create policy req_update on public.requests for update to authenticated using (public.is_staff()) with check (public.is_staff());

create policy reqr_read   on public.request_replies for select to authenticated using (public.is_staff());
create policy reqr_insert on public.request_replies for insert to authenticated with check (public.is_staff() and author = auth.uid());

create policy handoff_read on public.pharmacy_handoffs for select to authenticated using (public.is_staff());

create policy feedback_read on public.feedback for select to authenticated
  using (public.is_staff() or exists (select 1 from public.appointments a where a.id = appointment_id and a.doctor_id = public.my_doctor_id()));


-- =====================================================================
-- migrations/20261130000003_booking.sql
-- =====================================================================

-- Booking engine: slot generation, holds, payment confirmation, reschedule, doctor actions.

-- Free slots for one doctor on one clinic-local day.
-- Respects: listing/offline switches, weekly hours, leave, live bookings (stale holds ignored),
-- booking window (days ahead) and the same-day cut-off.
create or replace function public.available_slots(p_doctor uuid, p_day date, p_now timestamptz default now())
returns table (slot_start timestamptz, slot_end timestamptz)
language sql stable security definer set search_path = public
as $$
  with cfg as (select * from public.settings where id),
  doc as (
    select d.id, d.slot_minutes from public.doctors d
    where d.id = p_doctor and d.active and d.accepting_bookings
  ),
  win as (
    select (p_day + h.start_time) at time zone cfg.timezone as w_start,
           (p_day + h.end_time)   at time zone cfg.timezone as w_end,
           make_interval(mins => doc.slot_minutes)          as step
    from public.doctor_hours h
    join doc on doc.id = h.doctor_id
    cross join cfg
    where h.weekday = extract(dow from p_day)
      and p_day between (p_now at time zone cfg.timezone)::date
                    and (p_now at time zone cfg.timezone)::date + cfg.booking_days_ahead
  ),
  cand as (
    select gs as s, gs + win.step as e
    from win, generate_series(win.w_start, win.w_end - win.step, win.step) as gs
  )
  select distinct c.s, c.e
  from cand c cross join cfg
  where c.s >= p_now + make_interval(mins => cfg.booking_cutoff_minutes)
    and not exists (
      select 1 from public.doctor_leave l
      where l.doctor_id = p_doctor and tstzrange(l.starts_at, l.ends_at) && tstzrange(c.s, c.e))
    and not exists (
      select 1 from public.appointments a
      where a.doctor_id = p_doctor
        and a.status in ('held', 'confirmed', 'completed')
        and not (a.status = 'held' and a.hold_expires_at <= p_now)
        and tstzrange(a.slot_start, a.slot_end) && tstzrange(c.s, c.e))
  order by c.s
$$;

-- Number of free slots per day for the next N days (for the "choose a date" step).
create or replace function public.slot_counts(p_doctor uuid, p_from date, p_days int)
returns table (day date, free int)
language sql stable security definer set search_path = public
as $$
  select d::date, (select count(*)::int from public.available_slots(p_doctor, d::date))
  from generate_series(p_from, p_from + (p_days - 1), interval '1 day') as d
$$;

-- Hold a slot while the patient pays. Raises SLOT_UNAVAILABLE if someone else got it first.
create or replace function public.hold_slot(
  p_contact uuid, p_patient uuid, p_doctor uuid, p_specialisation uuid, p_slot_start timestamptz)
returns public.appointments
language plpgsql security definer set search_path = public
as $$
declare
  v_cfg  public.settings;
  v_doc  public.doctors;
  v_slot record;
  v_spec text;
  v_appt public.appointments;
begin
  select * into v_cfg from public.settings where id;
  select * into v_doc from public.doctors where id = p_doctor;
  if not found then raise exception 'DOCTOR_NOT_FOUND'; end if;
  perform 1 from public.patients where id = p_patient and contact_id = p_contact and active;
  if not found then raise exception 'PATIENT_NOT_FOUND'; end if;

  -- Release stale holds on this doctor, and any earlier unpaid hold made by this contact.
  update public.appointments set status = 'expired'
   where status = 'held'
     and ((doctor_id = p_doctor and hold_expires_at <= now()) or contact_id = p_contact);

  select s.slot_start, s.slot_end into v_slot
    from public.available_slots(p_doctor, (p_slot_start at time zone v_cfg.timezone)::date) s
   where s.slot_start = p_slot_start;
  if not found then raise exception 'SLOT_UNAVAILABLE'; end if;

  if p_specialisation is not null then
    select name_en into v_spec from public.specialisations where id = p_specialisation;
  end if;

  begin
    insert into public.appointments (contact_id, patient_id, doctor_id, specialisation_id, specialisation_name,
                                     slot_start, slot_end, status, hold_expires_at, fee_inr)
    values (p_contact, p_patient, p_doctor, p_specialisation, v_spec,
            v_slot.slot_start, v_slot.slot_end, 'held', now() + make_interval(mins => v_cfg.hold_minutes), v_doc.fee_inr)
    returning * into v_appt;
  exception when exclusion_violation then
    raise exception 'SLOT_UNAVAILABLE';   -- lost the race to a simultaneous booking
  end;
  return v_appt;
end
$$;

-- Called from the PhonePe webhook. Idempotent. Returns {result, appointment_id, reason?}
-- result: confirmed | duplicate | needs_refund | amount_mismatch | unknown_link
create or replace function public.confirm_payment(p_link_id text, p_payment_id text, p_amount_inr int, p_raw jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_pay  public.payments;
  v_appt public.appointments;
begin
  select * into v_pay from public.payments where link_id = p_link_id for update;
  if not found then return jsonb_build_object('result', 'unknown_link'); end if;
  if v_pay.status = 'paid' then
    return jsonb_build_object('result', 'duplicate', 'appointment_id', v_pay.appointment_id);
  end if;

  update public.payments
     set status = 'paid', provider_payment_id = p_payment_id, paid_at = now(), raw = p_raw
   where id = v_pay.id;

  if p_amount_inr < v_pay.amount_inr then
    return jsonb_build_object('result', 'amount_mismatch', 'appointment_id', v_pay.appointment_id);
  end if;

  select * into v_appt from public.appointments where id = v_pay.appointment_id for update;
  if v_appt.status = 'confirmed' then
    return jsonb_build_object('result', 'duplicate', 'appointment_id', v_appt.id);
  end if;
  if v_appt.status not in ('held', 'expired') then
    return jsonb_build_object('result', 'needs_refund', 'appointment_id', v_appt.id, 'reason', 'appointment_' || v_appt.status);
  end if;
  if v_appt.slot_start <= now() then
    return jsonb_build_object('result', 'needs_refund', 'appointment_id', v_appt.id, 'reason', 'slot_passed');
  end if;

  begin
    -- A late payment on an expired hold still succeeds if nobody else took the slot.
    update public.appointments
       set status = 'confirmed', confirmed_at = now(), hold_expires_at = null
     where id = v_appt.id;
  exception when exclusion_violation then
    return jsonb_build_object('result', 'needs_refund', 'appointment_id', v_appt.id, 'reason', 'slot_taken');
  end;
  return jsonb_build_object('result', 'confirmed', 'appointment_id', v_appt.id);
end
$$;

-- Scheduler: release unpaid holds. Returns what was released so patients can be told.
create or replace function public.expire_holds()
returns table (appointment_id uuid, contact_id uuid)
language sql security definer set search_path = public
as $$
  update public.appointments set status = 'expired'
   where status = 'held' and hold_expires_at <= now()
  returning id, contact_id
$$;

-- Staff: move a confirmed appointment to another free slot of the same doctor.
create or replace function public.reschedule_appointment(p_appointment uuid, p_new_start timestamptz)
returns public.appointments
language plpgsql security definer set search_path = public
as $$
declare
  v_cfg  public.settings;
  v_appt public.appointments;
  v_slot record;
begin
  if not public.is_staff() and auth.role() <> 'service_role' then raise exception 'FORBIDDEN'; end if;
  select * into v_cfg from public.settings where id;
  select * into v_appt from public.appointments where id = p_appointment for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v_appt.status <> 'confirmed' then raise exception 'NOT_CONFIRMED'; end if;

  select s.slot_start, s.slot_end into v_slot
    from public.available_slots(v_appt.doctor_id, (p_new_start at time zone v_cfg.timezone)::date) s
   where s.slot_start = p_new_start;
  if not found then raise exception 'SLOT_UNAVAILABLE'; end if;

  begin
    update public.appointments
       set slot_start = v_slot.slot_start, slot_end = v_slot.slot_end, reminders_sent = '{}', feedback_requested_at = null
     where id = p_appointment
    returning * into v_appt;
  exception when exclusion_violation then
    raise exception 'SLOT_UNAVAILABLE';
  end;
  return v_appt;
end
$$;

-- Doctor: the "offline / accepting bookings" switch (instantly hides slots in WhatsApp).
create or replace function public.set_accepting_bookings(p_accepting boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_doctor uuid := public.my_doctor_id();
begin
  if v_doctor is null then raise exception 'NOT_A_DOCTOR'; end if;
  update public.doctors set accepting_bookings = p_accepting where id = v_doctor;
end
$$;

-- Doctor: mark own appointment completed / no-show.
create or replace function public.doctor_set_appointment_status(p_appointment uuid, p_status public.appointment_status)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if p_status not in ('completed', 'no_show') then raise exception 'INVALID_STATUS'; end if;
  update public.appointments set status = p_status
   where id = p_appointment and doctor_id = public.my_doctor_id()
     and status in ('confirmed', 'completed', 'no_show');
  if not found then raise exception 'NOT_FOUND'; end if;
end
$$;

-- ---------------------------------------------------------------- function privileges
revoke execute on all functions in schema public from public, anon;
grant execute on function public.my_role(), public.is_admin(), public.is_staff(), public.my_doctor_id(),
                          public.doctor_sees_patient(uuid) to authenticated;
grant execute on function public.available_slots(uuid, date, timestamptz), public.slot_counts(uuid, date, int),
                          public.reschedule_appointment(uuid, timestamptz),
                          public.set_accepting_bookings(boolean),
                          public.doctor_set_appointment_status(uuid, public.appointment_status) to authenticated;
grant execute on all functions in schema public to service_role;


-- =====================================================================
-- migrations/20261130000004_storage.sql
-- =====================================================================

-- Private bucket for patient reports / old prescriptions (SOW 3.9).
-- No storage policies on purpose: only server code (service role) reads or writes files,
-- after checking access against public.documents (which is protected by RLS).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 16777216, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;


-- =====================================================================
-- seed.sql
-- =====================================================================

-- Starter specialisations (admin can rename / deactivate / add more in the Admin Panel).
insert into public.specialisations (name_en, name_kn, sort_order) values
  ('General Ayurveda',        'ಸಾಮಾನ್ಯ ಆಯುರ್ವೇದ',                 10),
  ('Skin & Hair',             'ಚರ್ಮ ಮತ್ತು ಕೂದಲು',                 20),
  ('Women''s Health',         'ಮಹಿಳಾ ಆರೋಗ್ಯ',                     30),
  ('Child Health',            'ಮಕ್ಕಳ ಆರೋಗ್ಯ',                      40),
  ('Joint & Bone Care',       'ಕೀಲು ಮತ್ತು ಮೂಳೆ ಆರೈಕೆ',              50),
  ('Digestive Health',        'ಜೀರ್ಣಕ್ರಿಯೆ ಆರೋಗ್ಯ',                 60),
  ('Panchakarma',             'ಪಂಚಕರ್ಮ',                          70),
  ('Diabetes & Lifestyle',    'ಮಧುಮೇಹ ಮತ್ತು ಜೀವನಶೈಲಿ',            80),
  ('ENT & Eye',               'ಕಿವಿ, ಮೂಗು, ಗಂಟಲು ಮತ್ತು ಕಣ್ಣು',         90),
  ('Mental Wellness & Sleep', 'ಮಾನಸಿಕ ಆರೋಗ್ಯ ಮತ್ತು ನಿದ್ರೆ',          100)
on conflict (name_en) do nothing;


commit;
