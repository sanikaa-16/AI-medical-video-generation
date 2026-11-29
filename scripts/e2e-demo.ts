/**
 * End-to-end test of the demo workflow against a running server.
 *   npm run dev            (in one terminal)
 *   npm run test:e2e       (in another)
 * BASE_URL and CLINIC_ACCESS_PASSWORD are read from the environment. It creates
 * fictional records in whatever storage the server uses.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { PublicJob } from "../types/video-job";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const password = process.env.CLINIC_ACCESS_PASSWORD;
const auth: Record<string, string> = password
  ? { Authorization: `Basic ${Buffer.from(`staff:${password}`).toString("base64")}` }
  : {};

interface Body {
  job: PublicJob;
  error?: string;
  fieldErrors?: Record<string, string>;
  share: { url: string; qrDataUrl: string } | null;
}

async function call(path: string, body?: unknown, options: { method?: string; headers?: Record<string, string> } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method: options.method ?? (body ? "POST" : "GET"),
    headers: { ...auth, ...(body ? { "Content-Type": "application/json" } : {}), ...options.headers },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  const data = response.headers.get("content-type")?.includes("json") ? ((await response.json()) as Body) : null;
  return { response, status: response.status, data: data! };
}

async function page(path: string, expected = 200) {
  const response = await fetch(`${BASE}${path}`, { headers: auth, redirect: "manual" });
  assert.equal(response.status, expected, `GET ${path}`);
  return (await response.text()).replaceAll("<!-- -->", "");
}

async function step(name: string, task: () => Promise<void>) {
  await task();
  console.log(`✓ ${name}`);
}

const input = (extra: object = {}) => ({
  patientName: "Sanika",
  procedureSlug: "knee-replacement",
  language: "en",
  length: "standard",
  idempotencyKey: randomUUID(),
  ...extra,
});

async function waitFor(id: string): Promise<{ job: PublicJob; seen: string[] }> {
  const seen: string[] = [];
  for (let i = 0; i < 90; i++) {
    const { data } = await call(`/api/jobs/${id}`);
    if (seen.at(-1) !== data.job.status) seen.push(data.job.status);
    if (data.job.status === "completed" || data.job.status === "failed") return { job: data.job, seen };
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Job ${id} did not finish`);
}

let main: PublicJob;

await step("staff pages load", async () => {
  for (const path of ["/dashboard", "/generate", "/history"]) await page(path);
  assert.match(await page("/dashboard"), /Demo mode/);
});

await step("form validation rejects bad input", async () => {
  for (const [bad, field] of [
    [{ patientName: "" }, "patientName"],
    [{ patientName: "<b>x</b>" }, "patientName"],
    [{ language: "fr" }, "language"],
    [{ procedureSlug: "unknown" }, "procedureSlug"],
    [{ idempotencyKey: "nope" }, "idempotencyKey"],
  ] as const) {
    const result = await call("/api/scripts", input(bad));
    assert.equal(result.status, 400);
    assert.ok(result.data.fieldErrors?.[field], `expected error on ${field}`);
  }
  assert.equal((await call("/api/scripts", input({ procedureSlug: "hernia-repair" }))).status, 409);
});

await step("cross-origin and non-JSON writes are blocked", async () => {
  const cross = await call("/api/scripts", input(), { headers: { Origin: "https://attacker.example" } });
  assert.equal(cross.status, 403);
  const form = await call("/api/scripts", input(), { headers: { "Content-Type": "text/plain" } });
  assert.equal(form.status, 415);
});

await step("script is generated once, even if submitted twice", async () => {
  const body = input();
  const [first, second] = await Promise.all([call("/api/scripts", body), call("/api/scripts", body)]);
  assert.equal(first.status, 201);
  assert.equal(first.data.job.id, second.data.job.id);
  main = first.data.job;
  assert.equal(main.status, "script_ready");
  assert.match(main.script, /^Hi Sanika! Preparing for knee replacement/);
  assert.match(await page(`/review/${main.id}`), /Approval/);
});

await step("nothing is generated or shareable before approval", async () => {
  assert.equal((await call(`/api/media/${main.id}/video`)).status, 404);
  assert.equal((await call(`/api/jobs/${main.id}/share`, { action: "create" })).status, 409);
  const noConfirm = await call("/api/generate", { jobId: main.id, revision: 1, reviewConfirmed: false });
  assert.equal(noConfirm.status, 400);
});

await step("script edits are saved and stale approvals refused", async () => {
  const segments = main.segments.map((s, i) => (i === 1 ? { ...s, text: `${s.text} Ask us anything.` } : s));
  const saved = await call(`/api/scripts/${main.id}`, { revision: 1, segments }, { method: "PATCH" });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.job.scriptRevision, 2);
  const stale = await call("/api/generate", { jobId: main.id, revision: 1, reviewConfirmed: true });
  assert.equal(stale.status, 409);
});

await step("approval runs every stage to completion", async () => {
  const approval = { jobId: main.id, revision: 2, reviewConfirmed: true };
  const [a, b] = await Promise.all([call("/api/generate", approval), call("/api/generate", approval)]);
  assert.equal(a.status, 202);
  assert.equal(b.status, 202);
  assert.match(await page(`/results/${main.id}`), /Running demo|Demo preview ready/);
  const { job, seen } = await waitFor(main.id);
  assert.equal(job.status, "completed", job.errorMessage ?? "");
  assert.ok(seen.length > 2, `expected intermediate statuses, saw ${seen.join(" → ")}`);
  console.log(`  statuses: ${seen.join(" → ")}`);
});

await step("video streams with range support and downloads", async () => {
  const part = await fetch(`${BASE}/api/media/${main.id}/video`, { headers: { ...auth, Range: "bytes=0-99" } });
  assert.equal(part.status, 206);
  assert.equal((await part.arrayBuffer()).byteLength, 100);
  const full = await fetch(`${BASE}/api/media/${main.id}/video?download=1`, { headers: auth });
  assert.match(full.headers.get("content-disposition") ?? "", /attachment; filename="patient-education-video.mp4"/);
  assert.ok((await full.arrayBuffer()).byteLength > 100_000);
});

await step("refreshing the results page keeps the finished state", async () => {
  for (let i = 0; i < 2; i++) {
    const html = await page(`/results/${main.id}`);
    assert.match(html, /Demo preview ready/);
    assert.match(html, /not generated from this script or for Sanika/);
  }
  assert.match(await page("/history"), /Sanika/);
});

await step("share link works without sign-in, hides patient name, and can be revoked", async () => {
  const created = await call(`/api/jobs/${main.id}/share`, { action: "create" });
  assert.equal(created.status, 200);
  const { url, qrDataUrl } = created.data.share!;
  assert.match(qrDataUrl, /^data:image\/png;base64,/);
  assert.ok(!url.includes("Sanika") && !url.includes(main.id));
  assert.ok((await page(`/results/${main.id}`)).includes(url), "link survives refresh");
  const token = url.split("/share/")[1];
  const publicPage = await fetch(`${BASE}/share/${token}`);
  assert.equal(publicPage.status, 200);
  assert.equal(publicPage.headers.get("referrer-policy"), "no-referrer");
  const html = await publicPage.text();
  assert.match(html, /Your health video/);
  assert.ok(!html.includes("Sanika"), "patient name must not appear on the public page");
  assert.equal((await fetch(`${BASE}/api/share/${token}/video`, { headers: { Range: "bytes=0-1" } })).status, 206);
  await call(`/api/jobs/${main.id}/share`, { action: "revoke" });
  assert.equal((await fetch(`${BASE}/api/share/${token}/video`)).status, 404);
});

for (const [language, failAt] of [["hi", "narration"], ["kn", "video"]] as const) {
  await step(`${language}: ${failAt} failure is stored, shown, and retried successfully`, async () => {
    const created = await call("/api/scripts", input({ language, length: "short" }));
    const id = created.data.job.id;
    await call("/api/generate", { jobId: id, revision: 1, reviewConfirmed: true, simulateFailureStage: failAt });
    const failed = (await waitFor(id)).job;
    assert.equal(failed.status, "failed");
    assert.equal(failed.errorStage, failAt);
    assert.match(await page(`/results/${id}`), /Generation stopped/);
    assert.equal((await call(`/api/jobs/${id}/retry`, { action: "retry" })).status, 202);
    assert.equal((await waitFor(id)).job.status, "completed");
  });
}

await step("unknown records return 404", async () => {
  assert.equal((await call(`/api/jobs/${randomUUID()}`)).status, 404);
  assert.equal((await call("/api/jobs/not-a-uuid")).status, 404);
  assert.equal((await call("/api/share/bad-token/video")).status, 404);
});

console.log("\nDemo workflow passed.");
