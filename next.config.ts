import type { NextConfig } from "next";

/**
 * Security headers for every response (see DECISIONS.md, "Security headers").
 *
 * Content-Security-Policy without nonces: the Next.js CSP guide says nonces
 * need every page to be rendered per request and are incompatible with
 * Partial Prerendering, which this app uses (cacheComponents). Next.js puts
 * small inline scripts in each page, so script-src needs 'unsafe-inline'.
 * 'unsafe-eval' is added only outside production, because React's dev tools
 * use eval; the production build never needs it.
 * - img-src https: covers covers and store logos. Their URLs come from
 *   CheapShark and point to each store's own image server, so a fixed host
 *   list would hide covers of games sold elsewhere. Images cannot run code.
 * - connect-src 'self': the browser only talks to this site. Supabase is
 *   called from the server only (there is no browser Supabase client).
 *   Outside production the dev server's hot-reload socket (ws:) is allowed.
 * - upgrade-insecure-requests only when the site itself is served over HTTPS
 *   (SITE_URL), otherwise a local `npm start` on http:// would break.
 */
const isProduction = process.env.NODE_ENV === "production";
const siteIsHttps = (process.env.SITE_URL ?? "").startsWith("https://");

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProduction ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self'",
  `connect-src 'self'${isProduction ? "" : " ws: wss:"}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(siteIsHttps ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Frame-Options", value: "DENY" }, // older browsers; frame-ancestors above is the modern rule
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  images: {
    // Only Steam's game artwork may go through the image optimizer
    // (carousel banners). Other images use `unoptimized`.
    remotePatterns: [new URL("https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/**")],
  },
  partialPrefetching: true,
  // Do not announce the framework in every response.
  poweredByHeader: false,
  // Metadata (title, description) in the initial <head> for every visitor,
  // not streamed into <body> later. Next.js streams it by default and puts it
  // in <head> only for "HTML-limited" bots; matching every user agent turns
  // streaming off. Cost: the response waits for generateMetadata, which on
  // game pages reuses the cached CheapShark lookup.
  htmlLimitedBots: /.*/,
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
