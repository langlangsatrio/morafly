import type { MetadataRoute } from "next";
import { PUBLIC_PATHS, SITE_URL } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PATHS.map((path) => ({
    url: `${SITE_URL}${path === "/" ? "" : path}`,
    changeFrequency: path === "/market" ? "hourly" : "weekly",
    priority: path === "/" ? 1 : path === "/buy" ? 0.9 : 0.7,
  }));
}
