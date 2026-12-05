import type { Metadata } from "next";
import { arLinkActive } from "@/server/ar-bridge";
import { VrView } from "./VrView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Staiano Home Vision · Realtà virtuale",
};

/** Scena della casa in WebXR: stesso GLB del link AR, aperta dal browser del visore. */
export default async function VrPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!arLinkActive(token))
    return (
      <main
        style={{
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          padding: 24,
          background: "#edf2f6",
          color: "#183249",
          fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif',
        }}
      >
        <section
          style={{
            width: "min(420px, 100%)",
            display: "grid",
            gap: 8,
            padding: 28,
            background: "#fff",
            border: "1px solid #dfe6ed",
            borderRadius: 14,
            boxShadow:
              "0 1px 3px rgba(19,24,32,.06), 0 8px 24px rgba(19,24,32,.07)",
          }}
        >
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: ".08em",
              textTransform: "uppercase",
              color: "#516679",
            }}
          >
            Staiano Home Vision · Realtà virtuale
          </span>
          <h1 style={{ margin: 0, fontSize: 19, letterSpacing: "-.02em" }}>
            Link VR scaduto
          </h1>
          <p
            style={{
              margin: 0,
              fontSize: 14,
              lineHeight: 1.6,
              color: "#516679",
            }}
          >
            Genera di nuovo il link dalla casa in 3D sul computer.
          </p>
        </section>
      </main>
    );
  return <VrView token={token} />;
}
