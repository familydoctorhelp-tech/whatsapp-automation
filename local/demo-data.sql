-- LOCAL ONLY: demo doctors, patients, appointments, prescriptions, requests and feedback,
-- so every dashboard page has something to show. Times are relative to when the data is loaded.
-- All logins use the password: localdemo123
do $$
declare
  base       timestamptz := date_trunc('hour', now());
  tomorrow10 timestamptz := (((now() at time zone 'Asia/Kolkata')::date + 1) + time '10:00') at time zone 'Asia/Kolkata';
  meet       text := 'https://meet.google.com/abc-defg-hij';
  u_admin  uuid := '00000000-0000-4000-8000-000000000001';
  u_desk   uuid := '00000000-0000-4000-8000-000000000002';
  u_ananya uuid := '00000000-0000-4000-8000-0000000000a1';
  u_kiran  uuid := '00000000-0000-4000-8000-0000000000b1';
  sp_gen uuid; sp_skin uuid; sp_joint uuid; sp_panch uuid; sp_dig uuid; sp_women uuid;
  d_ananya uuid; d_kiran uuid; d_meera uuid;
  c1 uuid; c2 uuid; c3 uuid;
  p_geetha uuid; p_prakash_r uuid; p_anvi uuid; p_prakash_m uuid; p_sharada uuid; p_ravi uuid;
  a_now uuid; a_next uuid; a_later uuid; a_held uuid; a_yday uuid; a_3days uuid; a_noshow uuid;
  a_tomorrow uuid; a_kiran_yday uuid; a_cancelled uuid; a_expired uuid;
  rx_yday uuid; rx_3days uuid; rx_kiran uuid;
  r_followup uuid; r_support uuid;
begin
  update public.settings set pharmacy_whatsapp = '919000000001';

  -- ------------------------------------------------------------ logins
  insert into auth.users (id, email) values
    (u_admin, 'admin@local.test'), (u_desk, 'desk@local.test'), (u_ananya, 'ananya@local.test'), (u_kiran, 'kiran@local.test');
  insert into auth.local_accounts (user_id, password_hash)
    select id, extensions.crypt('localdemo123', extensions.gen_salt('bf')) from auth.users;

  -- ------------------------------------------------------------ doctors
  select id into sp_gen   from public.specialisations where name_en = 'General Ayurveda';
  select id into sp_skin  from public.specialisations where name_en = 'Skin & Hair';
  select id into sp_joint from public.specialisations where name_en = 'Joint & Bone Care';
  select id into sp_panch from public.specialisations where name_en = 'Panchakarma';
  select id into sp_dig   from public.specialisations where name_en = 'Digestive Health';
  select id into sp_women from public.specialisations where name_en = 'Women''s Health';

  insert into public.doctors (full_name, qualifications, registration_no, bio, fee_inr, slot_minutes, google_email)
  values ('Dr. Ananya Rao', 'BAMS, MD (Ayurveda)', 'KAR-AYU-10421', 'Family physician with 12 years of practice.', 300, 15, 'ananya.rao@example.com')
  returning id into d_ananya;
  insert into public.doctors (full_name, qualifications, registration_no, bio, fee_inr, slot_minutes)
  values ('Dr. Kiran Hegde', 'BAMS, PG Dip. Panchakarma', 'KAR-AYU-20877', 'Joint care and Panchakarma.', 400, 20)
  returning id into d_kiran;
  insert into public.doctors (full_name, qualifications, registration_no, fee_inr, slot_minutes, accepting_bookings)
  values ('Dr. Meera Shetty', 'BAMS', 'KAR-AYU-31250', 350, 30, false)
  returning id into d_meera;

  insert into public.doctor_specialisations values
    (d_ananya, sp_gen), (d_ananya, sp_dig), (d_ananya, sp_skin),
    (d_kiran, sp_joint), (d_kiran, sp_panch),
    (d_meera, sp_women), (d_meera, sp_skin);

  insert into public.doctor_hours (doctor_id, weekday, start_time, end_time)
    select d_ananya, wd, t.s, t.e from generate_series(1, 6) wd, (values (time '09:00', time '13:00'), (time '17:00', time '20:00')) t(s, e);
  insert into public.doctor_hours (doctor_id, weekday, start_time, end_time)
    select d_kiran, wd, time '10:00', time '14:00' from generate_series(1, 5) wd;
  insert into public.doctor_hours (doctor_id, weekday, start_time, end_time)
    select d_meera, wd, time '16:00', time '19:00' from unnest(array[2, 4, 6]) wd;
  insert into public.doctor_leave (doctor_id, starts_at, ends_at, reason)
    values (d_kiran, base + interval '5 days', base + interval '6 days', 'Conference');

  insert into public.staff (user_id, role, full_name, email, doctor_id) values
    (u_admin,  'admin',  'Dr. Trimurthy Kulkarni', 'admin@local.test',  null),
    (u_desk,   'staff',  'Front Desk',             'desk@local.test',   null),
    (u_ananya, 'doctor', 'Dr. Ananya Rao',         'ananya@local.test', d_ananya),
    (u_kiran,  'doctor', 'Dr. Kiran Hegde',        'kiran@local.test',  d_kiran);

  -- ------------------------------------------------------------ WhatsApp contacts and family members
  insert into public.contacts (wa_id, profile_name, lang, consent_at, last_inbound_at)
    values ('919845012321', 'Geetha', 'kn', now() - interval '20 days', now() - interval '2 hours') returning id into c1;
  insert into public.contacts (wa_id, profile_name, lang, consent_at, last_inbound_at)
    values ('919900145678', 'Prakash M', 'en', now() - interval '10 days', now() - interval '3 days') returning id into c2;
  insert into public.contacts (wa_id, profile_name, lang, consent_at, last_inbound_at)
    values ('918123456789', 'Ravi', 'kn', now() - interval '2 days', now() - interval '30 minutes') returning id into c3;

  insert into public.patients (contact_id, full_name, age, gender, relation) values (c1, 'Geetha R', 42, 'female', 'self') returning id into p_geetha;
  insert into public.patients (contact_id, full_name, age, gender, relation) values (c1, 'Prakash R', 45, 'male', 'spouse') returning id into p_prakash_r;
  insert into public.patients (contact_id, full_name, age, gender, relation) values (c1, 'Anvi R', 8, 'female', 'child') returning id into p_anvi;
  insert into public.patients (contact_id, full_name, age, gender, relation) values (c2, 'Prakash M', 56, 'male', 'self') returning id into p_prakash_m;
  insert into public.patients (contact_id, full_name, age, gender, relation) values (c2, 'Sharada M', 79, 'female', 'parent') returning id into p_sharada;
  insert into public.patients (contact_id, full_name, age, gender, relation) values (c3, 'Ravi Kumar', 31, 'male', 'self') returning id into p_ravi;

  -- ------------------------------------------------------------ appointments
  -- Dr. Ananya: one now, two later today, one unpaid hold, past ones with prescriptions
  insert into public.appointments (contact_id, patient_id, doctor_id, specialisation_id, specialisation_name, slot_start, slot_end, status, fee_inr, meet_link, confirmed_at, created_at)
    values (c1, p_geetha, d_ananya, sp_gen, 'General Ayurveda', base, base + interval '15 min', 'confirmed', 300, meet, now() - interval '1 day', now() - interval '1 day') returning id into a_now;
  insert into public.appointments (contact_id, patient_id, doctor_id, specialisation_id, specialisation_name, slot_start, slot_end, status, fee_inr, meet_link, confirmed_at, created_at)
    values (c2, p_sharada, d_ananya, sp_dig, 'Digestive Health', base + interval '1 hour', base + interval '75 min', 'confirmed', 300, meet, now() - interval '5 hours', now() - interval '5 hours') returning id into a_next;
  insert into public.appointments (contact_id, patient_id, doctor_id, specialisation_id, specialisation_name, slot_start, slot_end, status, fee_inr, meet_link, confirmed_at, created_at)
    values (c1, p_anvi, d_ananya, sp_gen, 'General Ayurveda', base + interval '3 hours', base + interval '195 min', 'confirmed', 300, null, now() - interval '1 hour', now() - interval '1 hour') returning id into a_later;
  insert into public.appointments (contact_id, patient_id, doctor_id, specialisation_id, specialisation_name, slot_start, slot_end, status, hold_expires_at, fee_inr, created_at)
    values (c3, p_ravi, d_ananya, sp_skin, 'Skin & Hair', base + interval '2 hours', base + interval '135 min', 'held', now() + interval '10 minutes', 300, now() - interval '6 minutes') returning id into a_held;
  insert into public.appointments (contact_id, patient_id, doctor_id, specialisation_id, specialisation_name, slot_start, slot_end, status, fee_inr, meet_link, confirmed_at, created_at, feedback_requested_at, reminders_sent)
    values (c1, p_geetha, d_ananya, sp_gen, 'General Ayurveda', base - interval '1 day', base - interval '1 day' + interval '15 min', 'completed', 300, meet, now() - interval '2 days', now() - interval '2 days', now() - interval '20 hours', '{60,15}') returning id into a_yday;
  insert into public.appointments (contact_id, patient_id, doctor_id, specialisation_id, specialisation_name, slot_start, slot_end, status, fee_inr, meet_link, confirmed_at, created_at, feedback_requested_at, reminders_sent)
    values (c2, p_prakash_m, d_ananya, sp_dig, 'Digestive Health', base - interval '3 days', base - interval '3 days' + interval '15 min', 'completed', 300, meet, now() - interval '4 days', now() - interval '4 days', now() - interval '3 days', '{60,15}') returning id into a_3days;
  insert into public.appointments (contact_id, patient_id, doctor_id, specialisation_id, specialisation_name, slot_start, slot_end, status, fee_inr, meet_link, confirmed_at, created_at)
    values (c1, p_prakash_r, d_ananya, sp_gen, 'General Ayurveda', base - interval '2 days', base - interval '2 days' + interval '15 min', 'no_show', 300, meet, now() - interval '3 days', now() - interval '3 days') returning id into a_noshow;

  -- Dr. Kiran: tomorrow, yesterday (with prescription), one cancelled + refunded, one expired hold
  insert into public.appointments (contact_id, patient_id, doctor_id, specialisation_id, specialisation_name, slot_start, slot_end, status, fee_inr, meet_link, confirmed_at, created_at)
    values (c2, p_prakash_m, d_kiran, sp_joint, 'Joint & Bone Care', tomorrow10, tomorrow10 + interval '20 min', 'confirmed', 400, meet, now() - interval '2 hours', now() - interval '2 hours') returning id into a_tomorrow;
  insert into public.appointments (contact_id, patient_id, doctor_id, specialisation_id, specialisation_name, slot_start, slot_end, status, fee_inr, meet_link, confirmed_at, created_at, feedback_requested_at, reminders_sent)
    values (c3, p_ravi, d_kiran, sp_joint, 'Joint & Bone Care', base - interval '1 day' + interval '1 hour', base - interval '1 day' + interval '80 min', 'completed', 400, meet, now() - interval '2 days', now() - interval '2 days', now() - interval '20 hours', '{60,15}') returning id into a_kiran_yday;
  insert into public.appointments (contact_id, patient_id, doctor_id, specialisation_id, specialisation_name, slot_start, slot_end, status, fee_inr, meet_link, confirmed_at, created_at, cancel_reason)
    values (c1, p_geetha, d_kiran, sp_panch, 'Panchakarma', base + interval '2 days', base + interval '2 days' + interval '20 min', 'cancelled', 400, meet, now() - interval '1 day', now() - interval '1 day', 'Patient travelling, asked for a refund') returning id into a_cancelled;
  insert into public.appointments (contact_id, patient_id, doctor_id, specialisation_id, specialisation_name, slot_start, slot_end, status, hold_expires_at, fee_inr, created_at)
    values (c3, p_ravi, d_kiran, sp_joint, 'Joint & Bone Care', base - interval '1 hour', base - interval '40 min', 'expired', now() - interval '3 hours', 400, now() - interval '4 hours') returning id into a_expired;

  -- ------------------------------------------------------------ payments
  insert into public.payments (appointment_id, link_id, link_url, provider_payment_id, amount_inr, status, paid_at)
    select a.id, 'order_demo_' || row_number() over (), 'https://mercury-uat.phonepe.com/demo', 'tx_demo_' || row_number() over (), a.fee_inr, 'paid', a.confirmed_at
    from public.appointments a where a.status in ('confirmed', 'completed', 'no_show');
  insert into public.payments (appointment_id, link_id, link_url, provider_payment_id, amount_inr, status, paid_at)
    values (a_cancelled, 'order_demo_refund', 'https://mercury-uat.phonepe.com/demo', 'tx_demo_refund', 400, 'refunded', now() - interval '1 day');
  insert into public.payments (appointment_id, link_id, link_url, amount_inr, status)
    values (a_held, 'order_demo_open', 'https://mercury-uat.phonepe.com/demo', 300, 'created'),
           (a_expired, 'order_demo_expired', 'https://mercury-uat.phonepe.com/demo', 400, 'expired');

  -- ------------------------------------------------------------ prescriptions
  insert into public.prescriptions (appointment_id, patient_id, doctor_id, diagnosis, advice, follow_up_on, access_token, token_expires_at, issued_at)
    values (a_yday, p_geetha, d_ananya, 'Acid reflux (Amlapitta)', 'Avoid spicy and fried food. Early, light dinner. Walk 20 minutes after meals.',
            ((now() at time zone 'Asia/Kolkata')::date + 7), 'demo-rx-token-000000000000000001', now() + interval '30 days', base - interval '1 day' + interval '20 min')
    returning id into rx_yday;
  insert into public.prescription_items (prescription_id, position, medicine, dose, frequency, duration, instructions) values
    (rx_yday, 1, 'Avipattikar churna', '1 tsp', 'Twice a day', '14 days', 'Before food, with warm water'),
    (rx_yday, 2, 'Kamdudha ras (moti yukta)', '1 tablet', 'Twice a day', '10 days', 'After food'),
    (rx_yday, 3, 'Amla juice', '20 ml', 'Morning', '1 month', 'Empty stomach, diluted');

  insert into public.prescriptions (appointment_id, patient_id, doctor_id, diagnosis, advice, issued_at)
    values (a_3days, p_prakash_m, d_ananya, 'Constipation', 'Drink 2–3 litres of water a day. Add fibre: fruits, greens.', base - interval '3 days' + interval '20 min')
    returning id into rx_3days;
  insert into public.prescription_items (prescription_id, position, medicine, dose, frequency, duration, instructions) values
    (rx_3days, 1, 'Triphala churna', '1 tsp', 'At night', '15 days', 'With warm water');

  insert into public.prescriptions (appointment_id, patient_id, doctor_id, diagnosis, advice, follow_up_on, access_token, token_expires_at, issued_at)
    values (a_kiran_yday, p_ravi, d_kiran, 'Lower back pain', 'Hot fomentation twice a day. Avoid lifting heavy weights.', ((now() at time zone 'Asia/Kolkata')::date + 14),
            'demo-rx-token-000000000000000002', now() + interval '30 days', base - interval '1 day' + interval '85 min')
    returning id into rx_kiran;
  insert into public.prescription_items (prescription_id, position, medicine, dose, frequency, duration, instructions) values
    (rx_kiran, 1, 'Yogaraj guggulu', '2 tablets', 'Twice a day', '21 days', 'After food'),
    (rx_kiran, 2, 'Mahanarayan taila', 'Local application', 'Twice a day', '21 days', 'Massage gently, then hot fomentation');

  insert into public.pharmacy_handoffs (prescription_id, created_at) values
    (rx_yday, now() - interval '18 hours'), (rx_yday, now() - interval '17 hours'), (rx_kiran, now() - interval '15 hours');

  -- ------------------------------------------------------------ documents (files are written by local/start.mjs)
  insert into public.documents (patient_id, appointment_id, source, storage_path, file_name, mime_type, size_bytes, created_at) values
    (p_geetha, a_yday, 'whatsapp', 'demo/geetha-blood-report.pdf', 'Blood report.pdf', 'application/pdf', 900, now() - interval '2 days'),
    (p_geetha, a_now, 'whatsapp', 'demo/geetha-old-prescription.pdf', 'Old prescription.pdf', 'application/pdf', 900, now() - interval '1 day');

  -- ------------------------------------------------------------ follow-up / support queue
  insert into public.requests (type, status, contact_id, patient_id, appointment_id, message, created_at)
    values ('follow_up', 'open', c1, p_geetha, a_yday, 'Acidity is better but I still feel bloated at night. Should I continue the churna?', now() - interval '3 hours')
    returning id into r_followup;
  insert into public.requests (type, status, contact_id, patient_id, appointment_id, message, created_at)
    values ('payment_issue', 'open', c3, p_ravi, a_expired, 'Payment received after the hold expired; slot was no longer free. Refund needed. Payment pay_demo_late, ₹400.', now() - interval '3 hours');
  insert into public.requests (type, status, contact_id, patient_id, appointment_id, message, created_at)
    values ('reschedule', 'in_progress', c2, p_prakash_m, a_tomorrow, 'Can we move tomorrow''s appointment to the evening?', now() - interval '1 hour');
  insert into public.requests (type, status, contact_id, message, created_at, resolved_at, resolution_note, assigned_to)
    values ('support', 'resolved', c2, 'How do I join the video call?', now() - interval '2 days', now() - interval '2 days' + interval '20 min', 'Explained the Meet link', u_desk)
    returning id into r_support;
  insert into public.request_replies (request_id, author, body, created_at)
    values (r_support, u_desk, 'Tap the "Join consultation" button in the confirmation message at your appointment time. No app login is needed.', now() - interval '2 days' + interval '15 min');

  -- ------------------------------------------------------------ genuine feedback
  insert into public.feedback (appointment_id, rating, comment, created_at) values
    (a_yday, 5, 'Doctor listened patiently and explained everything in Kannada.', now() - interval '18 hours'),
    (a_3days, 4, null, now() - interval '2 days'),
    (a_kiran_yday, 3, 'Call started 10 minutes late.', now() - interval '16 hours');
end $$;
