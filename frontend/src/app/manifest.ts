import type { MetadataRoute } from "next";

// "Add to Home screen" on a phone opens the POS full screen, like an installed app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Kirana POS",
    short_name: "Kirana POS",
    description: "Billing, stock, customers and reports for your shop",
    id: "/",
    start_url: "/billing",
    scope: "/",
    display: "standalone",
    background_color: "#eff5f3",
    theme_color: "#eff5f3",
    categories: ["business", "finance", "productivity"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "New bill", url: "/billing", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "Bills", url: "/bills", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "Stock", url: "/inventory", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
