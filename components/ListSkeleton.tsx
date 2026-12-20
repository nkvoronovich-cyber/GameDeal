/**
 * Placeholder rows shown while a list of games is loading. Same height as a
 * real board row, so the page does not jump when the data arrives.
 */
export default function ListSkeleton({ rows = 6, label }: { rows?: number; label: string }) {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      <ul aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => (
          <li key={i} className="flex min-h-12 items-center gap-4 border-b border-line py-2">
            <div className="h-8 w-16 animate-pulse bg-raised sm:h-11 sm:w-28" />
            <div className="h-4 flex-1 animate-pulse bg-raised" />
            <div className="h-4 w-16 animate-pulse bg-raised" />
          </li>
        ))}
      </ul>
    </div>
  );
}
