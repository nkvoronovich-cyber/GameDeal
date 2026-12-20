/**
 * Unit tests for lib/structuredData.ts: the game page's JSON-LD.
 * Run: npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { gameJsonLd, toJsonLdScript } from "../lib/structuredData.ts";

const base = { title: "LEGO Batman", url: "https://example.test/game/612", image: "https://img.example/612.jpg" };

describe("gameJsonLd", () => {
  it("describes the price range of the valid offers in USD", () => {
    const data = gameJsonLd({ ...base, offers: [{ price: 2.49 }, { price: 4.5 }, { price: 19.99 }] });
    assert.equal(data["@type"], "Product");
    assert.deepEqual(data.offers, { "@type": "AggregateOffer", priceCurrency: "USD", lowPrice: "2.49", highPrice: "19.99", offerCount: 3 });
  });

  it("keeps a genuine free offer as 0.00", () => {
    const data = gameJsonLd({ ...base, offers: [{ price: 0 }, { price: 5 }] });
    assert.equal((data.offers as { lowPrice: string }).lowPrice, "0.00");
  });

  it("has no offers at all when there is no valid price (never a made-up $0)", () => {
    const data = gameJsonLd({ ...base, offers: [] });
    assert.equal("offers" in data, false);
  });

  it("leaves out a missing image", () => {
    assert.equal("image" in gameJsonLd({ ...base, image: null, offers: [] }), false);
  });
});

describe("toJsonLdScript", () => {
  it("escapes < so a title cannot close the <script> tag", () => {
    const text = toJsonLdScript(gameJsonLd({ ...base, title: "Evil </script><script>alert(1)</script>", offers: [] }));
    assert.equal(text.includes("<"), false);
    assert.equal(JSON.parse(text).name, "Evil </script><script>alert(1)</script>"); // still the same data
  });
});
