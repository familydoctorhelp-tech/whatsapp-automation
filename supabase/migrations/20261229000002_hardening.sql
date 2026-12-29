-- Hardening migration:
-- 1. Clinic alert WhatsApp number in settings (no health details in alerts)
-- 2. Voice note attachment columns on requests + audio MIME types on documents bucket
-- 3. Track payment-failure/expiry notification once per appointment
-- 4. Return needs_refund when a DIFFERENT payment arrives for an already-confirmed appointment

alter table public.settings
  add column if not exists clinic_alert_whatsapp text check (clinic_alert_whatsapp ~ '^[0-9]{10,15}$');

alter table public.requests
  add column if not exists media_path text unique,
  add column if not exists media_mime text;

alter table public.appointments
  add column if not exists payment_failed_notified_at timestamptz;

update storage.buckets
   set allowed_mime_types = array[
     'application/pdf',
     'image/jpeg',
     'image/png',
     'audio/ogg',
     'audio/mpeg',
     'audio/mp4',
     'audio/amr',
     'audio/wav',
     'audio/x-m4a'
   ]
 where id = 'documents';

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
    -- A different payment arrived for an already-confirmed appointment: flag for refund.
    return jsonb_build_object('result', 'needs_refund', 'appointment_id', v_appt.id, 'reason', 'already_confirmed');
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
