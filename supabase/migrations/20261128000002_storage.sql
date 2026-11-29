-- Private bucket for narration and video files. No storage policies are added, so
-- only the server key can access it; patients receive short-lived signed URLs.
insert into storage.buckets (id, name, public)
values ('patient-media', 'patient-media', false)
on conflict (id) do update set public = false;
