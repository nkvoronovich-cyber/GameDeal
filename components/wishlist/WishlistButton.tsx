/**
 * Server part of the game page's wishlist button: works out whether the
 * visitor is logged in and whether this game is already on their list, then
 * renders the right control. Logged-out visitors get a "Log in" link that
 * brings them back to this game afterwards.
 */
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import WishlistToggle from "./WishlistToggle";

export default async function WishlistButton({ gameId }: { gameId: string }) {
  const user = await getCurrentUser();
  if (!getSupabaseConfig()) return null; // accounts switched off: hide the feature

  if (!user) {
    return (
      <p className="text-muted">
        <Link href={`/login?next=/game/${gameId}`} className="link">
          Log in
        </Link>{" "}
        to add this game to your wishlist.
      </p>
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("wishlist_items")
    .select("id")
    .eq("user_id", user.id)
    .eq("game_id", gameId)
    .maybeSingle();

  if (error) {
    return <p className="text-caption text-danger">Wishlist is unavailable right now.</p>;
  }

  return <WishlistToggle gameId={gameId} onWishlist={data !== null} />;
}
