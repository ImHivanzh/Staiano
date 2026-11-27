import type { Metadata } from "next";
import { arLinkActive } from "@/server/ar-bridge";
import { VrView } from "./VrView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Staiano · Realtà virtuale" };

/** Scena della casa in WebXR: stesso GLB del link AR, aperta dal browser del visore. */
export default async function VrPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!arLinkActive(token))
    return (
      <main style={{ padding: 24, fontFamily: "system-ui, sans-serif" }}>
        <h1>Link VR scaduto</h1>
        <p>Genera di nuovo il link dalla casa in 3D sul computer.</p>
      </main>
    );
  return <VrView token={token} />;
}
