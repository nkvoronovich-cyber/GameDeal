/**
 * 404 page: shown for unknown URLs and when a page calls notFound()
 * (e.g. /game/abc or a game id CheapShark does not know).
 * Next.js adds `noindex` to this page automatically.
 */
import type { Metadata } from "next";
import Link from "next/link";
import SearchForm from "@/components/SearchForm";

export const metadata: Metadata = {
  title: "Page not found",
};

export default function NotFound() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-display font-semibold">We couldn’t find that page</h1>
      <p className="max-w-prose text-muted">
        The game may not exist or the link may be wrong. Try searching for it instead.
      </p>
      <SearchForm />
      <Link href="/" className="link">
        Back to top deals
      </Link>
    </div>
  );
}
