# API Integration Map

Every external API the application calls, where it is called from, and what has and has not been verified.

**Documentation checked:** 27–28 November 2026.

## How to read the status labels

| Label | Meaning |
|---|---|
| **Documented** | Confirmed in official documentation, the vendor's OpenAPI specification, or the installed official SDK's source. |
| **Mock-tested** | The app's request and response handling is tested against a simulated network. |
| **UNVERIFIED** | Could not be confirmed. Check it before relying on it. |

**No call in this project has been made against a live paid API**, because no credentials were available. "Documented" and "Mock-tested" do not mean "proven with your account".

---

## 1. API flow: from "Generate" to the final video

```
Browser                         Server (Next.js)                          External service
───────                         ────────────────                          ────────────────
[Generate script]
  POST /api/scripts ──────────► validate input (zod)
                                reuse job if idempotency key exists ────► Supabase: SELECT video_jobs
                                load procedure content ─────────────────► Supabase: SELECT procedures
                                draft script ───────────────────────────► (1) OpenAI Responses API  [optional]
                                  └ rejected/unavailable → template
                                save job "script_ready" ────────────────► Supabase: INSERT video_jobs
  ◄─ job; open /review/{id}

[Edit / Save]
  PATCH /api/scripts/{id} ────► conditional update on revision ─────────► Supabase: PATCH

[Approve]
  POST /api/generate ─────────► check revision + confirmation
                                "script_ready" → "queued" (atomic) ─────► Supabase: PATCH
  ◄─ 202                        after(): advanceJob()
                                  take processing lease ────────────────► Supabase: PATCH (lock)
                                  narration ────────────────────────────► (2) ElevenLabs TTS with timestamps
                                  store narration.mp3 ──────────────────► Supabase Storage: upload
                                  check narration length limit
                                  record "submit started"
                                  upload portrait and narration ────────► (3) Pruna POST /v1/files ×2
                                  submit video ─────────────────────────► (3) Pruna POST /v1/predictions
                                  save provider job id
[Every 2 s]
  GET /api/jobs/{id} ─────────► return stored status
                                if poll is due (≥5 s apart) ────────────► (4) Pruna GET /v1/predictions/status/{id}
                                succeeded → download ───────────────────► (5) Pruna GET generation_url
                                store doctor.mp4 ───────────────────────► Supabase Storage: upload
                                key out green, add animations and
                                captions with FFmpeg (LOCAL process)
                                store final.mp4 ────────────────────────► Supabase Storage: upload
                                status "completed"
[Video player]
  GET /api/media/{id}/video ──► signed URL (302) ───────────────────────► Supabase Storage: sign
[Create share link]
  POST /api/jobs/{id}/share ──► random token; QR drawn LOCALLY
Patient opens /share/{token} ─► GET /api/share/{token}/video ───────────► Supabase Storage: sign
```

A background ticker ([instrumentation.ts](instrumentation.ts)) also calls the pipeline every 5 seconds, so jobs progress with no page open and resume after a restart.

**In demo mode** calls (2)–(5) are replaced by local sample files. Call (1) still happens if `OPENAI_API_KEY` is set; set `SCRIPT_PROVIDER=template` to prevent it. If Supabase is not configured, all Supabase calls are replaced by local files.

---

## 2. Summary

| # | Service | Call | Called from | Sync/async | Paid? |
|---|---|---|---|---|---|
| A | OpenAI (GPT) | `POST /v1/responses` | `lib/llm.ts` → `generateSegmentsWithOpenAI` | Synchronous | Yes, per token |
| B | ElevenLabs TTS | `POST /v1/text-to-speech/{voice_id}/with-timestamps` | `lib/elevenlabs.ts` → `synthesiseNarration` | Synchronous | Per character |
| C1 | Pruna (video) | `POST /v1/files` | `lib/video-providers/pruna.ts` → `uploadToPruna` | Synchronous | Not billed per file |
| C2 | Pruna (video) | `POST /v1/predictions` | same file → `submit` | Asynchronous job | Per second of video |
| C3 | Pruna (video) | `GET /v1/predictions/status/{id}` | same file → `getStatus` | Poll | — |
| C4 | Pruna (video) | `GET {generation_url}` | same file → `download` | Synchronous | — |
| C-alt | ElevenLabs Video (not default) | `/v1/flows/video` | `lib/video-providers/elevenlabs.ts` | Asynchronous job | **Pro plan or above** |
| D | Supabase | REST + Storage | `lib/db/supabase-repository.ts`, `lib/storage.ts` | Synchronous | Free tier exists |
| E | FFmpeg | **Local program, not an API** | `lib/video-assembler.ts` | Local child process | No |
| F | QR code | **Local library, not an API** | `lib/share.ts` | In-process | No |

---

## A. LLM API: OpenAI GPT (script drafting and personalisation)

| Item | Detail |
|---|---|
| 1. Provider | OpenAI |
| 2. Documentation | [Create a response](https://developers.openai.com/api/reference/resources/responses/methods/create) · [Structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs) · [Models](https://developers.openai.com/api/docs/models) · [Pricing](https://developers.openai.com/api/docs/pricing) |
| 3. Endpoint | `https://api.openai.com/v1/responses` |
| 4. Method | `POST` |
| 5. Authentication | `Authorization: Bearer <key>` |
| 6. Environment | `OPENAI_API_KEY`, `LLM_MODEL` (default `gpt-6.2-sol`), `SCRIPT_PROVIDER` (`auto` or `template`) |
| 9. File | [lib/llm.ts](lib/llm.ts), validated by [lib/script-generator.ts](lib/script-generator.ts) |
| 10. Function | `generateSegmentsWithOpenAI()` called by `generateScript()` |
| 11. Workflow stage | Stage 2, "Generating personalised script", during `POST /api/scripts` |
| 14. Sync/async | Synchronous (the staff member waits) |

Request fields were checked against the type definitions of the installed official SDK (`openai` 7.65.0).

**7. Request payload**

```json
{
  "model": "gpt-6.2-sol",
  "instructions": "<writing rules: only approved facts, no numbers, do not greet or use names>",
  "input": "<JSON: language, procedure, target length, fixed opening, sections[] without the greeting>",
  "max_output_tokens": 8000,
  "store": false,
  "reasoning": { "effort": "low" },
  "text": {
    "format": {
      "type": "json_schema",
      "name": "narration_script",
      "strict": true,
      "schema": {
        "type": "object",
        "properties": {
          "segments": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": { "sectionId": { "type": "string" }, "text": { "type": "string" } },
              "required": ["sectionId", "text"],
              "additionalProperties": false
            }
          }
        },
        "required": ["segments"],
        "additionalProperties": false
      }
    }
  }
}
```

`reasoning` is sent only for `gpt-5*` and `gpt-6*` models.

**8. Response payload** (fields the app reads)

```json
{
  "status": "completed",
  "output": [{
    "type": "message",
    "content": [{ "type": "output_text", "text": "{\"segments\":[{\"sectionId\":\"preparation\",\"text\":\"Your care team will …\"}]}" }]
  }]
}
```

The SDK joins the text parts into `output_text`. A refusal arrives as a content part with `"type": "refusal"`; a cut-off answer has `"status": "incomplete"` with `incomplete_details.reason`.

**12. Data passed:** language, procedure name, target duration, the fixed greeting (with `[name]` in place of the name), and for each remaining section its approved points and reference wording. **The patient's name is not sent.** The greeting is the knowledge-base wording, added by the server, which also inserts the name (tested in `tests/unit.test.ts`).

**13. Output received:** one text segment for each section after the greeting.

**15. Errors and retries:** the SDK retries connection errors, 408, 409, 429 and 5xx twice with backoff; 60 s timeout per attempt. Any error, refusal, incomplete answer, invalid JSON or failed guardrail falls back to the approved template, and the review screen says why. Guardrails (`validateModelSegments`): exact section order (no extra greeting), name placeholder only in the fixed greeting, no digits, no markup, requested writing system, length in range. These cannot judge clinical correctness; staff review does.

**16. Usage:** billed per token. `gpt-6.2-sol` was listed at US$2 per million input tokens and US$10 per million output tokens (reasoning tokens count as output). My estimate is about one to a few US cents per script; this was not measured. `gpt-6-luna` is cheaper, `gpt-6.2-astra` is the larger model.

**17. Access:** an OpenAI API account with credit. A ChatGPT subscription does not include API usage. `store: false` asks OpenAI not to keep the response for retrieval; review OpenAI's data retention terms separately.

**Status:** Documented, mock-tested. Quality of live output (especially Hindi and Kannada) is **UNVERIFIED**.

---

## B. ElevenLabs Text-to-Speech (narration)

| Item | Detail |
|---|---|
| 1. Provider | ElevenLabs |
| 2. Documentation | [Create speech with timing](https://elevenlabs.io/docs/api-reference/text-to-speech/convert-with-timestamps) · [Models](https://elevenlabs.io/docs/overview/models) · [Authentication](https://elevenlabs.io/docs/api-reference/authentication) · [Errors](https://elevenlabs.io/docs/eleven-api/resources/errors) |
| 3. Endpoint | `https://api.elevenlabs.io/v1/text-to-speech/{voice_id}/with-timestamps?output_format=mp3_44100_128` |
| 4. Method | `POST` |
| 5. Authentication | Header `xi-api-key` |
| 6. Environment | `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`, optional `ELEVENLABS_VOICE_ID_HI` / `_KN`, `ELEVENLABS_TTS_MODEL_EN` / `_HI` / `_KN`, `ELEVENLABS_BASE_URL` |
| 9. File | [lib/elevenlabs.ts](lib/elevenlabs.ts), HTTP and errors in [lib/elevenlabs-http.ts](lib/elevenlabs-http.ts) |
| 10. Function | `synthesiseNarration()` (body from `buildSpeechRequest()`), called by `narrationStep()` in `lib/pipeline.ts` |
| 11. Workflow stage | Stage 3, "Generating narration", only after approval |
| 14. Sync/async | One synchronous request inside an asynchronous background job |

**7. Request payload**

English and Hindi (`eleven_multilingual_v2`, which does not accept `language_code`):

```json
{
  "text": "<approved script>",
  "model_id": "eleven_multilingual_v2",
  "voice_settings": { "stability": 0.6, "similarity_boost": 0.75 }
}
```

Kannada (`eleven_v3`, because Multilingual v2 does not list Kannada):

```json
{ "text": "<approved script>", "model_id": "eleven_v3", "language_code": "kn" }
```

**8. Response payload**

```json
{
  "audio_base64": "<mp3>",
  "alignment": {
    "characters": ["H", "i"],
    "character_start_times_seconds": [0.0, 0.1],
    "character_end_times_seconds": [0.1, 0.2]
  },
  "normalized_alignment": { "…": "same shape" }
}
```

`alignment` may be null.

**12. Data passed:** the approved script, **including the patient's name**.

**13. Output:** MP3 audio (stored as `jobs/{jobId}/narration.mp3`) and character timings used to synchronise captions. If timings are missing or do not match the text, captions are timed by estimate and the job says so.

**15. Errors and retries:** up to 3 attempts, exponential backoff, for HTTP 429 and 5xx. Timeouts are **not** retried automatically (the request may already have been charged). 401/402/403 produce a readable message stored on the job. Manual Retry reuses stored audio if it exists.

**16. Usage:** billed per character. The [API pricing page](https://elevenlabs.io/pricing/api) listed about US$0.08 per 1,000 characters for both v2 Multilingual and v3. A standard script is under 1,500 characters (the app's hard limit), typically around half that. Confirm current rates.

**17. Access:** the models page does not tie these models to a tier, but ElevenLabs states that voice-library voices are not available through the API on the free tier. 192 kbps MP3 needs Creator or above (the app uses 128 kbps).

**Status:** Documented, mock-tested. **UNVERIFIED:** pronunciation quality for Hindi and Kannada with your chosen voice; whether `eleven_v3` returns alignment for Kannada text; names written in Latin letters inside Indian-language scripts.

---

## C. Video generation: Pruna P-Video-Avatar (talking doctor, default)

| Item | Detail |
|---|---|
| 1. Provider | Pruna AI |
| 2. Documentation | [Model guide](https://docs.api.pruna.ai/guides/models/p-video-avatar) · [Quickstart (files, polling, errors)](https://docs.api.pruna.ai/guides/quickstart) · [Model reference](https://docs.pruna.ai/en/stable/docs_pruna_endpoints/performance_models/p-video-avatar.html) · [Product page](https://www.pruna.ai/p-video-avatar) · [Terms](https://docs.api.pruna.ai/terms) |
| 3. Base URL | `https://api.pruna.ai` |
| 5. Authentication | Header `apikey` |
| 6. Environment | `VIDEO_PROVIDER=pruna`, `VIDEO_PROVIDER_API_KEY`, `VIDEO_PROVIDER_MODEL_ID=p-video-avatar`, `VIDEO_PROVIDER_RESOLUTION`, `VIDEO_MAX_AUDIO_SECONDS`, `VIDEO_TIMEOUT_MINUTES`, `DOCTOR_REFERENCE_IMAGE_PATH` |
| 9. File | [lib/video-providers/pruna.ts](lib/video-providers/pruna.ts), interface in [lib/video-provider.ts](lib/video-provider.ts), limits in [lib/video-models.ts](lib/video-models.ts) |
| 11. Workflow stage | Stage 4, "Generating doctor video" |

### Why Pruna was chosen

Pay per use with no required subscription, the lowest list price among the options compared, accepts our own narration audio, output shape follows the input image (so 9:16 stays 9:16), and videos long enough for both lengths. Its quality was **not** independently verified or tested here.

### Verification

| Question | Finding | Status |
|---|---|---|
| Image and audio together? | `image` is required; `audio` conditions the video and overrides any script | Documented |
| Longer videos? | "Up to 3 minute video"; the reference recommends under 3 minutes | Documented by Pruna. **Any account-level limit is UNVERIFIED**; third-party hosts list shorter caps |
| Vertical output? | Aspect ratio follows the input image | Documented |
| Resolution and price? | 720p US$0.025/s, 1080p US$0.045/s | Documented |
| Prompt? | `video_prompt` | Documented |
| Rate limit? | The model guide says 50 requests/minute (the quickstart's general video limit is 30) | Documented, sources differ |
| Hindi / Kannada lip sync from uploaded audio? | The language list covers built-in voices only (includes Hindi, not Kannada) | **UNVERIFIED** |
| Accepted audio formats and sizes? | The example uses MP3, which the app sends | Limits UNVERIFIED |
| Green background preserved? | Expected from a first-frame image model; the prompt asks for a still background | **UNVERIFIED** |
| Data retention? | Terms: files, prompts and outputs deleted within an hour; inference-provider copies within 7 days | Documented |

### C1. Upload (twice: portrait, narration)

`POST /v1/files`, `multipart/form-data` with field `content`.

```json
{ "id": "file-abc123", "urls": { "get": "https://api.pruna.ai/v1/files/file-abc123" } }
```

Function `uploadToPruna()`. Retries 429 and 5xx. A failure here creates no prediction, so nothing is billed. Uploads are temporary.

### C2. Submit

`POST /v1/predictions` with headers `Model: p-video-avatar`, `Content-Type: application/json`. Function `submit()` (body from `buildPredictionBody()`), called by `submitVideo()` in `lib/pipeline.ts`.

```json
{
  "input": {
    "image": "https://api.pruna.ai/v1/files/<portrait>",
    "audio": "https://api.pruna.ai/v1/files/<narration>",
    "resolution": "720p",
    "video_prompt": "A friendly doctor looks directly into the camera and speaks calmly …",
    "disable_safety_filter": false,
    "disable_prompt_upsampling": true
  }
}
```

The safety filter is switched **on** explicitly (the documented default disables it). Prompt rewriting by a third party is switched off.

Response (abridged): `{ "id": "…", "get_url": "https://api.pruna.ai/v1/predictions/status/…" }`

**12. Data passed:** the doctor portrait and the narration, which speaks the patient's name.

**15. Errors:** only 429 is retried. Other 4xx means rejected (safe to retry later). A timeout or 5xx may have created a billable job, so the app never resubmits on its own; staff check the Pruna dashboard before pressing Retry. No idempotency key is documented.

### C3. Poll

`GET /v1/predictions/status/{id}` → `status` is `starting`, `processing`, `succeeded`, `failed` or `canceled`.

```json
{ "status": "succeeded", "generation_url": "https://api.pruna.ai/v1/predictions/delivery/…" }
```

Failures include `message`, `error`, `moderation`, `status_code`. Polled every 5 s, backing off to 60 s; times out after `VIDEO_TIMEOUT_MINUTES`, and Retry resumes the same id.

### C4. Download

`GET {generation_url}` with `apikey` (sent only to `api.pruna.ai`). Saved to our storage immediately because outputs are deleted within an hour. **Keep the app running while a video generates.**

**16. Usage (list price, 720p):** about US$0.50–0.63 for a 20–25 s video and US$1.00–1.63 for 40–65 s, plus ElevenLabs narration. Retries that create a new prediction are billed again.

**17. Access:** a Pruna account, accepted terms, an API key and a billing method or credits, at <https://dashboard.pruna.ai>.

**Status:** Documented, mock-tested. **Never run live.**

## C-alt. ElevenLabs Image & Video API (kept, not default)

Set `VIDEO_PROVIDER=elevenlabs`. It requires **Pro or above**; a pay-as-you-go account below Pro received `402 paid_plan_required` from this project's check on 28 November 2026. Requests: `POST /v1/flows/video` with `{ model_id, image: {type:"inline_base64", content_base64, mime_type}, audio: {…}, resolution }` → `{ id, status: "pending" }`; `GET /v1/flows/video/{id}` → status and a short-lived `content_url`. Authentication `xi-api-key`. [Create](https://elevenlabs.io/docs/api-reference/flows/video/create) · [Get](https://elevenlabs.io/docs/api-reference/flows/video/get) · [OpenAPI](https://api.elevenlabs.io/openapi.json)

### ElevenLabs verification findings

| Question | Finding | Status |
|---|---|---|
| Does the endpoint exist? | `POST /v1/flows/video` and `GET /v1/flows/video/{generation_id}` | Documented |
| Supported models? | `creatify-aurora-2` (default here) and `creatify-aurora`. The API also offers Seedance and Veo models, which this app does not use. | Documented |
| Image and audio references together? | Yes, both are **required** for Aurora | Documented |
| Audio-driven lip sync? | Yes: audio is "the speech audio to drive the character's lip movements" | Documented |
| Authentication? | `xi-api-key` | Documented |
| Plan? | The Image & Video API requires **Pro or above**; lower tiers get `402 paid_plan_required` | Documented, but the [Pay As You Go page](https://elevenlabs.io/docs/overview/administration/pay-as-you-go) says PAYG gives access to video APIs while also saying plan-level API tiers still apply. Whether a `payg` account below Pro can use it is **UNVERIFIED** |
| Duration limit? | Aurora 2: audio at most **59.7 s** (14.375 s at 2K, which the app does not offer). Original Aurora: none stated | Aurora 1 limit UNVERIFIED |
| Resolution? | Aurora 2: 480p, 720p, 1080p, 2K. Aurora: 480p, 720p | Documented |
| Prompt input? | **Not accepted** (the schema has no prompt field and forbids extra fields) | Documented |
| Aspect ratio / duration inputs? | **Not accepted.** Duration follows the audio | Documented. How output shape follows the image is UNVERIFIED |
| Facial expression control? | No parameter for it | Documented |
| Does the output contain the audio? | Expected but not stated. The assembler uses the narration file as the only audio track either way | UNVERIFIED |
| Credit cost? | "Varies by settings and duration"; no rate found in official docs | UNVERIFIED |
| Lip-sync quality in Hindi/Kannada, or on an illustrated image? | Not stated | UNVERIFIED |

`creatify-aurora-2` appears in the OpenAPI specification but was not listed on the capabilities page that was checked. If your account rejects it, set `VIDEO_PROVIDER_MODEL_ID=creatify-aurora`.

### C1. Submit

- **3–4.** `POST https://api.elevenlabs.io/v1/flows/video`
- **10.** `ElevenLabsVideoProvider.submit()` (body from `buildSubmitBody()`), called by `submitVideo()` in `lib/pipeline.ts`
- **14.** Asynchronous: returns an id immediately

**7. Request**

```json
{
  "model_id": "creatify-aurora-2",
  "image": { "type": "inline_base64", "content_base64": "<doctor portrait>", "mime_type": "image/png" },
  "audio": { "type": "inline_base64", "content_base64": "<narration>", "mime_type": "audio/mpeg" },
  "resolution": "720p"
}
```

Inline references are limited to 25 MB each. An optional `webhook` field exists and is not used.

**8. Response**

```json
{ "id": "JWr5N6X9ZTqf8jD2LmQb", "status": "pending" }
```

**12. Data passed:** the doctor portrait and the narration audio, which speaks the patient's name. The interface also accepts `prompt`, `aspectRatio` and `durationSeconds` for future providers; this model accepts none of them, so they are not sent.

**15. Errors and retries (protecting your credits)**

- Only HTTP 429 is retried automatically.
- Other 4xx: rejected, no job exists, safe to retry later.
- Timeout or 5xx: a billable job **may** exist. The app records "submission started" *before* calling, never resubmits on its own, and asks staff to check ElevenLabs history before pressing Retry. No idempotency key is documented for this endpoint.
- Model, resolution, image type and narration length are checked before spending.

### C2. Poll

- **3–4.** `GET https://api.elevenlabs.io/v1/flows/video/{generation_id}`
- **10.** `getStatus()`, called by `videoStep()`
- **7.** No body

**8. Response** (one of)

```json
{ "id": "…", "status": "pending" }
{ "id": "…", "status": "generating" }
{ "id": "…", "status": "completed", "content_url": "https://…", "content_mime_type": "video/mp4" }
{ "id": "…", "status": "failed", "failure_reason": "model_error", "error_message": "…" }
```

**15.** Every 10 s (the documented minimum for video), doubling after every sixth poll up to 60 s. Transient errors are retried at the next poll. After `VIDEO_TIMEOUT_MINUTES` (30) the job fails; Retry resumes checking the **same** id. A `failed` provider job clears the id so Retry submits a new one. ElevenLabs states failed generations are not charged.

### C3. Download

`GET {content_url}` — a signed URL that expires about an hour after the response. `download()` requires HTTPS, sends no API key, retries 3 times, and the file is copied to our storage immediately.

**16–17.** Pro plan or above (listed at US$99/month on the pricing page). Per-video credit cost **UNVERIFIED**: test with the short script first and check your usage page.

## Adding another provider

Implement `VideoProvider` (`submit`, `getStatus`, `download`, `capabilities`) in `lib/video-providers/`, register it in `getVideoProvider()` and `lib/video-models.ts`. The factory refuses a provider without image reference plus audio-driven lip sync.

---

## D. Supabase (database, storage, job status)

| Item | Detail |
|---|---|
| 1. Provider | Supabase |
| 2. Documentation | [REST API](https://supabase.com/docs/guides/api) · [API keys](https://supabase.com/docs/guides/getting-started/api-keys) · [Uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads) · [Signed URLs](https://supabase.com/docs/guides/storage/serving/downloads) |
| 3. Base URL | `https://<project-ref>.supabase.co` |
| 5. Authentication | Server key (`service_role` or `sb_secret_…`), sent by `supabase-js` in the `apikey` and `Authorization` headers |
| 6. Environment | `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`. `NEXT_PUBLIC_SUPABASE_ANON_KEY` is listed but unused |
| 9. Files | [lib/supabase.ts](lib/supabase.ts), [lib/db/supabase-repository.ts](lib/db/supabase-repository.ts), [lib/storage.ts](lib/storage.ts) |
| 14. Sync/async | Synchronous requests |
| 17. Access | A free project is enough to try it. Supabase says legacy `anon`/`service_role` keys are being deprecated in early 2027; new secret keys work in the same variable |

The URLs below were captured from the installed SDK using a simulated network.

### Database calls

| 10. Function | 4. Method and 3. path | 7. Sends → 8/13. receives | 11. When |
|---|---|---|---|
| `getProcedureBySlug` | `GET /rest/v1/procedures?select=…&slug=eq.{slug}` | slug → procedure with content | Script drafting, review, assembly |
| `createJob` | `POST /rest/v1/video_jobs?select=*` | **12.** job row (patient name, script) → row | Script saved |
| `getJob`, `getJobByIdempotencyKey`, `getJobByShareToken` | `GET /rest/v1/video_jobs?select=*&{column}=eq.{value}` | → row or null | Pages, polling, sharing |
| `listJobs` | `GET /rest/v1/video_jobs?select=*&order=created_at.desc&limit=n` | → rows | Dashboard, history |
| `listActiveJobIds` | `GET /rest/v1/video_jobs?select=id&status=in.(…)` | → ids | Background ticker |
| `getStats` | six `HEAD /rest/v1/video_jobs?select=id&…` with `Prefer: count=exact` | → counts | Dashboard |
| `updateJob` | `PATCH /rest/v1/video_jobs?id=eq.{id}&status=in.(…)&script_revision=eq.n&lock_token=eq.…` (conditions as needed) | changed columns → row, or nothing if a condition fails | Every status change |
| `acquireLock` | `PATCH /rest/v1/video_jobs?id=eq.{id}&or=(lock_expires_at.is.null,lock_expires_at.lt."{now}")` | lease → row if won | Before processing |

Example response row (abridged):

```json
[{ "id": "…", "patient_name": "Sanika", "status": "generating_video", "provider_job_id": "…", "is_demo": false }]
```

### Storage calls (private bucket `patient-media`)

| 10. Function | 4. Method and 3. path | 7/8. | 11. When |
|---|---|---|---|
| `put` | `POST /storage/v1/object/{bucket}/{key}` with `x-upsert: true` | file bytes → key | After narration, video, assembly |
| `get` | `GET /storage/v1/object/{bucket}/{key}` | → file bytes | Video submission, assembly |
| `size` | `POST /storage/v1/object/list/{bucket}` | folder + search → file list | Finalising |
| `signedUrl` | `POST /storage/v1/object/sign/{bucket}/{key}` | `{ "expiresIn": 300 }` → `{ "signedURL": "…" }` | Playback and download |
| (check script) | `GET /storage/v1/bucket/{bucket}` | → bucket settings | `npm run check:apis` |

**12.** Object keys are `jobs/{random uuid}/…`, so no patient data appears in paths.

**15. Errors and retries:** errors are raised with the Supabase message. A failure in a pipeline step marks the job failed with a safe message; Retry resumes from that step. Unique-violation `23505` on insert returns the existing job. Uploads use upsert so repeating a step is safe. If the database itself is unreachable the failure cannot be recorded; the lease expires and the job resumes later.

**16. Usage:** counts against your project's database, storage and egress quotas. A one-minute video is roughly 3–15 MB. The progress screen reads the job every 2 seconds.

**Status:** Documented. The SQL (schema, constraints, seed) is tested against an in-process Postgres. **UNVERIFIED against a live Supabase project**, including the `or=` lock filter. Run `npm run check:apis` and one demo generation after configuring.

---

## E. FFmpeg — local program, **not an API**

| Item | Detail |
|---|---|
| Source | `ffmpeg-static` npm package (downloads a binary at install; FFmpeg 6.0 here), or your own via `FFMPEG_PATH`. [FFmpeg documentation](https://ffmpeg.org/documentation.html) |
| Network / credentials / cost | None |
| Files | [lib/ffmpeg.ts](lib/ffmpeg.ts) (`runFfmpeg`, `probeDuration`), [lib/video-assembler.ts](lib/video-assembler.ts) (`assembleVideo`, `planVisuals`, `buildFilterGraph`), [lib/captions.ts](lib/captions.ts) |
| Stage | 5, "Adding captions and supporting visuals"; also audio length measurement in stage 3 |
| Input | doctor MP4, narration MP3, animated scenes (`assets/scenes`), generated `.ass` captions, bundled fonts, optional music |
| Output | 1080×1920 H.264/AAC MP4, 30 fps, capped near 1.8 Mbps, `faststart` |
| What it does | If the doctor video has a green background (`lib/green-screen.ts`), keys it out and places the doctor in front of a topic animation timed to each section. Otherwise shows illustration cards with the doctor in a circle. Burns in captions with libass; uses the narration as the only speech track |
| Execution | Child process with an argument array (no shell); 10-minute timeout |
| Errors | Non-zero exit marks the job failed; Retry re-assembles without re-buying audio or video |

Licence note: the downloaded binary is built with `--enable-gpl --enable-nonfree`. Do not redistribute it; supply a suitably licensed FFmpeg for a shipped product.

---

## F. QR code — local library, **not an API**

`qrcode` npm package, `QRCode.toDataURL()` in [lib/share.ts](lib/share.ts) (`getShareDetails`). Drawn on the server, so the secret link is never sent to a third party. Input: share URL. Output: PNG data URL. No credentials, cost or network.

---

## G. Read-only checks (`npm run check:apis`)

[scripts/check-apis.ts](scripts/check-apis.ts) spends no generation credits. Nothing here creates a video.

| Endpoint | Auth | Purpose | Documentation |
|---|---|---|---|
| `GET /v1/user/subscription` | `xi-api-key` | Plan tier and status | [Subscription](https://elevenlabs.io/docs/api-reference/user/subscription/get) |
| `GET /v1/models` | `xi-api-key` | TTS model supports each language | [Models](https://elevenlabs.io/docs/api-reference/models/list) |
| `GET /v2/voices?voice_ids=…` | `xi-api-key` | Voice IDs exist | [Voices](https://elevenlabs.io/docs/api-reference/voices/search) |
| Pruna `POST /v1/files` (tiny drawing) | `apikey` | Video key works; uploads are not billed predictions | [Quickstart](https://docs.api.pruna.ai/guides/quickstart) |
| `GET /v1/flows/video?page_size=1` (ElevenLabs provider only) | `xi-api-key` | Plan and permission | [OpenAPI spec](https://api.elevenlabs.io/openapi.json) |
| OpenAI `GET /v1/models/{model}` (SDK `models.retrieve`) | API key | Model is available | [Models](https://developers.openai.com/api/docs/models) |
| Supabase row count and bucket lookup | server key | Migrations, seed, private bucket | above |

A scoped ElevenLabs key may be refused by some of these even though generation would work.

---

## H. Internal HTTP routes (this application's own API)

| Route | Method | Purpose | Access |
|---|---|---|---|
| `/api/scripts` | POST | Retrieve content, draft script | Staff |
| `/api/scripts/[id]` | PATCH | Save edits | Staff |
| `/api/generate` | POST | Approve and start | Staff |
| `/api/jobs` | GET | List jobs | Staff |
| `/api/jobs/[id]` | GET | Status (polled) | Staff |
| `/api/jobs/[id]/retry` | POST | Retry, or return to review | Staff |
| `/api/jobs/[id]/share` | POST | Create or revoke link | Staff |
| `/api/media/[id]/[kind]` | GET | Audio or video | Staff |
| `/api/share/[token]/video` | GET | Patient video | Secret token |

There are deliberately no public `/api/audio` or `/api/video` routes: those are pipeline stages, so a client cannot spend credits or skip approval.
