"use server";

/**
 * Server Actions for the wishlist: add, remove, set target price.
 *
 * Every action:
 * 1. checks the user itself with requireUser() (never trusts the page or proxy),
 * 2. validates the form input with zod,
 * 3. talks to Supabase AS THE USER, so Row Level Security applies,
 * 4. returns a small state object that the form shows (no thrown errors for
 *    expected problems like "limit reached").
 * The title and cover are looked up on the server from CheapShark, never taken
 * from the form, so a user cannot save a fake title for a real game id.
 */
import { refresh, revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { getGameDetails } from "@/lib/cheapshark";
import { createClient } from "@/lib/supabase/server";
import { gameIdSchema, targetPriceSchema, THUMB_MAX_LENGTH, WISHLIST_LIMIT } from "@/lib/validation";

export type WishlistActionState = { ok: boolean; message?: string };

const INVALID_GAME: WishlistActionState = { ok: false, message: "This game could not be found." };
// CheapShark did not answer: we cannot tell whether the game exists (audit M5).
const PRICE_SERVICE_DOWN: WishlistActionState = {
  ok: false,
  message: "The price service is not responding, so the game was not added. Please try again in a minute.",
};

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
  const gameId = gameIdSchema.safeParse(text(formData, "gameId"));
  if (!gameId.success) return INVALID_GAME;
  await requireUser(`/game/${gameId.data}`);

  let game;
  try {
    game = await getGameDetails(gameId.data);
  } catch (error) {
    console.error("Add to wishlist: game lookup failed", error);
    return PRICE_SERVICE_DOWN;
  }
  if (!game) return INVALID_GAME; // CheapShark says this id does not exist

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
    // 23505 = unique violation: the game is already on the list (e.g. double click).
    if (error.code !== "23505") {
      if (error.message.includes("wishlist_limit")) {
        return { ok: false, message: `Your wishlist is full (${WISHLIST_LIMIT} games). Remove a game first.` };
      }
      console.error("Add to wishlist failed", error.code, error.message);
      return { ok: false, message: "Could not add the game. Please try again." };
    }
  }

  refreshPages();
  return { ok: true, message: "Added to your wishlist." };
}

export async function removeFromWishlistAction(
  _previous: WishlistActionState,
  formData: FormData,
): Promise<WishlistActionState> {
  const gameId = gameIdSchema.safeParse(text(formData, "gameId"));
  if (!gameId.success) return INVALID_GAME;
  const user = await requireUser("/wishlist");

  const supabase = await createClient();
  // The user_id filter is redundant with RLS; it documents the intent and uses the index.
  const { error } = await supabase
    .from("wishlist_items")
    .delete()
    .eq("user_id", user.id)
    .eq("game_id", gameId.data);

  if (error) {
    console.error("Remove from wishlist failed", error.code, error.message);
    return { ok: false, message: "Could not remove the game. Please try again." };
  }

  refreshPages();
  return { ok: true, message: "Removed from your wishlist." };
}

export async function setTargetPriceAction(
  _previous: WishlistActionState,
  formData: FormData,
): Promise<WishlistActionState> {
  const gameId = gameIdSchema.safeParse(text(formData, "gameId"));
  if (!gameId.success) return INVALID_GAME;
  const targetPrice = targetPriceSchema.safeParse(text(formData, "targetPrice"));
  if (!targetPrice.success) return { ok: false, message: targetPrice.error.issues[0].message };
  const user = await requireUser("/wishlist");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("wishlist_items")
    .update({ target_price: targetPrice.data })
    .eq("user_id", user.id)
    .eq("game_id", gameId.data)
    .select("id");

  if (error) {
    console.error("Set target price failed", error.code, error.message);
    return { ok: false, message: "Could not save the target price. Please try again." };
  }
  if (data.length === 0) return { ok: false, message: "This game is no longer on your wishlist." };

  refreshPages();
  return { ok: true, message: targetPrice.data === null ? "Target price removed." : "Target price saved." };
}
