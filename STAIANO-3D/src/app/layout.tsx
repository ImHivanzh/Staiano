import type { Metadata } from "next";
import "../../public/sistema.css";
import "./globals.css";
export const metadata: Metadata = {
  title: "Staiano Home Vision | Configuratore HVAC",
  description: "Progettazione preliminare HVAC locale — Staiano Point",
  icons: { icon: "/logo.svg" },
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="it">
      <body>{children}</body>
    </html>
  );
}
