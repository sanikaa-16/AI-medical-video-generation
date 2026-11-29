# Clearlyy — personalised patient education videos

A clinic-facing web app: staff enter a patient's name, procedure and language, review a script, approve it, and get a vertical captioned video with a virtual doctor and supporting visuals.

> **Not for real patients.** All procedure content is unreviewed sample text (including the Hindi and Kannada translations). This project is **not** HIPAA compliant (or compliant with any other health-data law) and needs security, privacy, contractual and clinical review before real use. Use fictional patient details.

## Quick start (demo mode, no accounts or keys)

Requires Node.js 20.9 or newer. FFmpeg is installed automatically by `npm install`.

```bash
cd clearlyy_medical_care
npm install
npm run dev
```

Open <http://localhost:3000>, choose **New video**, enter a fictional name, generate the script, approve it, and watch the stages run.

In demo mode the **script is personalised** but the **video is a pre-made sample**: an illustrated presenter with a mouth that opens and closes to loudness. It is not AI generated and not lip synced. The app and the video are labelled accordingly. English and Hindi samples use macOS system voices; the Kannada sample has captions but no voice. Apple restricts commercial use of those voices, so replace the samples before distributing them.

To demonstrate failure handling, open **Demo testing controls** on the review screen.

Production build:

```bash
npm run build
npm run start
```

Both servers listen on your network, not only on this computer. Set `CLINIC_ACCESS_PASSWORD` if others share the network.

## Modes

| | Demo (`DEMO_MODE=true`, default) | Real (`DEMO_MODE=false`) |
|---|---|---|
| Script | GPT if a key is set, otherwise template | Same |
| Narration | Pre-recorded sample | ElevenLabs |
| Doctor video | Pre-built sample | Pruna lip sync from your portrait |
| Captions and animations | Already in the sample | FFmpeg on this server |
| Cost | None (or LLM tokens if a key is set) | Paid |

Each job remembers the mode it was created in. A demo job never spends video credits, and a real job will not run while `DEMO_MODE=true`. Real mode with missing settings shows what is missing and blocks generation; it never silently falls back to demo.

## Keys you need

| Key / setting | Needed for | Required? | Where to get it |
|---|---|---|---|
| `OPENAI_API_KEY` | AI script drafting | Optional | <https://platform.openai.com> → API keys |
| `ELEVENLABS_API_KEY` | Narration | Real mode | <https://elevenlabs.io> → API keys |
| `VIDEO_PROVIDER_API_KEY` | Doctor video (Pruna) | Real mode | <https://dashboard.pruna.ai> → API Keys |
| `ELEVENLABS_VOICE_ID` | Narration voice | Real mode | ElevenLabs → Voices → copy voice ID |
| Doctor portrait file | Video | Real mode | Your own, with written permission or a licence |
| `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Hosted database and storage | Optional | Supabase → Settings → API Keys |
| `CLINIC_ACCESS_PASSWORD` | Staff access | Real mode | Choose a long random one |

## Configuration

```bash
cp .env.example .env.local
```

Edit `.env.local`, then restart the server. Every variable is explained in [.env.example](.env.example). Never commit `.env.local`.

### 1. Supabase (optional)

Without it, records go to `.data/db.json` and media to `.data/media/` (one server process only).

1. Create a project.
2. In **SQL Editor**, run these files in order: [001 schema](supabase/migrations/20261128000001_init.sql), [002 storage](supabase/migrations/20261128000002_storage.sql), then [seed](supabase/seed.sql).
   With the CLI instead: `supabase init`, `supabase link --project-ref <ref>`, `supabase db push --include-seed`.
3. Put the project URL in `NEXT_PUBLIC_SUPABASE_URL` and the **secret / service_role** key in `SUPABASE_SERVICE_ROLE_KEY`.
4. Confirm the `patient-media` bucket is **private**.

After editing the knowledge file, run `npm run db:seed:generate` and run the seed again.

### 2. OpenAI (script drafting, optional)

1. Sign in at <https://platform.openai.com>, add API credit (billed separately from a ChatGPT subscription), and create an API key.
2. Set `OPENAI_API_KEY`. `LLM_MODEL` defaults to `gpt-6.2-sol`.
3. Run `npm run check:apis`, restart the app and generate a script. The review screen should say **AI draft**.

The greeting is fixed wording from the knowledge file, so the model writes only what follows and is never sent the patient name. Requests use `store: false`. If the API fails or the draft breaks a safety check, the template is used and the review screen says why.

### 3. ElevenLabs narration

1. Create an API key with Text to Speech access.
2. Set `ELEVENLABS_API_KEY` and `ELEVENLABS_VOICE_ID`. Pick a warm voice and listen to it in each language; use `ELEVENLABS_VOICE_ID_HI` / `_KN` if needed.

### 4. Doctor video (Pruna)

1. At <https://dashboard.pruna.ai>, accept the terms under **API Keys**, add billing or credits, set a monthly usage limit, and create a key.
2. Set `VIDEO_PROVIDER=pruna`, `VIDEO_PROVIDER_API_KEY=<key>`, `VIDEO_PROVIDER_MODEL_ID=p-video-avatar`.
3. Save a portrait to `assets/doctor/reference.png`: 9:16, front facing, head and shoulders, plain background, a person you have the right to use. Then run:

```bash
npm run doctor:prepare    # macOS 14+: puts the doctor on a green screen, locally
```

This writes `reference-green.png`, which the app then uses so animations can appear behind the doctor. On other systems, supply that file yourself on solid #00B140. Without a green background the app falls back to illustration cards with the doctor in a circle (`DOCTOR_FACE_CROP` adjusts the circle). Portrait files are ignored by git.

At list price a 20–25 s video costs about US$0.50–0.63 and a 40–65 s video about US$1.00–1.63 (720p), plus narration. ElevenLabs video remains available with `VIDEO_PROVIDER=elevenlabs` on a Pro plan.

### 5. First real run (spend as little as possible)

```bash
npm run check:apis      # read-only checks, no generation credits
```

Then set in `.env.local`:

```
DEMO_MODE=false
CLINIC_ACCESS_PASSWORD=<long password>
ALLOW_UNREVIEWED_SAMPLE_CONTENT=true   # testing with fictional patients only
```

Restart, create **one short English** video, check your Pruna and ElevenLabs usage, watch the whole result, and only then try the long version and other languages. Keep the app running while it generates: Pruna deletes results within an hour. Sample-content videos are watermarked "SAMPLE CONTENT · NOT CLINICALLY REVIEWED".

For real clinical content, a clinician must approve the knowledge file; then set its `review.status` to `clinician_approved` with name and date.

### Share links and QR codes on a phone

Set `APP_BASE_URL` to an address the phone can reach (for local testing, `http://<your-computer-ip>:3000`; for patients, an HTTPS domain).

## Commands

| Command | Does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm run start` | Production |
| `npm run typecheck` / `npm run lint` | Static checks |
| `npm run test` | Unit, SQL and pipeline tests (no network, no keys; takes about a minute) |
| `npm run test:e2e` | Full demo workflow against a running server (`BASE_URL`, default port 3000) |
| `npm run verify` | typecheck, lint, test, build |
| `npm run check:apis` | Read-only credential checks |
| `npm run doctor:prepare` | Green-screen version of your doctor portrait |
| `npm run assets:scenes` / `assets:visuals` / `assets:demo` | Rebuild animations / illustrations / demo samples (samples need macOS `say` for voice; several minutes) |
| `npm run db:seed:generate` | Rebuild `supabase/seed.sql` |

## Architecture

See [API_INTEGRATION_MAP.md](API_INTEGRATION_MAP.md) for every external call.

```
Browser (React) ── HTTPS ──► Next.js route handlers ──► lib/jobs.ts (actions)
                                                         │
                     lib/pipeline.ts (state machine) ◄───┘
                       ├─ Repository: Supabase | local JSON
                       ├─ Storage:    Supabase | local files
                       ├─ ElevenLabs text-to-speech
                       ├─ VideoProvider: Pruna | ElevenLabs | Demo
                       └─ FFmpeg assembler (local)
```

### Job lifecycle

```
script_ready ──approve──► queued ► generating_audio ► generating_video ► assembling ► finalising ► completed
                                          └──────────────┴──── any step ────┴──► failed ─► retry | edit script
```

### Design decisions worth explaining

| Decision | Why | Trade-off |
|---|---|---|
| State machine stored in the database, no queue | Survives refreshes and restarts without Redis | Needs a long-running server; progress is checked every few seconds |
| Time-limited lease with fenced writes | Only one worker processes a job; a stalled one cannot overwrite | Recovery waits up to 90 s for the lease to expire |
| Record "submit started" before the paid video call | A crash or timeout can never cause an automatic second charge | Staff must check and press Retry in that rare case |
| Idempotency key + unique column; conditional status updates | Double clicks cannot create duplicate jobs or approvals | — |
| Script stored as sections | Captions and visuals stay aligned after editing | Staff edit by section, and cannot add new sections |
| Fixed greeting, added by the server | Consistent reassurance; patient name is not sent to the model | The greeting does not vary |
| Template fallback plus deterministic guardrails | Predictable output; rejects invented numbers | Guardrails cannot judge clinical accuracy; human review is mandatory |
| Provider interface | A different video vendor is one new adapter | Capabilities differ, so each declares what it accepts |
| Repository and storage interfaces with local versions | Runs with no accounts | Local version is single-process |
| One narration, one doctor video | One paid job per video, consistent presenter | A failed or unwanted video is paid again in full |
| Doctor generated on green, animations added locally | Free, predictable, non-graphic animations that follow the narration | Edge quality depends on the green staying clean |
| Share link created only on request | Nothing is published before staff watch it | One extra click |
| Dependencies kept small | Easier to maintain | Plain CSS and hand-written components |

### Changes from the suggested structure

- Staff screens are in `app/(staff)/` so the patient share page has no staff navigation. URLs are unchanged.
- Review has its own route, `/review/[id]`; progress and results share `/results/[id]`.
- `/api/audio` and `/api/video` are omitted: they are pipeline stages, so no client can skip approval or spend credits directly.
- Added `lib/pipeline.ts`, `lib/jobs.ts`, `lib/db/`, `lib/video-providers/`, `lib/captions.ts`.
- `video_jobs` has extra columns for approval, stages, leasing, provider tracking and sharing. `audio_url` and `video_url` hold private storage keys.

## Project structure

```
app/
  (staff)/dashboard, generate, review/[id], results/[id], history
  share/[token]/            patient view
  api/                      scripts, generate, jobs, media, share
components/                 UI (form, review, progress, player, history, share)
lib/
  jobs.ts pipeline.ts stages.ts
  script-generator.ts llm.ts procedure-content.ts
  elevenlabs.ts elevenlabs-http.ts
  video-provider.ts video-providers/{pruna,elevenlabs,demo}.ts video-models.ts
  video-assembler.ts green-screen.ts captions.ts ffmpeg.ts
  db/ storage.ts supabase.ts
  config.ts validation.ts http.ts media-response.ts share.ts
knowledge/                  one JSON file per available procedure
types/                      patient, procedure, video-job
supabase/migrations/, seed.sql
assets/                     demo samples, scenes, visuals, fonts (SIL OFL), doctor
scripts/  tests/
proxy.ts                    staff password
instrumentation.ts          background job ticker
```

## Security and reliability

Implemented: keys only on the server; input validation; JSON-only writes with origin check; optional shared password (mandatory in real mode); private storage with random paths; unguessable, expiring, revocable share links; patient page shows no name or record details; security headers; errors stored on jobs; duplicate-submission protection; row level security with no public policies.

**Missing before any real use:** per-user sign-in and roles, audit logs, rate limiting, patient consent capture, data retention and deletion (there is no delete button), encryption and residency review, vendor data agreements, monitoring and backups. The video itself speaks the patient's name, so anyone with the link learns it. With Supabase, a revoked link may still play for up to 5 minutes through an already issued signed URL.

## Feature status

**Working and tested locally:** dashboard, form and validation, template script in three languages and two lengths, edit and approve, progress with real stored status, failure and retry, history, player, download, share link, QR code, duplicate prevention, refresh and restart resilience, local storage, FFmpeg assembly with captions, SQL schema and seed (in-process Postgres).

**Demo only (simulated):** narration, doctor video, assembly stages and the result video.

**Built and mock-tested; live runs needed:** GPT drafting (also run live by the project owner), ElevenLabs narration, Pruna video, ElevenLabs video, Supabase.

**Available:** Knee Replacement and Gallbladder Removal (both unreviewed sample content).

**Not available:** Cataract Surgery, Hernia Repair and Angioplasty are listed as coming soon. To add one:

1. Write `knowledge/<slug>.json` and register it in `lib/db/local-repository.ts`.
2. Mark it `available` in `lib/catalogue.ts`.
3. Add any new visuals to `scripts/render-scenes.ts`, `scripts/render-illustrations.ts` and the visual list in `types/procedure.ts` and `lib/procedure-content.ts`.
4. Add a sample greeting in `scripts/build-demo-assets.ts`, then run `npm run assets:scenes`, `assets:visuals`, `assets:demo -- <slug>` and `db:seed:generate`. With Supabase, run the new seed.

## Known limitations

1. Real narration and video are unproven until you run them with your accounts.
2. Pruna's lip-sync quality (especially Hindi and Kannada from uploaded audio), any account duration limit, and how well it preserves the green background are unverified.
3. The ElevenLabs alternative accepts at most 59.7 s of audio on `creatify-aurora-2`, below the 65 s long target.
4. Output from 720p video is upscaled to 1080×1920. `1080p` costs more.
5. Script lengths are estimated from word counts; the actual narration length is shown on the progress screen.
6. There is one demo sample per procedure, language and length; their wording is generic.
7. Assembly is CPU heavy; on a busy laptop it can take longer than the video lasts.
8. Deploy on a server or container that stays running, not short-lived serverless functions.
9. The bundled FFmpeg binary is a non-redistributable build; see the API map.
10. Illustrations are simple placeholders and need clinical review or replacement.

## Troubleshooting

| Symptom | Check |
|---|---|
| "Real generation is blocked" | The banner lists missing settings |
| Pruna 401 / 402 / 403 | Key, billing and accepted terms in the Pruna dashboard |
| Green edges around the doctor | Re-run `npm run doctor:prepare`; check the portrait has no green clothing |
| `FFmpeg is not available` | Reinstall, or set `FFMPEG_PATH` (needs libass and libx264) |
| "Procedure was not found" with Supabase | Run the seed file |
| QR code does not open on a phone | Set `APP_BASE_URL` |
| 503 about a password | Set `CLINIC_ACCESS_PASSWORD` in real mode |

Your home directory is currently a Git repository. Before committing this project, run `git init` inside this folder so unrelated personal files cannot be added.
