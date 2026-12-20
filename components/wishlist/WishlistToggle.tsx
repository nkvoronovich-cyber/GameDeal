"use client";

/**
 * "Add to wishlist" / "Remove" button on the game page.
 * Client Component only to show the pending state and the result message;
 * the work happens in Server Actions (app/wishlist/actions.ts). After an
 * action succeeds, the server re-renders the page and sends a new
 * `onWishlist` value, which flips the button.
 */
import Link from "next/link";
import { useActionState } from "react";
import {
  addToWishlistAction,
  removeFromWishlistAction,
  type WishlistActionState,
} from "@/app/wishlist/actions";

const initial: WishlistActionState = { ok: true };

export default function WishlistToggle({ gameId, onWishlist }: { gameId: string; onWishlist: boolean }) {
  const [addState, addAction, adding] = useActionState(addToWishlistAction, initial);
  const [removeState, removeAction, removing] = useActionState(removeFromWishlistAction, initial);
  // The message belongs to the form on screen: while the game is not on the
  // list that is the "add" form, so a failed add (still not on the list) shows
  // its error and the user can press the button again.
  const state = onWishlist ? removeState : addState;
  const pending = adding || removing;

  return (
    <div className="flex flex-col gap-2">
      <form action={onWishlist ? removeAction : addAction} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="gameId" value={gameId} />
        {onWishlist ? (
          <>
            <span className="font-mono text-caption text-buy uppercase">✓ On your wishlist</span>
            <button
              type="submit"
              disabled={pending}
              className="btn-secondary"
            >
              {removing ? "Removing…" : "Remove"}
            </button>
            <Link href="/wishlist" className="link text-caption">
              Set a target price
            </Link>
          </>
        ) : (
          <button
            type="submit"
            disabled={pending}
            className="btn-primary"
          >
            {adding ? "Adding…" : "+ Add to wishlist"}
          </button>
        )}
      </form>
      {/* aria-live: screen readers announce the result after the click. */}
      <p aria-live="polite" className={`text-caption ${state.ok ? "text-muted" : "text-danger"}`}>
        {state.ok ? "" : state.message}
      </p>
    </div>
  );
}
