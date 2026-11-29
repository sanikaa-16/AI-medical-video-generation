/** Read-only checks of your credentials. Spends no generation credits. */
import { existsSync, readFileSync } from "node:fs";
import OpenAI from "openai";
import { getConfig, isSupabaseConfigured } from "../lib/config";
import { elevenLabsFetch } from "../lib/elevenlabs-http";
import { LANGUAGE_CODES, LANGUAGES } from "../lib/languages";
import { getSupabaseAdmin } from "../lib/supabase";
import { uploadToPruna } from "../lib/video-providers/pruna";

let failures = 0;
async function check(name: string, task: () => Promise<string>) {
  try {
    console.log(`PASS  ${name}: ${await task()}`);
  } catch (error) {
    failures++;
    console.log(`FAIL  ${name}: ${(error as Error).message}`);
  }
}
const skip = (name: string, why: string) => console.log(`SKIP  ${name}: ${why}`);
const config = getConfig();
console.log(`Mode: ${config.demoMode ? "DEMO" : "REAL"}\n`);

const key = config.elevenLabs.apiKey;
if (!key) skip("ElevenLabs", "ELEVENLABS_API_KEY is not set");
else {
  const get = (path: string) => elevenLabsFetch(path, { apiKey: key, timeoutMs: 20_000 });
  await check("ElevenLabs subscription", async () => {
    const s = (await get("/v1/user/subscription")) as { tier: string; status: string };
    return `tier "${s.tier}", status ${s.status}. (Only narration uses ElevenLabs when VIDEO_PROVIDER=pruna.)`;
  });
  await check("ElevenLabs TTS models", async () => {
    const models = (await get("/v1/models")) as { model_id: string; languages?: { language_id: string }[] }[];
    return LANGUAGE_CODES.map((code) => {
      const id = config.elevenLabs.modelFor(code) ?? LANGUAGES[code].defaultTtsModel;
      const model = models.find((m) => m.model_id === id);
      if (!model) throw new Error(`model ${id} is not available to this key`);
      if (!model.languages?.some((l) => l.language_id.startsWith(code))) {
        throw new Error(`model ${id} does not list language "${code}"`);
      }
      return `${code}=${id}`;
    }).join(", ");
  });
  for (const code of LANGUAGE_CODES) {
    const voice = config.elevenLabs.voiceIdFor(code);
    if (!voice) skip(`Voice (${code})`, "no voice id");
    else
      await check(`Voice (${code})`, async () => {
        const result = (await get(`/v2/voices?voice_ids=${encodeURIComponent(voice)}`)) as {
          voices: { name: string }[];
        };
        if (!result.voices.length) throw new Error("voice id not found in this workspace");
        return result.voices[0].name;
      });
  }
}

const videoKey = config.video.apiKey;
const videoLabel = `Video access (${config.video.provider}, ${config.video.modelId})`;
if (!videoKey) skip(videoLabel, "VIDEO_PROVIDER_API_KEY is not set");
else if (config.video.provider === "pruna")
  await check(videoLabel, async () => {
    // Uploading a tiny drawing proves the key works. Only predictions are billed.
    const bytes = readFileSync("assets/visuals/pip-ring.png");
    await uploadToPruna(videoKey, { bytes, mimeType: "image/png" }, "check.png");
    return "the key can upload files (no video was requested; billing is only tested by a real video)";
  });
else
  await check(videoLabel, async () => {
    // Listing is read-only: it shows the key's permission without creating anything.
    await elevenLabsFetch("/v1/flows/video?page_size=1", { apiKey: videoKey, timeoutMs: 20_000 });
    return "the key can list video generations (this does not prove your plan can create them)";
  });

if (!config.llm.apiKey) skip("OpenAI", "OPENAI_API_KEY is not set (the template is used)");
else
  await check("OpenAI model", async () => {
    const model = await new OpenAI({ apiKey: config.llm.apiKey }).models.retrieve(config.llm.model);
    return `${model.id} is available to this key (this does not test billing)`;
  });

if (!isSupabaseConfigured(config)) skip("Supabase", "not configured (local JSON storage is used)");
else {
  await check("Supabase procedures", async () => {
    const { count, error } = await getSupabaseAdmin().from("procedures").select("id", { count: "exact", head: true });
    if (error) throw new Error(error.message || "query failed; run the migrations");
    if (!count) throw new Error("table is empty; run supabase/seed.sql");
    return `${count} rows`;
  });
  await check("Supabase bucket", async () => {
    const { data, error } = await getSupabaseAdmin().storage.getBucket(config.supabase.bucket);
    if (error) throw new Error(error.message);
    if (data.public) throw new Error("the bucket is PUBLIC; make it private");
    return `${data.name} (private)`;
  });
}

await check("Doctor reference image", async () => {
  if (!existsSync(config.video.doctorImagePath)) throw new Error(`not found at ${config.video.doctorImagePath}`);
  const green = config.video.doctorImagePath.endsWith("-green.png");
  return `${config.video.doctorImagePath}${green ? "" : " (not green screen: run npm run doctor:prepare for animated backgrounds)"}`;
});

console.log("\nVideo generation itself is not tested: it can only be checked by spending credits.");
process.exit(failures && !config.demoMode ? 1 : 0);
