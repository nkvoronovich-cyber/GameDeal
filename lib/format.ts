/**
 * Display helpers shared by pages. CheapShark prices are in US dollars.
 */

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function formatPrice(value: number): string {
  return value === 0 ? "Free" : usd.format(value);
}

/** Unix timestamp (seconds) → "12 Mar 2025". Fixed locale + UTC so the
 *  server always renders the same text. */
export function formatDate(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** ISO timestamp → "20 Dec 2026, 14:05 UTC". Fixed locale + UTC, like formatDate. */
export function formatTimeUtc(iso: string): string {
  const date = new Date(iso);
  const day = date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" });
  return `${day}, ${time} UTC`;
}
