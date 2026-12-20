/**
 * Right side of the header: "Log in / Sign up" or "Wishlist / Account".
 * It reads the session cookie, which only exists at request time, so the
 * layout renders it inside <Suspense>; the rest of each page can still be
 * prerendered. Uses the fast getSessionEmail() because this is cosmetic:
 * the protected pages check the user properly themselves.
 */
import Link from "next/link";
import { getSessionEmail } from "@/lib/auth";

// 48px tall (min-h-12) so each link is an easy tap target.
const linkClass = "flex min-h-12 items-center px-2 font-mono text-caption tracking-wider uppercase hover:text-signal";

export default async function UserMenu() {
  const email = await getSessionEmail();

  if (email === null) {
    return (
      <ul className="flex items-center gap-2">
        <li>
          <Link href="/login" className={linkClass}>
            Log in
          </Link>
        </li>
        <li>
          <Link href="/signup" className="btn-primary">
            Sign up
          </Link>
        </li>
      </ul>
    );
  }

  return (
    <ul className="flex items-center gap-2">
      <li>
        <Link href="/wishlist" className={linkClass}>
          Wishlist
        </Link>
      </li>
      <li>
        <Link href="/account" className={linkClass}>
          Account
        </Link>
      </li>
    </ul>
  );
}
