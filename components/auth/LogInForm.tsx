"use client";

/**
 * Log-in form. A Client Component only because `useActionState` shows the
 * Server Action's result (error message) and a "pending" state without a
 * full page reload. The credentials are checked on the server (logInAction).
 */
import { useActionState } from "react";
import { logInAction, type AuthFormState } from "@/app/auth/actions";
import StateMessage from "@/components/StateMessage";
import FormField from "./FormField";

const initialState: AuthFormState = { status: "idle" };

export default function LogInForm({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState(logInAction, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="next" value={next} />
      {state.message && <StateMessage kind="error" title={state.message} />}
      <FormField
        id="email"
        name="email"
        type="email"
        label="Email"
        autoComplete="email"
        required
        error={state.fieldErrors?.email}
      />
      <FormField
        id="password"
        name="password"
        type="password"
        label="Password"
        autoComplete="current-password"
        required
        error={state.fieldErrors?.password}
      />
      <button
        type="submit"
        disabled={pending}
        className="btn-primary"
      >
        {pending ? "Logging in…" : "Log in"}
      </button>
    </form>
  );
}
