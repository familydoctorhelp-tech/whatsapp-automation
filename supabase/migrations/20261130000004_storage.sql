-- Private bucket for patient reports / old prescriptions (SOW 3.9).
-- No storage policies on purpose: only server code (service role) reads or writes files,
-- after checking access against public.documents (which is protected by RLS).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 16777216, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;
