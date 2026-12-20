import "server-only";

/**
 * Large game artwork for the home page carousel.
 *
 * CheapShark only gives small covers (231×87 px). Most games sold on Steam
 * also have a wide "library hero" image (3840×1240 px) at a predictable
 * address built from the Steam app id. Some games do not have one, so we
 * check with a cheap HEAD request (no image download) and cache the answer
 * for a day. Next.js <Image> then resizes the picture for each screen, so
 * visitors never download the 3840 px original.
 */
import { cacheLife } from "next/cache";
import { z } from "zod";

const steamAppIdSchema = z.string().regex(/^[1-9]\d{0,9}$/);

const STEAM_ASSETS = "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps";

export function steamHeroUrl(steamAppId: string): string {
  return `${STEAM_ASSETS}/${steamAppIdSchema.parse(steamAppId)}/library_hero.jpg`;
}

/** True when Steam has a hero image for this app. Never throws. */
export async function hasSteamHero(steamAppId: string): Promise<boolean> {
  "use cache";
  cacheLife("days");

  if (!steamAppIdSchema.safeParse(steamAppId).success) return false;
  try {
    const response = await fetch(steamHeroUrl(steamAppId), {
      method: "HEAD",
      signal: AbortSignal.timeout(5000),
    });
    return response.ok;
  } catch {
    return false; // network problem: treat as "no image", the slide is skipped
  }
}
