/**
 * /robots.txt: public pages may be crawled; personal, auth and search pages
 * may not (they are also marked `noindex` in their metadata). Points
 * crawlers to the sitemap. The base URL is SITE_URL (lib/supabase/config.ts),
 * the same value used for canonical links and Open Graph.
 */
import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/supabase/config";

export default function robots(): MetadataRoute.Robots {
  const site = getSiteUrl();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/account", "/wishlist", "/login", "/signup", "/search", "/auth/"],
    },
    sitemap: `${site}/sitemap.xml`,
  };
}
