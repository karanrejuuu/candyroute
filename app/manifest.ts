import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CandyRoute", short_name: "CandyRoute", description: "Calls, deliveries and stock for a candy supplier",
    start_url: "/", display: "standalone", background_color: "#eef2ee", theme_color: "#0b5d45",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
