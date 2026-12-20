/**
 * The Buy-or-Wait verdict (logic in lib/dealLogic.ts), styled like the
 * status column of a departure board. The verdict is written as a word,
 * not only shown by colour, so it also works for colour-blind users and
 * screen readers.
 */
import type { BuyOrWaitResult, Verdict } from "@/lib/dealLogic";

/** Status colours; each pair has at least 6.8:1 contrast. */
export const verdictStyles: Record<Verdict, string> = {
  BUY: "bg-buy text-board",
  "GOOD DEAL": "bg-good text-board",
  WAIT: "bg-wait text-board",
};

/** Same colours as plain text, for compact places like the board. */
export const verdictText: Record<Verdict, string> = {
  BUY: "text-buy",
  "GOOD DEAL": "text-good",
  WAIT: "text-wait",
};

export default function BuyOrWaitBadge({ result }: { result: BuyOrWaitResult }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-2">
        <span className="label-caps">Status</span>
        <span className="sr-only">: our advice is </span>
        <span className={`px-2 py-1 font-mono text-body font-medium tracking-wider ${verdictStyles[result.verdict]}`}>
          {result.verdict}
        </span>
      </p>
      <p className="max-w-prose text-muted">{result.reason}</p>
    </div>
  );
}
