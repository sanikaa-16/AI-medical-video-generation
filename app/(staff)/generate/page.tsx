import type { Metadata } from "next";
import { PatientForm } from "@/components/PatientForm";
import { getConfig } from "@/lib/config";

export const metadata: Metadata = { title: "New video" };

export default function GeneratePage() {
  return (
    <div className="narrow">
      <h1>New patient video</h1>
      <p className="muted">You will review the script before any audio or video is made.</p>
      <PatientForm demoMode={getConfig().demoMode} />
    </div>
  );
}
