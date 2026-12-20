import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  images: {
    // Only Steam's game artwork may go through the image optimizer
    // (carousel banners). Other images use `unoptimized`.
    remotePatterns: [new URL("https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/**")],
  },
  partialPrefetching: true,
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
