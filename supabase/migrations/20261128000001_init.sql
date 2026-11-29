-- Patient education video generator: core schema.
-- Stores the minimum patient data needed: a display name and a procedure.

create table public.procedures (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  slug             text not null unique check (slug ~ '^[a-z0-9-]+$'),
  description      text not null default '',
  -- Structured, versioned educational content. NULL means "coming soon".
  approved_content jsonb,
  default_script   text,
  created_at       timestamptz not null default now()
);

create table public.video_jobs (
  id                         uuid primary key default gen_random_uuid(),
  patient_name               text not null check (char_length(patient_name) between 1 and 60),
  procedure_id               uuid not null references public.procedures (id) on delete restrict,
  procedure_slug             text not null,
  language                   text not null check (language ~ '^[a-z]{2,3}$'),
  script_length              text not null check (script_length in ('standard', 'short')),
  script                     text not null check (char_length(script) <= 2000),
  script_segments            jsonb not null,
  script_source              text not null check (script_source in ('llm', 'template')),
  script_note                text,
  script_revision            integer not null default 1 check (script_revision > 0),
  content_version            text not null,
  content_review_status      text not null check (content_review_status in ('sample_unreviewed', 'clinician_approved')),
  status                     text not null default 'script_ready' check (status in (
                               'script_ready', 'queued', 'generating_audio', 'generating_video',
                               'assembling', 'finalising', 'completed', 'failed')),
  stages                     jsonb not null,
  error_message              text,
  error_stage                text check (error_stage in ('retrieve', 'script', 'narration', 'video', 'assembly', 'finalise')),
  is_demo                    boolean not null default true,
  idempotency_key            uuid not null unique,
  approved_at                timestamptz,
  -- *_url columns hold private storage object keys, never public URLs.
  audio_url                  text,
  audio_alignment            jsonb,
  audio_duration_seconds     numeric(7, 2),
  video_provider             text,
  provider_job_id            text,
  provider_submit_started_at timestamptz,
  provider_poll_count        integer not null default 0,
  next_poll_at               timestamptz,
  doctor_video_url           text,
  video_url                  text,
  share_token                text unique,
  share_expires_at           timestamptz,
  lock_token                 uuid,
  lock_expires_at            timestamptz,
  simulate_failure_stage     text check (simulate_failure_stage in ('narration', 'video', 'assembly')),
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  -- Nothing past review may exist without a recorded approval.
  constraint approval_required check (status = 'script_ready' or approved_at is not null),
  constraint completed_has_video check (status <> 'completed' or video_url is not null)
);

create index video_jobs_created_at_idx on public.video_jobs (created_at desc);
create index video_jobs_procedure_idx on public.video_jobs (procedure_id);
create index video_jobs_active_idx on public.video_jobs (status)
  where status in ('queued', 'generating_audio', 'generating_video', 'assembling', 'finalising');

create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger video_jobs_set_updated_at
  before update on public.video_jobs
  for each row execute function public.set_updated_at();

-- Row Level Security with no policies: the anon and authenticated roles can read
-- and write nothing. Only the server's service-role / secret key has access.
alter table public.procedures enable row level security;
alter table public.video_jobs enable row level security;
revoke all on public.procedures, public.video_jobs from anon, authenticated;
grant select, insert, update, delete on public.procedures, public.video_jobs to service_role;
