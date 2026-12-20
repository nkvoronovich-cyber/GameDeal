/**
 * Loading state for /game/[id]. Next.js wraps the page in <Suspense> and
 * shows this skeleton until the game data is ready. Its shape matches the
 * real page (banner, status, price boxes, offer list).
 */
export default function GameLoading() {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-12">
      <span className="sr-only">Loading game prices…</span>
      <div className="flex flex-col gap-6" aria-hidden="true">
        <div className="-mx-4 h-56 animate-pulse bg-panel sm:mx-0 sm:h-80" />
        <div className="h-8 w-32 animate-pulse bg-raised" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2" aria-hidden="true">
        <div className="h-28 animate-pulse bg-panel" />
        <div className="h-28 animate-pulse bg-panel" />
      </div>
      <ul aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="flex min-h-12 items-center gap-4 border-b border-line py-4">
            <div className="size-8 animate-pulse bg-raised" />
            <div className="h-4 flex-1 animate-pulse bg-raised" />
            <div className="h-4 w-16 animate-pulse bg-raised" />
          </li>
        ))}
      </ul>
    </div>
  );
}
