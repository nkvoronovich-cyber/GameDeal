/**
 * A tiny stand-in for the CheapShark API, for the integration test.
 * (Audit task M9: "use local provider fixtures".)
 *
 * Why: with the real API, prices change every day, so a test like "target
 * $3.00 is reached" passes or fails depending on the market. Here every price
 * is fixed, so the expected results are known in advance. It also means the
 * test never sends traffic to CheapShark.
 *
 * The game ids are made unique for each run (`runId`), so a leftover row or a
 * cached response from an earlier run can never make this run pass.
 * Only the endpoints the app uses are implemented, with the same JSON shapes
 * (and string-typed numbers) as the real API. Every request is logged, so the
 * test can prove the app really talked to this server.
 */
import { createServer } from "node:http";

/**
 * Fixed catalogue. Prices are strings, as CheapShark sends them.
 *
 * Quest and Racer are normal games. Glitch, Unknown and Freebie are the edge
 * cases of audit task H1 ("unknown is not zero"):
 * - Glitch: one offer has price null; two editions at the SAME store are rated
 *   4 and 7; /deals also returns a rating of 10 for a deal that is no longer
 *   offered (it must not change the verdict).
 * - Unknown: every price is blank or not a number, and there is no all-time low.
 * - Freebie: genuinely free (price "0.00"), with an out-of-range rating (11).
 * - Soldout: CheapShark confirms there are no offers (empty deal list).
 * - Nohistory: a valid price, but no all-time-low field at all.
 * Provider failures (audit task M5) use the ids listed under rateLimitedId below.
 */
export function makeCatalogue(runId) {
  const id = (n) => `8${runId}${n}`;
  const [questId, racerId, glitchId, unknownId, freebieId] = [id(1), id(2), id(4), id(5), id(6)];
  const [soldoutId, nohistoryId] = [id(8), id("83")];
  const deal = (gameId, storeID, price, retailPrice, savings, suffix = "") => ({
    storeID,
    dealID: `fixture-${gameId}-${storeID}${suffix}`,
    price,
    retailPrice,
    savings,
  });
  const games = {
    [questId]: {
      info: { title: `Fixture Quest ${runId}`, thumb: "https://example.invalid/quest.jpg", steamAppID: null },
      cheapestPriceEver: { price: "9.99", date: 1700000000 },
      // Deliberately NOT sorted by price: the app must sort them itself.
      deals: [deal(questId, "7", "15.00", "49.99", "69.993999"), deal(questId, "1", "12.34", "49.99", "75.315063")],
    },
    [racerId]: {
      info: { title: `Fixture Racer ${runId}`, thumb: "https://example.invalid/racer.jpg", steamAppID: null },
      cheapestPriceEver: { price: "4.50", date: 1700000000 },
      deals: [deal(racerId, "11", "4.50", "20.00", "77.500000")],
    },
    [glitchId]: {
      info: { title: `Fixture Glitch ${runId}`, thumb: "https://example.invalid/glitch.jpg", steamAppID: null },
      cheapestPriceEver: { price: "3.00", date: 1700000000 },
      deals: [
        deal(glitchId, "7", null, "19.99", "100.000000"),
        deal(glitchId, "1", "9.99", "19.99", "50.025013", "-deluxe"),
        deal(glitchId, "1", "4.99", "19.99", "75.037519"),
      ],
    },
    [unknownId]: {
      info: { title: `Fixture Unknown ${runId}`, thumb: "https://example.invalid/unknown.jpg", steamAppID: null },
      cheapestPriceEver: { price: null, date: 1700000000 },
      deals: [deal(unknownId, "1", "", "19.99", "0"), deal(unknownId, "7", "abc", "19.99", "0")],
    },
    [freebieId]: {
      info: { title: `Fixture Freebie ${runId}`, thumb: "https://example.invalid/freebie.jpg", steamAppID: null },
      cheapestPriceEver: { price: "0.00", date: 1700000000 },
      deals: [deal(freebieId, "1", "0.00", "9.99", "100.000000")],
    },
    [soldoutId]: {
      info: { title: `Fixture Soldout ${runId}`, thumb: "https://example.invalid/soldout.jpg", steamAppID: null },
      cheapestPriceEver: { price: "5.00", date: 1700000000 },
      deals: [],
    },
    [nohistoryId]: {
      info: { title: `Fixture Nohistory ${runId}`, thumb: "https://example.invalid/nohistory.jpg", steamAppID: null },
      deals: [deal(nohistoryId, "7", "6.66", "19.99", "66.683342")],
    },
  };
  const ratings = {
    [`fixture-${questId}-1`]: "9.5",
    [`fixture-${questId}-7`]: "8.1",
    [`fixture-${racerId}-11`]: "7.0",
    [`fixture-${glitchId}-1`]: "4.0",
    [`fixture-${glitchId}-1-deluxe`]: "7.0",
    [`fixture-${glitchId}-7`]: "6.0",
    [`fixture-${unknownId}-1`]: "5.0",
    [`fixture-${unknownId}-7`]: "5.0",
    [`fixture-${freebieId}-1`]: "11",
  };
  // What /games?title= reports as each game's cheapest price.
  const searchCheapest = { [questId]: "12.34", [racerId]: "4.50", [glitchId]: "4.99", [unknownId]: "", [freebieId]: "0.00" };
  const stores = [
    { storeID: "1", storeName: "Fixture Store One", isActive: 1, images: { logo: "/img/stores/logos/0.png", icon: "/img/stores/icons/0.png" } },
    { storeID: "7", storeName: "Fixture Store Seven", isActive: 1, images: { logo: "/img/stores/logos/6.png", icon: "/img/stores/icons/6.png" } },
    { storeID: "11", storeName: "Fixture Store Eleven", isActive: 1, images: { logo: "/img/stores/logos/10.png", icon: "/img/stores/icons/10.png" } },
  ];
  // A stale /deals row: same game, but this deal is no longer in its offers.
  const staleRow = {
    dealID: `fixture-${glitchId}-gone`,
    gameID: glitchId,
    storeID: "11",
    title: games[glitchId].info.title,
    salePrice: "1.00",
    normalPrice: "19.99",
    savings: "94.997499",
    dealRating: "10.0",
    thumb: games[glitchId].info.thumb,
    steamAppID: null,
  };
  return {
    questId,
    racerId,
    glitchId,
    unknownId,
    freebieId,
    soldoutId,
    nohistoryId,
    games,
    stores,
    searchCheapest,
    // Audit task M5 (provider failures), see startFixtureServer:
    rateLimitedId: id("80"), // /games?id= answers 429
    serverErrorId: id("81"), // /games?id= answers 503
    slowId: id("82"), // /games?id= answers after 12 s (the app gives up after 10 s)
    // 50 generated games for a full wishlist. Sorted, they form two batches of 25:
    // 9<run>00–24 load (except 07, a malformed record); the batch 9<run>25–49 answers 503.
    bulkIds: Array.from({ length: 50 }, (_, i) => `9${runId}${String(i).padStart(2, "0")}`),
    bulkMalformedId: `9${runId}07`,
    bulkFailingMarker: `9${runId}49`,
    bulkGame: (bulkId) => ({
      info: { title: `Bulk ${bulkId.slice(-2)} ${runId}`, thumb: "https://example.invalid/bulk.jpg", steamAppID: null },
      cheapestPriceEver: { price: "1.00", date: 1700000000 },
      // Game 03 is confirmed sold out everywhere; the others cost $2.<nn>.
      deals: bulkId.endsWith("03") ? [] : [{ storeID: "1", dealID: `fixture-${bulkId}-1`, price: `2.${bulkId.slice(-2)}`, retailPrice: "9.99", savings: "70" }],
    }),
    bulkSoldoutId: `9${runId}03`,
    /** What the test expects to see, in one place. */
    expected: {
      questBestPrice: 12.34,
      questBestStore: "1",
      questTitle: games[questId].info.title,
      racerTitle: games[racerId].info.title,
      glitchTitle: games[glitchId].info.title,
      unknownTitle: games[unknownId].info.title,
      freebieTitle: games[freebieId].info.title,
      glitchBestPrice: 4.99,
    },
    dealRows() {
      const rows = Object.entries(games).flatMap(([gameID, game]) =>
        game.deals.map((d) => ({
          dealID: d.dealID,
          gameID,
          storeID: d.storeID,
          title: game.info.title,
          salePrice: d.price,
          normalPrice: d.retailPrice,
          savings: d.savings,
          dealRating: ratings[d.dealID],
          thumb: game.info.thumb,
          steamAppID: null,
        })),
      );
      return [...rows, staleRow];
    },
  };
}

/**
 * Starts the server on 127.0.0.1 with a free port.
 * @returns {Promise<{ baseUrl: string, requests: string[], unhandled: string[], close: () => Promise<void> }>}
 */
export async function startFixtureServer(catalogue) {
  const requests = [];
  // Switches a test can flip before starting an app (audit task M5).
  const faults = { stores: false };
  const unhandled = []; // paths the app asked for that no fixture answers
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    requests.push(`${url.pathname}${url.search}`);
    const send = (status, body) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const q = url.searchParams;

    if (url.pathname === "/api/1.0/stores") {
      return faults.stores ? send(500, { error: "fixture: stores down" }) : send(200, catalogue.stores);
    }

    if (url.pathname === "/api/1.0/deals") {
      let rows = catalogue.dealRows();
      if (q.get("title")) {
        const title = q.get("title").toLowerCase();
        rows = rows.filter((r) => (q.get("exact") === "1" ? r.title.toLowerCase() === title : r.title.toLowerCase().includes(title)));
      }
      rows.sort((a, b) => Number(b.dealRating) - Number(a.dealRating));
      return send(200, rows.slice(0, Number(q.get("pageSize") ?? 60)));
    }

    if (url.pathname === "/api/1.0/games") {
      if (q.get("id")) {
        const gameId = q.get("id");
        if (gameId === catalogue.rateLimitedId) return send(429, { error: "fixture: too many requests" });
        if (gameId === catalogue.serverErrorId) return send(503, { error: "fixture: unavailable" });
        if (gameId === catalogue.slowId) return void setTimeout(() => send(200, catalogue.games[catalogue.questId]), 12_000);
        if (catalogue.bulkIds.includes(gameId)) return send(200, catalogue.bulkGame(gameId));
        const game = catalogue.games[gameId];
        return game ? send(200, game) : send(404, []); // like the real API
      }
      if (q.get("ids")) {
        const ids = q.get("ids").split(",");
        if (ids.includes(catalogue.bulkFailingMarker)) return send(503, { error: "fixture: batch failed" });
        const found = {};
        for (const id of ids) {
          if (id === catalogue.bulkMalformedId) found[id] = { info: null, deals: "broken" };
          else if (catalogue.bulkIds.includes(id)) found[id] = catalogue.bulkGame(id);
          else if (catalogue.games[id]) found[id] = catalogue.games[id];
        }
        return send(200, found);
      }
      if (q.get("title")) {
        const title = q.get("title").toLowerCase();
        const results = Object.entries(catalogue.games)
          .filter(([, g]) => g.info.title.toLowerCase().includes(title))
          .map(([gameID, g]) => ({
            gameID,
            external: g.info.title,
            cheapest: catalogue.searchCheapest[gameID],
            thumb: g.info.thumb,
          }));
        return send(200, results);
      }
    }

    unhandled.push(`${url.pathname}${url.search}`);
    send(404, { error: "not implemented in fixtures" });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}/api/1.0`,
    requests,
    unhandled,
    faults,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
