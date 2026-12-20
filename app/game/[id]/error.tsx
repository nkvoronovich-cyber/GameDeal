"use client"; // Error boundaries must be Client Components.

/**
 * Error state for /game/[id], e.g. when CheapShark is down or times out.
 * `retry()` re-fetches and re-renders the page without a full reload.
 * In production Next.js hides the real error message from the browser, so
 * we show our own friendly text.
 */
import Link from "next/link";
import { useEffect } from "react";

export default function GameError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert" className="flex flex-col items-start gap-4">
      <h1 className="text-display font-semibold">Prices could not be loaded</h1>
      <p className="max-w-prose text-muted">
        The price service did not respond. This is usually temporary.
      </p>
      <div className="flex gap-4">
        <button
          type="button"
          onClick={() => retry()}
          className="btn-primary"
        >
          Try again
        </button>
        <Link href="/" className="btn-secondary">
          Back to home
        </Link>
      </div>
    </div>
  );
}
