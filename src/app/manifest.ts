import type { MetadataRoute } from "next";
import { branding } from "@/lib/branding";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: branding.name,
    short_name: "BT",
    description: "Stock, purchases, sales and business reports.",
    start_url: "/",
    display: "browser",
    background_color: "#ffffff",
    theme_color: "#486ab8",
    icons: [
      { src: "/branding/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/branding/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
