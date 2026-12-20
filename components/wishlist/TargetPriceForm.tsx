"use client";

/**
 * Target price input for one wishlist item. Empty + Save removes the target.
 * The value is validated twice: by the browser (inputMode, pattern) for quick
 * feedback, and by zod in setTargetPriceAction, which is the check that counts.
 */
import { useActionState } from "react";
import { setTargetPriceAction, type WishlistActionState } from "@/app/wishlist/actions";

const initial: WishlistActionState = { ok: true };

export default function TargetPriceForm({ gameId, title, targetPrice }: { gameId: string; title: string; targetPrice: number | null }) {
  const [state, formAction, pending] = useActionState(setTargetPriceAction, initial);
  const inputId = `target-${gameId}`;
  const messageId = `${inputId}-message`;

  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        if (pending) event.preventDefault(); // aria-disabled (not disabled) keeps focus on Save
      }}
      className="flex flex-col gap-2"
    >
      <input type="hidden" name="gameId" value={gameId} />
      <label htmlFor={inputId} className="label-caps">
        Target price (USD)<span className="sr-only"> for {title}</span>
      </label>
      <div className="flex gap-2">
        <input
          id={inputId}
          name="targetPrice"
          type="text"
          inputMode="decimal"
          pattern="\d{1,6}([.,]\d{1,2})?"
          placeholder="e.g. 9.99"
          defaultValue={targetPrice === null ? "" : targetPrice.toFixed(2)}
          aria-describedby={messageId}
          aria-invalid={!pending && !state.ok ? true : undefined}
          className="field w-28 font-mono tabular-nums"
        />
        <button
          type="submit"
          aria-disabled={pending}
          className="btn-secondary"
        >
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
      {/* Cleared while saving, so an old error never stands next to a new attempt (audit M6). */}
      <p id={messageId} role="status" aria-live="polite" className={`text-caption ${state.ok ? "text-muted" : "text-danger"}`}>
        {pending ? "" : (state.message ?? "")}
      </p>
    </form>
  );
}
