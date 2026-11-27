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
