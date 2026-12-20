/**
 * Log-out button. A plain <form> posting to a Server Action: logging out
 * changes state, so it must be a POST, never a GET link (a GET could be
 * triggered by an <img> on another site). Works without JavaScript.
 */
import { logOutAction } from "@/app/auth/actions";

export default function LogOutButton({ className = "" }: { className?: string }) {
  return (
    <form action={logOutAction}>
      <button type="submit" className={className}>
        Log out
      </button>
    </form>
  );
}
