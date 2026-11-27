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

-- Called from the Razorpay webhook. Idempotent. Returns {result, appointment_id, reason?}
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
