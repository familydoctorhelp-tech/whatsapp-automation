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
  booking_days_ahead     int  not null default 7  check (booking_days_ahead between 1 and 60),
  booking_cutoff_minutes int  not null default 30 check (booking_cutoff_minutes between 0 and 1440),
  -- Razorpay payment links must expire at least 15 minutes ahead, so holds are >= 16 minutes.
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
  fee_inr            int  not null check (fee_inr between 1 and 100000),   -- Razorpay minimum is ₹1
  slot_minutes       int  not null default 15 check (slot_minutes in (10, 15, 20, 30, 45, 60)),
  google_email       text,               -- added to the Meet event so the doctor can join directly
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
  provider            text not null default 'razorpay',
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
