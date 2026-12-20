/**
 * Shared box for empty and error states, so every data view tells the user
 * what happened and what to do next (AGENTS.md rule 8).
 * `role="alert"` makes screen readers announce errors immediately.
 */
import type { ReactNode } from "react";

type StateMessageProps = {
  kind: "empty" | "error";
  title: string;
  children?: ReactNode;
};

export default function StateMessage({ kind, title, children }: StateMessageProps) {
  const isError = kind === "error";
  return (
    <div
      role={isError ? "alert" : "status"}
      className={`border-l-4 bg-panel px-4 py-4 ${isError ? "border-danger" : "border-signal"}`}
    >
      <p className={`font-medium ${isError ? "text-danger" : "text-ink"}`}>{title}</p>
      {children && <div className="mt-2 max-w-prose text-muted">{children}</div>}
    </div>
  );
}
