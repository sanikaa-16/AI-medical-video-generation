"use client";

import { useState } from "react";
import { api } from "@/lib/client-api";
import type { ShareDetails } from "@/lib/share";

export function SharePanel({ jobId, initialShare }: { jobId: string; initialShare: ShareDetails | null }) {
  const [share, setShare] = useState(initialShare);
  const [watched, setWatched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function change(action: "create" | "revoke") {
    setBusy(true);
    setMessage(null);
    try {
      const result = await api<{ share: ShareDetails | null }>(`/api/jobs/${jobId}/share`, { body: { action } });
      setShare(result.share);
      if (action === "revoke") {
        setWatched(false);
        setMessage("Link turned off.");
      }
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(share!.url);
      setMessage("Link copied.");
    } catch {
      setMessage("Copy is blocked by the browser. Select the link and copy it.");
    }
  }

  return (
    <section className="card" aria-labelledby="share-heading">
      <h2 id="share-heading">Share with the patient</h2>
      {share ? (
        <>
          <label htmlFor="share-url" className="small muted">
            Anyone with this link can watch until{" "}
            {new Date(share.expiresAt).toLocaleDateString("en-GB", { dateStyle: "medium", timeZone: "UTC" })}.
          </label>
          <input
            id="share-url"
            className="share-url"
            type="text"
            readOnly
            value={share.url}
            onFocus={(e) => e.target.select()}
          />
          <div className="actions" style={{ margin: "12px 0" }}>
            <button className="button" onClick={copy}>Copy link</button>
            <a className="button secondary" href={share.url} target="_blank" rel="noreferrer">Open patient view</a>
            <button className="button secondary" onClick={() => change("revoke")} disabled={busy}>Turn off link</button>
          </div>
          {/* A locally generated data URL; next/image adds nothing here. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="qr" src={share.qrDataUrl} alt="QR code for the patient video link" />
          {share.localOnly && (
            <p className="muted small">
              This link points to this computer, so a phone cannot open it. Set APP_BASE_URL to a reachable address.
            </p>
          )}
        </>
      ) : (
        <>
          <p className="muted">No link exists yet. Watch the video before creating one.</p>
          <label className="check">
            <input type="checkbox" checked={watched} onChange={(e) => setWatched(e.target.checked)} />
            <span>I have watched the video and it is suitable to share.</span>
          </label>
          <button className="button" onClick={() => change("create")} disabled={!watched || busy}>
            {busy ? "Creating…" : "Create share link"}
          </button>
        </>
      )}
      <p className="small" role="status" style={{ marginTop: 10, marginBottom: 0 }}>{message}</p>
    </section>
  );
}
