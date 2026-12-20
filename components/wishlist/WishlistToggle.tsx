"use client";

/**
 * "Add to wishlist" / "Remove" button on the game page.
 * Client Component only to show the pending state and the result message;
 * the work happens in Server Actions (app/wishlist/actions.ts). After an
 * action succeeds, the server re-renders the page and sends a new
 * `onWishlist` value, which flips the button.
 *
 * Feedback rules (audit task M6):
 * - The message is the result of the action submitted LAST (each result has
 *   a server timestamp, see lib/actionFeedback.ts), success or error.
 * - While a request is running, the old message is cleared and the button
 *   says "Adding…" / "Removing…". It is marked aria-disabled, not disabled:
 *   a browser takes keyboard focus away from a button that becomes disabled.
 *   A second press while busy is ignored by the onSubmit guard instead.
 * - The <button> is the first element of the form in both states, so React
 *   keeps the same DOM element when it flips and keyboard focus stays on it.
 * - The message area is always in the page (role="status"), so screen
 *   readers announce each new result once.
 */
import Link from "next/link";
import { useActionState } from "react";
import {
  addToWishlistAction,
  removeFromWishlistAction,
  type WishlistActionState,
} from "@/app/wishlist/actions";
import { latestResult } from "@/lib/actionFeedback";

const initial: WishlistActionState = { ok: true };

export default function WishlistToggle({ gameId, onWishlist }: { gameId: string; onWishlist: boolean }) {
  const [addState, addAction, adding] = useActionState(addToWishlistAction, initial);
  const [removeState, removeAction, removing] = useActionState(removeFromWishlistAction, initial);
  const pending = adding || removing;
  const latest = pending ? null : latestResult(addState, removeState);

  let label = onWishlist ? "Remove" : "+ Add to wishlist";
  if (adding) label = "Adding…";
  if (removing) label = "Removing…";

  return (
    <div className="flex flex-col gap-2">
      <form
        action={onWishlist ? removeAction : addAction}
        onSubmit={(event) => {
          if (pending) event.preventDefault(); // already busy: ignore double presses
        }}
        className="flex flex-wrap items-center gap-2"
      >
        <input type="hidden" name="gameId" value={gameId} />
        <button type="submit" aria-disabled={pending} className={onWishlist ? "btn-secondary" : "btn-primary"}>
          {label}
        </button>
        {onWishlist && (
          <>
            {/* order-first: shown before the button, but after it in the DOM (see above). */}
            <span className="order-first font-mono text-caption text-buy uppercase">✓ On your wishlist</span>
            <Link href="/wishlist" className="link text-caption">
              Set a target price
            </Link>
          </>
        )}
      </form>
      <p role="status" aria-live="polite" className={`text-caption ${latest && !latest.ok ? "text-danger" : "text-muted"}`}>
        {latest?.message ?? ""}
      </p>
    </div>
  );
}
