import "server-only";
import { headers } from "next/headers";
import QRCode from "qrcode";
import type { VideoJob } from "@/types/video-job";
import { getConfig } from "./config";
import { isShareActive } from "./jobs";

export interface ShareDetails {
  url: string;
  qrDataUrl: string;
  expiresAt: string;
  /** True when a phone could not open the link (it points at this computer). */
  localOnly: boolean;
}

async function baseUrl(): Promise<string> {
  const configured = getConfig().appBaseUrl;
  if (configured) return configured;
  const incoming = await headers();
  const host = incoming.get("x-forwarded-host") ?? incoming.get("host") ?? "localhost:3000";
  return `${incoming.get("x-forwarded-proto") ?? "http"}://${host}`;
}

/** The QR code is drawn locally, so the secret link never leaves this server. */
export async function getShareDetails(job: VideoJob): Promise<ShareDetails | null> {
  if (!isShareActive(job)) return null;
  const url = `${await baseUrl()}/share/${job.shareToken}`;
  return {
    url,
    qrDataUrl: await QRCode.toDataURL(url, { width: 380, margin: 2, errorCorrectionLevel: "M" }),
    expiresAt: job.shareExpiresAt!,
    localOnly: /\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/)/.test(url),
  };
}
