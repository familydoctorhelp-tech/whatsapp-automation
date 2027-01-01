-- Add optional WhatsApp number on doctors so they receive booking confirmation alerts.
alter table public.doctors
  add column if not exists whatsapp_number text check (whatsapp_number ~ '^[0-9]{10,15}$');
