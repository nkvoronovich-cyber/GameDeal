/**
 * One row of the "departure board" (home page top deals, search results).
 * Columns: cover | title + detail | price | status. The whole row is one
 * link and at least 48px tall, so it is one big tap target on mobile.
 * When a Deal Rating is given, the cover gets a rarity-coloured frame and
 * the rarity is written under the title.
 */
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import RarityLabel, { rarityFrame } from "@/components/RarityLabel";
import { getRarity } from "@/lib/dealLogic";
import { formatPrice } from "@/lib/format";

type GameRowProps = {
  gameId: string;
  title: string;
  /** Cover URL; a plain placeholder is shown when missing. */
  thumb?: string | null;
  /** Current price. undefined: no price column. null: price unknown (never "Free"). */
  price?: number | null;
  /** Price before discount; shown struck through when higher than `price`. */
  normalPrice?: number | null;
  /** CheapShark Deal Rating (0–10); shown as rarity when known. */
  dealRating?: number | null;
  /** Small line under the title, e.g. the store name. */
  detail?: string;
  /** Right-hand status column, e.g. "−87%". */
  status?: ReactNode;
};

export default function GameRow(props: GameRowProps) {
  const { gameId, title, thumb, price, normalPrice, dealRating, detail, status } = props;
  const showNormal = price != null && normalPrice != null && normalPrice > price;
  const frame = dealRating != null ? rarityFrame[getRarity(dealRating)] : "border-line";
  const coverClass = `h-8 w-16 shrink-0 border-2 bg-raised object-cover sm:h-11 sm:w-28 ${frame}`;

  return (
    <li className="border-b border-line">
      <Link
        href={`/game/${gameId}`}
        className="grid min-h-12 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 py-2 hover:bg-panel sm:grid-cols-[auto_minmax(0,1fr)_auto_5rem]"
      >
        {/* Covers come from many store CDNs, so we skip the image optimizer
            (it would need every host allow-listed). */}
        {thumb ? (
          <Image src={thumb} alt={`Cover of ${title}`} width={112} height={44} unoptimized className={coverClass} />
        ) : (
          <div className={coverClass} aria-hidden="true" />
        )}
        <div className="min-w-0">
          {/* Up to two lines on narrow phones instead of cutting the title. */}
          <p className="line-clamp-2 font-medium sm:truncate">{title}</p>
          <p className="flex flex-wrap gap-x-2 text-caption text-muted">
            {dealRating != null && <RarityLabel dealRating={dealRating} />}
            {detail && <span className="truncate">{detail}</span>}
          </p>
        </div>
        {price !== undefined && (
          <div className="text-right font-mono tabular-nums">
            {price === null ? (
              <p className="text-caption text-muted">Price unavailable</p>
            ) : (
              <p className="text-body">{formatPrice(price)}</p>
            )}
            {showNormal && (
              <s className="text-caption text-muted">
                <span className="sr-only">was </span>
                {formatPrice(normalPrice)}
              </s>
            )}
            {/* On phones the status sits under the price instead of in its own column. */}
            {status && <p className="text-caption sm:hidden">{status}</p>}
          </div>
        )}
        {status && <p className="hidden text-right font-mono text-caption sm:block">{status}</p>}
      </Link>
    </li>
  );
}
