import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Sunaar Bullion Vendor Portal",
    short_name: "Sunaar Bullion",
    description: "Goldybike vendors ke liye secure phone BUY reporting portal.",
    start_url: "/",
    display: "standalone",
    background_color: "#f8f4ea",
    theme_color: "#781d32",
    orientation: "portrait",
    icons: [
      {
        src: "/sunaar-mark.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any maskable",
      },
    ],
  };
}
