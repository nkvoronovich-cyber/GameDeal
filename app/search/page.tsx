/**
 * /search?q=... : list of games whose title matches the query.
 *
 * `searchParams` is only known at request time, so everything that reads it
 * is inside <Suspense>; the heading is static and shows immediately.
 * The query is validated with zod before it reaches lib/cheapshark.ts.
 * Search result pages are marked `noindex`: they are thin, endless variations
 * that search engines should not index (game pages are what we want indexed).
 */
import type { Metadata } from "next";
import { Suspense } from "react";
import GameRow from "@/components/GameRow";
import ListSkeleton from "@/components/ListSkeleton";
import SearchForm from "@/components/SearchForm";
import StateMessage from "@/components/StateMessage";
import { searchGames, type SearchResult } from "@/lib/cheapshark";
import { firstValue, searchQuerySchema } from "@/lib/validation";

export async function generateMetadata({ searchParams }: PageProps<"/search">): Promise<Metadata> {
  const parsed = searchQuerySchema.safeParse(firstValue((await searchParams).q));
  return {
    title: parsed.success ? `Results for "${parsed.data}"` : "Search games",
    description: "Search PC games and compare their prices across stores.",
    robots: { index: false, follow: true },
  };
}

export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-display font-semibold">Search games</h1>
      <Suspense
        fallback={
          <>
            <SearchForm />
            <ListSkeleton label="Loading search…" />
          </>
        }
      >
        <SearchContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function SearchContent({ searchParams }: Pick<PageProps<"/search">, "searchParams">) {
  const raw = firstValue((await searchParams).q);
  const parsed = searchQuerySchema.safeParse(raw);

  return (
    <>
      <SearchForm defaultValue={raw.slice(0, 100)} />
      {parsed.success ? (
        // `key` makes the skeleton show again for every new query.
        <Suspense key={parsed.data} fallback={<ListSkeleton label="Searching…" />}>
          <SearchResults query={parsed.data} />
        </Suspense>
      ) : (
        <StateMessage kind="empty" title={parsed.error.issues[0].message}>
          Try a title like “Portal” or “Stardew Valley”.
        </StateMessage>
      )}
    </>
  );
}

async function SearchResults({ query }: { query: string }) {
  let results: SearchResult[];
  try {
    results = await searchGames(query);
  } catch (error) {
    console.error("Search failed", error);
    return (
      <StateMessage kind="error" title="Search is not available right now.">
        The price service did not respond. Please try again in a minute.
      </StateMessage>
    );
  }

  if (results.length === 0) {
    return (
      <StateMessage kind="empty" title={`No games found for “${query}”.`}>
        Check the spelling or try a shorter title.
      </StateMessage>
    );
  }

  return (
    <section aria-label="Search results" className="flex flex-col gap-4">
      <p className="text-caption text-muted" aria-live="polite">
        {results.length} {results.length === 1 ? "game" : "games"} found
      </p>
      <ul>
        {results.map((game) => (
          <GameRow
            key={game.gameID}
            gameId={game.gameID}
            title={game.external}
            thumb={game.thumb}
            price={game.cheapest}
            detail="Cheapest current price"
          />
        ))}
      </ul>
    </section>
  );
}
