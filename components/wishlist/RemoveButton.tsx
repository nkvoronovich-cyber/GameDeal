"use client";

/**
 * "Remove" button for one item on the wishlist page. On success the whole
 * item disappears; on failure its own error appears under the button and the
 * game stays on the list. The message area is always rendered (role="status")
 * so screen readers announce a new error, and it is cleared while a retry is
 * running (audit task M6).
 */
import { useActionState } from "react";
import { removeFromWishlistAction, type WishlistActionState } from "@/app/wishlist/actions";

const initial: WishlistActionState = { ok: true };

export default function RemoveButton({ gameId, title }: { gameId: string; title: string }) {
  const [state, formAction, pending] = useActionState(removeFromWishlistAction, initial);

  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        if (pending) event.preventDefault(); // aria-disabled (not disabled) keeps focus on the button
      }}
      className="flex flex-col items-end gap-2"
    >
      <input type="hidden" name="gameId" value={gameId} />
      <button
        type="submit"
        aria-disabled={pending}
        className="btn border-transparent text-danger underline underline-offset-4 hover:border-danger"
      >
        {pending ? "Removing…" : "Remove"}
        <span className="sr-only"> {title} from wishlist</span>
      </button>
      <p role="status" aria-live="polite" className="text-caption text-danger">
        {!pending && !state.ok ? state.message : ""}
      </p>
    </form>
  );
}
