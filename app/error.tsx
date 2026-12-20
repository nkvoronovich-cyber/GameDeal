"use client"; // Error boundaries must be Client Components.

/**
 * Last-resort error state for any page without its own error.tsx.
 * Home and search handle CheapShark failures inline, so this only shows for
 * unexpected bugs.
 */
import Link from "next/link";
import { useEffect } from "react";

export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert" className="flex flex-col items-start gap-4">
      <h1 className="text-display font-semibold">Something went wrong</h1>
      <p className="max-w-prose text-muted">Please try again. If it keeps happening, come back later.</p>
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
