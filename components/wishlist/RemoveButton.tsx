"use client";

/** "Remove" button for one item on the wishlist page. */
import { useActionState } from "react";
import { removeFromWishlistAction, type WishlistActionState } from "@/app/wishlist/actions";

const initial: WishlistActionState = { ok: true };

export default function RemoveButton({ gameId, title }: { gameId: string; title: string }) {
  const [state, formAction, pending] = useActionState(removeFromWishlistAction, initial);

  return (
    <form action={formAction} className="flex flex-col items-end gap-2">
      <input type="hidden" name="gameId" value={gameId} />
      <button
        type="submit"
        disabled={pending}
        className="btn border-transparent text-danger underline underline-offset-4 hover:border-danger"
      >
        {pending ? "Removing…" : "Remove"}
        <span className="sr-only"> {title} from wishlist</span>
      </button>
      {!state.ok && (
        <p aria-live="polite" className="text-caption text-danger">
          {state.message}
        </p>
      )}
    </form>
  );
}
