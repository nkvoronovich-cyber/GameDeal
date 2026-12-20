"use server";

/**
 * Server Actions for the wishlist: add, remove, set target price.
 *
 * Every action:
 * 0. is rate limited per IP address (lib/requestLimits.ts),
 * 1. checks the user itself with requireUser() (never trusts the page or proxy),
 * 2. validates the form input with zod,
 * 3. talks to Supabase AS THE USER, so Row Level Security applies,
 * 4. returns a small state object that the form shows (no thrown errors for
 *    expected problems like "limit reached").
 * The title and cover are looked up on the server from CheapShark, never taken
 * from the form, so a user cannot save a fake title for a real game id.
 */
import { refresh, revalidatePath } from "next/cache";
import { AUTH_UNAVAILABLE_MESSAGE, requireUser } from "@/lib/auth";
import { getGameDetails } from "@/lib/cheapshark";
import { createClient } from "@/lib/supabase/server";
import { actionResult, type ActionResult } from "@/lib/actionFeedback";
import { allowRequest, RATE_LIMIT_MESSAGE } from "@/lib/requestLimits";
import { gameIdSchema, targetPriceSchema, THUMB_MAX_LENGTH, WISHLIST_LIMIT } from "@/lib/validation";

// Every result is stamped with the time it was produced (actionResult), so a
// component with several forms can show the one submitted last (audit M6).
export type WishlistActionState = ActionResult;

const invalidGame = () => actionResult(false, "This game could not be found.");
// CheapShark did not answer: we cannot tell whether the game exists (audit M5).
const priceServiceDown = () =>
  actionResult(false, "The price service is not responding, so the game was not added. Please try again in a minute.");

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/** Re-render the current page and drop any prefetched copy of /wishlist. */
function refreshPages() {
  revalidatePath("/wishlist");
  refresh();
}

export async function addToWishlistAction(
  _previous: WishlistActionState,
  formData: FormData,
): Promise<WishlistActionState> {
  if (!(await allowRequest("wishlist"))) return actionResult(false, RATE_LIMIT_MESSAGE);
  const gameId = gameIdSchema.safeParse(text(formData, "gameId"));
  if (!gameId.success) return invalidGame();
  const auth = await requireUser(`/game/${gameId.data}`);
  if (auth.status === "unavailable") return actionResult(false, AUTH_UNAVAILABLE_MESSAGE);

  let game;
  try {
    game = await getGameDetails(gameId.data);
  } catch (error) {
    console.error("Add to wishlist: game lookup failed", error);
    return priceServiceDown();
  }
  if (!game) return invalidGame(); // CheapShark says this id does not exist

  const supabase = await createClient();
  const { error } = await supabase.from("wishlist_items").insert({
    // Only these four columns may be sent (column-level grant, audit L2):
    // id, user_id (= auth.uid()) and created_at are always set by the database.
    game_id: gameId.data,
    title: game.info.title.slice(0, 200),
    // A cover that breaks the database rules is dropped, not allowed to fail the add.
    thumb: game.info.thumb.startsWith("https://") && game.info.thumb.length <= THUMB_MAX_LENGTH ? game.info.thumb : null,
  });

  if (error) {
    // 23505 = unique violation: the game is already on the list (a double
    // click, a retry, another tab). Nothing changed, the user got what they
    // wanted, so it counts as success. The database checks this before the
    // 50-game limit, so it works on a full list too (audit M7).
    if (error.code === "23505") {
      refreshPages();
      return actionResult(true, "Already on your wishlist.");
    }
    if (error.message.includes("wishlist_limit")) {
      return actionResult(false, `Your wishlist is full (${WISHLIST_LIMIT} games). Remove a game first.`);
    }
    console.error("Add to wishlist failed", error.code, error.message);
    return actionResult(false, "Could not add the game. Please try again.");
  }

  refreshPages();
  return actionResult(true, "Added to your wishlist.");
}

export async function removeFromWishlistAction(
  _previous: WishlistActionState,
  formData: FormData,
): Promise<WishlistActionState> {
  if (!(await allowRequest("wishlist"))) return actionResult(false, RATE_LIMIT_MESSAGE);
  const gameId = gameIdSchema.safeParse(text(formData, "gameId"));
  if (!gameId.success) return invalidGame();
  const auth = await requireUser("/wishlist");
  if (auth.status === "unavailable") return actionResult(false, AUTH_UNAVAILABLE_MESSAGE);
  const user = auth.user;

  const supabase = await createClient();
  // The user_id filter is redundant with RLS; it documents the intent and uses the index.
  const { error } = await supabase
    .from("wishlist_items")
    .delete()
    .eq("user_id", user.id)
    .eq("game_id", gameId.data);

  if (error) {
    console.error("Remove from wishlist failed", error.code, error.message);
    return actionResult(false, "Could not remove the game. Please try again.");
  }

  refreshPages();
  return actionResult(true, "Removed from your wishlist.");
}

export async function setTargetPriceAction(
  _previous: WishlistActionState,
  formData: FormData,
): Promise<WishlistActionState> {
  if (!(await allowRequest("wishlist"))) return actionResult(false, RATE_LIMIT_MESSAGE);
  const gameId = gameIdSchema.safeParse(text(formData, "gameId"));
  if (!gameId.success) return invalidGame();
  const targetPrice = targetPriceSchema.safeParse(text(formData, "targetPrice"));
  if (!targetPrice.success) return actionResult(false, targetPrice.error.issues[0].message);
  const auth = await requireUser("/wishlist");
  if (auth.status === "unavailable") return actionResult(false, AUTH_UNAVAILABLE_MESSAGE);
  const user = auth.user;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("wishlist_items")
    .update({ target_price: targetPrice.data })
    .eq("user_id", user.id)
    .eq("game_id", gameId.data)
    .select("id");

  if (error) {
    console.error("Set target price failed", error.code, error.message);
    return actionResult(false, "Could not save the target price. Please try again.");
  }
  if (data.length === 0) return actionResult(false, "This game is no longer on your wishlist.");

  refreshPages();
  return actionResult(true, targetPrice.data === null ? "Target price removed." : "Target price saved.");
}
