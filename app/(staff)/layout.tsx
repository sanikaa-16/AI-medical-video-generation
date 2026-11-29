import { AppHeader } from "@/components/AppHeader";
import { ModeBanner } from "@/components/ModeBanner";

// Mode and data come from the running server, never from build time.
export const dynamic = "force-dynamic";

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AppHeader />
      <main className="container">
        <ModeBanner />
        {children}
      </main>
    </>
  );
}
