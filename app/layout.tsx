import "@fontsource/mukta/400.css";
import "@fontsource/mukta/500.css";
import "@fontsource/mukta/600.css";
import "@fontsource/mukta/700.css";
import "leaflet/dist/leaflet.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: { default: "CandyRoute", template: "%s · CandyRoute" },
  description: "Calls, deliveries and stock for a candy supplier",
  icons: { icon: "/icon.svg", apple: "/icon-512.png" },
};
export const viewport: Viewport = { themeColor: "#0b5d45", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN">
      <body>{children}</body>
    </html>
  );
}
