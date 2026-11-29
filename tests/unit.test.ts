import { existsSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { analyseFrame } from "@/lib/green-screen";
import { planScenes } from "@/lib/video-assembler";
import gallbladderJson from "@/knowledge/gallbladder-removal.json";
import knee from "@/knowledge/knee-replacement.json";
import { assTime, buildAss, buildTimings, chunkText, graphemeCount } from "@/lib/captions";
import { LANGUAGE_CODES, LANGUAGES, SCRIPT_LENGTHS } from "@/lib/languages";
import { parseRange } from "@/lib/media-response";
import { procedureContentSchema } from "@/lib/procedure-content";
import { generateScript, templateSegments, validateModelSegments } from "@/lib/script-generator";
import { estimateSeconds, joinSegments } from "@/lib/script-text";
import { createScriptSchema, patientNameSchema, updateScriptSchema } from "@/lib/validation";
import type { ProcedureContent } from "@/types/procedure";
import { isolatedEnv } from "./helpers";

const content = knee as ProcedureContent;
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("validation", () => {
  it.each(["Sanika", "Mary-Jane O'Neil", "Dr. A. Rao", "सानिका", "ಸಾನಿಕಾ"])("accepts the name %s", (name) => {
    expect(patientNameSchema.safeParse(name).success).toBe(true);
  });

  it.each(["", "   ", "<script>", "Robert{\\an8}", "A1234", "x".repeat(61), "Name\u0007"])(
    "rejects the name %j",
    (name) => expect(patientNameSchema.safeParse(name).success).toBe(false),
  );

  it("rejects unknown procedures and languages", () => {
    const base = {
      patientName: "Sanika",
      procedureSlug: "knee-replacement",
      language: "en",
      length: "standard",
      idempotencyKey: "3b241101-e2bb-4255-8caf-4136c566a962",
    };
    expect(createScriptSchema.safeParse(base).success).toBe(true);
    expect(createScriptSchema.safeParse({ ...base, procedureSlug: "brain" }).success).toBe(false);
    expect(createScriptSchema.safeParse({ ...base, language: "fr" }).success).toBe(false);
  });

  it("blocks caption control characters in edited scripts", () => {
    const edit = (text: string) =>
      updateScriptSchema.safeParse({ revision: 1, segments: [{ sectionId: "greeting", text }] }).success;
    expect(edit("Hello there.")).toBe(true);
    expect(edit("{\\fs200}big")).toBe(false);
  });
});

describe("knowledge base and template", () => {
  it("is valid and clearly marked as unreviewed", () => {
    const parsed = procedureContentSchema.parse(content);
    expect(parsed.review.status).toBe("sample_unreviewed");
    expect(parsed.sections.map((s) => s.id)).toEqual([
      "introduction", "preparation", "admission", "pre_checks", "anaesthesia",
      "surgery", "recovery", "physiotherapy", "wound_care", "follow_up",
    ]);
  });

  for (const language of LANGUAGE_CODES) {
    for (const length of ["standard", "short"] as const) {
      it(`${language} ${length} template is within the target duration`, () => {
        const text = joinSegments(templateSegments(content, language, length));
        const seconds = estimateSeconds(text, LANGUAGES[language].wordsPerSecond);
        expect(seconds).toBeGreaterThanOrEqual(SCRIPT_LENGTHS[length].min - 1);
        expect(seconds).toBeLessThanOrEqual(SCRIPT_LENGTHS[length].max);
      });
    }
  }

  it("includes the required preparation wording in the long English template only", () => {
    expect(joinSegments(templateSegments(content, "en", "standard"))).toContain("including any instructions about food, drinks or medicines.");
    expect(joinSegments(templateSegments(content, "en", "short"))).not.toContain("food, drinks or medicines");
  });

  it("uses the required English greeting and personalises it without an API key", async () => {
    isolatedEnv();
    const result = await generateScript({ patientName: "Sanika", content, language: "en", length: "standard" });
    expect(result.source).toBe("template");
    expect(result.script.startsWith(
      "Hi Sanika! Preparing for knee replacement can feel overwhelming, but let's walk through what to expect.",
    )).toBe(true);
    expect(result.script).not.toContain("{{");
  });
});

describe("guardrails on AI output", () => {
  const request = { content, language: "en", length: "standard" } as const;
  const good = () => templateSegments(content, "en", "standard");

  it("accepts a faithful draft", () => expect(validateModelSegments(good(), request)).toBeNull());

  it("rejects invented numbers such as fasting times", () => {
    const draft = good();
    draft[2].text += " Do not eat for 8 hours.";
    expect(validateModelSegments(draft, request)).toMatch(/numbers/);
  });

  it("rejects missing sections, a missing name and the wrong language", () => {
    expect(validateModelSegments(good().slice(1), request)).toMatch(/sections/);
    const noName = good();
    noName[0].text = noName[0].text.replace("{{PATIENT_NAME}}", "friend");
    expect(validateModelSegments(noName, request)).toMatch(/placeholder/);
    expect(validateModelSegments(good(), { ...request, language: "hi" })).toMatch(/language/);
  });
});

const REQUIRED_PREPARATION =
  "Before your surgery, your care team will explain exactly how to prepare, including any instructions " +
  "about food, drinks or medicines. Be sure to follow the instructions given specifically to you.";

describe("gallbladder removal content", () => {
  const gallbladder = procedureContentSchema.parse(gallbladderJson);

  for (const language of LANGUAGE_CODES) {
    for (const length of ["standard", "short"] as const) {
      it(`${language} ${length} script fits the length and never mentions the knee`, () => {
        const text = joinSegments(templateSegments(gallbladder, language, length));
        const seconds = estimateSeconds(text, LANGUAGES[language].wordsPerSecond);
        expect(seconds).toBeGreaterThanOrEqual(SCRIPT_LENGTHS[length].min - 1);
        expect(seconds).toBeLessThanOrEqual(SCRIPT_LENGTHS[length].max);
        expect(text).not.toMatch(/knee|घुटन|ಮೊಣಕಾಲ/i);
        expect(text).not.toMatch(/\p{Nd}/u);
      });
    }
  }

  it("is marked unreviewed and every visual has its animation and card", () => {
    expect(gallbladder.review.status).toBe("sample_unreviewed");
    for (const section of gallbladder.sections) {
      expect(existsSync(`assets/scenes/${section.visual}.mp4`)).toBe(true);
      expect(existsSync(`assets/visuals/${section.visual}.png`)).toBe(true);
    }
  });
});

describe("GPT script drafting (API mocked)", () => {
  const request = { patientName: "Sanika Unique", content, language: "en", length: "standard" } as const;
  const reply = (segments: unknown, extra: object = {}) =>
    new Response(
      JSON.stringify({
        id: "resp_1", object: "response", status: "completed", model: "gpt-6.2-sol",
        output: [{
          type: "message", id: "msg_1", role: "assistant", status: "completed",
          content: [{ type: "output_text", text: JSON.stringify({ segments }), annotations: [] }],
        }],
        ...extra,
      }),
      { headers: { "content-type": "application/json" } },
    );

  /** What the model is asked for: everything except the greeting and verbatim sections. */
  const modelDraft = () =>
    templateSegments(content, "en", "standard").filter((s) => !["greeting", "preparation"].includes(s.sectionId));

  it("keeps the standard greeting and never sends the patient name", async () => {
    isolatedEnv({ OPENAI_API_KEY: "test-key" });
    const sent: { url: string; body: string; headers: Headers }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      sent.push({ url: String(url), body: String(init.body), headers: new Headers(init.headers) });
      const draft = modelDraft();
      draft[0].text = "This surgery replaces damaged parts of your knee joint with artificial parts.";
      return reply(draft);
    });
    const result = await generateScript(request);
    expect(result.source).toBe("llm");
    expect(result.segments[0].text).toBe(
      "Hi Sanika Unique! Preparing for knee replacement can feel overwhelming, but let's walk through what to expect.",
    );
    expect(result.segments[1].text).toMatch(/^This surgery/);
    const asked = JSON.parse(JSON.parse(sent[0].body).input) as { sections: { sectionId: string }[] };
    expect(asked.sections.map((s) => s.sectionId)).not.toContain("greeting");
    expect(asked.sections.map((s) => s.sectionId)).not.toContain("preparation");
    // The required preparation wording is spoken word for word, in its usual place.
    expect(result.segments[2]).toEqual({ sectionId: "preparation", text: REQUIRED_PREPARATION });
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe("https://api.openai.com/v1/responses");
    expect(sent[0].body).not.toContain("Sanika");
    expect(sent[0].headers.get("authorization")).toBe("Bearer test-key");
    expect(JSON.parse(sent[0].body)).toMatchObject({
      model: "gpt-6.2-sol",
      store: false,
      reasoning: { effort: "low" },
      text: { format: { type: "json_schema", strict: true } },
    });
  });

  it("falls back to the template when the output fails the guardrails", async () => {
    isolatedEnv({ OPENAI_API_KEY: "test-key" });
    const bad = modelDraft();
    bad[1].text = "Fast for 12 hours.";
    vi.stubGlobal("fetch", async () => reply(bad));
    const result = await generateScript(request);
    expect(result.source).toBe("template");
    expect(result.note).toMatch(/rejected/);
    expect(result.script).not.toContain("12 hours");
  });

  it.each([
    ["is cut off", { status: "incomplete", incomplete_details: { reason: "max_output_tokens" } }],
    ["is refused", { output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }] }],
  ])("falls back to the template when the response %s", async (_label, extra) => {
    isolatedEnv({ OPENAI_API_KEY: "test-key" });
    vi.stubGlobal("fetch", async () => reply(modelDraft(), extra));
    expect((await generateScript(request)).source).toBe("template");
  });

  it("rejects a draft that adds its own greeting", async () => {
    isolatedEnv({ OPENAI_API_KEY: "test-key" });
    vi.stubGlobal("fetch", async () => reply(templateSegments(content, "en", "standard")));
    expect(await generateScript(request)).toMatchObject({ source: "template", note: expect.stringMatching(/sections/) });
  });

  it("falls back to the template when the API rejects the request", async () => {
    isolatedEnv({ OPENAI_API_KEY: "bad-key" });
    vi.stubGlobal("fetch", async () =>
      new Response(JSON.stringify({ error: { type: "invalid_request_error", message: "no" } }), {
        status: 401, headers: { "content-type": "application/json" },
      }),
    );
    const result = await generateScript(request);
    expect(result).toMatchObject({ source: "template", note: expect.stringMatching(/unavailable/) });
  });
});

describe("captions", () => {
  const segments = templateSegments(content, "kn", "short");

  it("keeps every word, within two short lines", () => {
    const text = joinSegments(segments);
    const chunks = chunkText(text, 22);
    expect(chunks.flat().join(" ")).toBe(text);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(2);
      for (const line of chunk) if (line.includes(" ")) expect(graphemeCount(line)).toBeLessThanOrEqual(22);
    }
  });

  it("produces continuous, ordered timings covering the audio", () => {
    const { captions, windows } = buildTimings(segments, "kn", 28, null);
    expect(captions[0].start).toBe(0);
    expect(captions.at(-1)!.end).toBe(28);
    captions.slice(1).forEach((c, i) => expect(c.start).toBeCloseTo(captions[i].end));
    expect(windows.map((w) => w.sectionId)).toEqual(segments.map((s) => s.sectionId));
  });

  it("uses character alignment when it matches the narration", () => {
    const simple = [{ sectionId: "greeting", text: "Hi. Bye." }];
    const characters = Array.from("Hi. Bye.");
    const times = characters.map((_, i) => i * i * 0.1);
    const { captions } = buildTimings(simple, "en", 10, {
      characters, character_start_times_seconds: times, character_end_times_seconds: times,
    });
    expect(captions[1].start).toBeCloseTo(1.6);
  });

  it("formats times and strips ASS override codes", () => {
    expect(assTime(3661.236)).toBe("1:01:01.24");
    const ass = buildAss({
      language: "en", duration: 2, titles: [], watermark: null,
      captions: [{ start: 0, end: 2, text: "A {\\pos(0,0)} B" }],
    });
    expect(ass).toContain("A pos(0,0) B");
  });
});

describe("green-screen layout", () => {
  /** A 108x192 thumbnail: background colour, with a "person" from row `top`. */
  const thumbnail = (background: number[], top: number) => {
    const rgb = Buffer.alloc(108 * 192 * 3);
    for (let y = 0; y < 192; y++) {
      for (let x = 0; x < 108; x++) {
        rgb.set(y >= top && x > 30 && x < 78 ? [200, 150, 120] : background, (y * 108 + x) * 3);
      }
    }
    return rgb;
  };

  it("detects green and places the head below the animations", () => {
    expect(analyseFrame(thumbnail([0, 177, 64], 43))).toEqual({ colour: "0x00b140", offsetY: 440 });
    expect(analyseFrame(thumbnail([190, 170, 210], 43))).toBeNull();
  });

  it("shows a scene for every moment of the narration", () => {
    const segments = templateSegments(content, "en", "standard");
    const { windows } = buildTimings(segments, "en", 52, null);
    const scenes = planScenes(windows, content, "en", 52);
    expect(scenes[0]).toMatchObject({ scene: "welcome", start: 0, title: null });
    expect(scenes.at(-1)).toMatchObject({ scene: "welcome", end: 52 });
    scenes.slice(1).forEach((s, i) => expect(s.start).toBe(scenes[i].end));
    for (const scene of scenes) expect(existsSync(`assets/scenes/${scene.scene}.mp4`)).toBe(true);
  });
});

describe("range requests", () => {
  it("handles normal, suffix and invalid ranges", () => {
    expect(parseRange("bytes=0-1", 100)).toEqual({ start: 0, end: 1 });
    expect(parseRange("bytes=90-", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=200-", 100)).toBe("invalid");
    expect(parseRange(null, 100)).toBeNull();
  });
});
