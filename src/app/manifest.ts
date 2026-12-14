import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Mini-biblio",
    short_name: "Biblio",
    description: "Ma bibliothèque personnelle",
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#1d130c",
    theme_color: "#1d130c",
    lang: "fr",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
