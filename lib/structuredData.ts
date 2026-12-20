/**
 * JSON-LD structured data for a game page (schema.org Product with an
 * AggregateOffer), so search engines can show the price range in results.
 *
 * Built only from the already validated offers (lib/cheapsharkParse.ts):
 * an unknown price never becomes $0, and a game with no valid offer gets no
 * `offers` at all instead of a made-up price.
 *
 * The JSON is placed inside a <script> tag, so "<" is escaped as \u003c:
 * a title containing "</script>" can then never close the tag early
 * (the escaping recommended in the Next.js JSON-LD guide).
 */

type Offer = { price: number };

export type GameJsonLdInput = {
  title: string;
  url: string; // absolute URL of the game page
  image: string | null;
  offers: Offer[]; // valid offers only, cheapest first
};

export function gameJsonLd({ title, url, image, offers }: GameJsonLdInput): Record<string, unknown> {
  const data: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: title,
    url,
  };
  if (image) data.image = image;
  if (offers.length > 0) {
    const prices = offers.map((offer) => offer.price);
    data.offers = {
      "@type": "AggregateOffer",
      priceCurrency: "USD",
      lowPrice: Math.min(...prices).toFixed(2),
      highPrice: Math.max(...prices).toFixed(2),
      offerCount: offers.length,
    };
  }
  return data;
}

/** JSON text that is safe to put inside <script type="application/ld+json">. */
export function toJsonLdScript(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
