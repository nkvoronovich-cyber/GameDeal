"use client";

/**
 * Sign-up form (email + password + optional display name). After a
 * successful submit it is replaced by a "check your email" message, because
 * the account is only usable once the email address has been confirmed.
 */
import { useActionState } from "react";
import { signUpAction, type AuthFormState } from "@/app/auth/actions";
import StateMessage from "@/components/StateMessage";
import FormField from "./FormField";

const initialState: AuthFormState = { status: "idle" };

export default function SignUpForm() {
  const [state, formAction, pending] = useActionState(signUpAction, initialState);

  if (state.status === "check-email") {
    return (
      <StateMessage kind="empty" title="Check your email">
        If {state.email} can be registered, we have sent a confirmation link to it. Open the link to activate your
        account, then log in. The link may take a minute to arrive; check your spam folder too.
      </StateMessage>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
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
        autoComplete="new-password"
        required
        minLength={8}
        maxLength={72}
        hint="At least 8 characters."
        error={state.fieldErrors?.password}
      />
      <FormField
        id="displayName"
        name="displayName"
        type="text"
        label="Display name (optional)"
        autoComplete="nickname"
        maxLength={50}
        error={state.fieldErrors?.displayName}
      />
      <button
        type="submit"
        disabled={pending}
        className="btn-primary"
      >
        {pending ? "Creating account…" : "Create account"}
      </button>
    </form>
  );
}
