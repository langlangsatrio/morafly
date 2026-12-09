import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Admin, API, dan halaman per wallet atau per polis tidak untuk mesin pencari.
      disallow: ["/admin", "/api/", "/policies", "/activity", "/policy/", "/lp2"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
