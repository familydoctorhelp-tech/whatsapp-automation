-- Private bucket for patient reports / old prescriptions (SOW 3.9).
-- No storage policies on purpose: only server code (service role) reads or writes files,
-- after checking access against public.documents (which is protected by RLS).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'documents', 'documents', false, 16777216,
  array['application/pdf', 'image/jpeg', 'image/png', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/amr', 'audio/wav', 'audio/x-m4a']
)
on conflict (id) do update set allowed_mime_types = excluded.allowed_mime_types;
