/**
 * "Receipt" for the best offer on the game page: normal price, discount,
 * what you pay and what you save, plus how far the price is from the
 * all-time low. Styled like a till receipt (monospace, dashed lines).
 * All maths is in whole cents (getSavings in lib/dealLogic.ts).
 * Only shown when both prices are known. If the all-time low is unknown,
 * that line is left out instead of comparing with $0 (audit task H1).
 */
import { getSavings } from "@/lib/dealLogic";
import { formatPrice } from "@/lib/format";

type SavingsReceiptProps = {
  title: string;
  storeName: string;
  price: number;
  normalPrice: number;
  /** null when CheapShark has no all-time low for the game. */
  lowestEver: number | null;
};

export default function SavingsReceipt({ title, storeName, price, normalPrice, lowestEver }: SavingsReceiptProps) {
  const saved = getSavings(price, normalPrice);
  // How much more than the all-time low (null: unknown, line hidden).
  const aboveLowest = lowestEver === null ? null : getSavings(lowestEver, price);
  // formatPrice(0) says "Free", which reads wrong for an amount saved.
  const money = (amount: number) => (amount > 0 ? formatPrice(amount) : "$0.00");

  return (
    <section aria-label="Savings on the best offer" className="flex flex-col gap-2 bg-panel p-4 font-mono text-caption tabular-nums">
      <p className="text-center tracking-wider text-muted">RECEIPT · {storeName.toUpperCase()}</p>
      <hr className="border-dashed border-edge" />
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2">
        <dt className="truncate">{title}</dt>
        <dd className="text-right">{formatPrice(normalPrice)}</dd>
        <dt>Discount</dt>
        <dd className="text-right">−{money(saved)}</dd>
      </dl>
      <hr className="border-dashed border-edge" />
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2">
        <dt className="text-body font-medium">You pay</dt>
        <dd className="text-right text-body font-medium">{formatPrice(price)}</dd>
        <dt className="text-buy">You save</dt>
        <dd className="text-right text-buy">{money(saved)}</dd>
        {aboveLowest !== null && (
          <>
            <dt className="text-muted">Above all-time low</dt>
            <dd className="text-right text-muted">{aboveLowest > 0 ? `+${money(aboveLowest)}` : "At the low"}</dd>
          </>
        )}
      </dl>
    </section>
  );
}
