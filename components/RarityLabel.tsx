/**
 * Deal Rating shown as an RPG-style rarity ("Legendary · 9.3").
 * The band comes from getRarity() in lib/dealLogic.ts. The word and the
 * number are always written out, so the colour is a bonus, not the only
 * signal (WCAG 1.4.1 Use of Color).
 */
import { getRarity, type Rarity } from "@/lib/dealLogic";

/** Text colour per band (all at least 7:1 on the page background). */
export const rarityText: Record<Rarity, string> = {
  legendary: "text-legendary",
  epic: "text-epic",
  rare: "text-rare",
  common: "text-common",
};

/** Frame colour per band, used around game covers. */
export const rarityFrame: Record<Rarity, string> = {
  legendary: "border-legendary-frame",
  epic: "border-epic-frame",
  rare: "border-rare-frame",
  common: "border-common-frame",
};

const names: Record<Rarity, string> = {
  legendary: "Legendary",
  epic: "Epic",
  rare: "Rare",
  common: "Common",
};

export default function RarityLabel({ dealRating }: { dealRating: number }) {
  const rarity = getRarity(dealRating);
  return (
    <span className={`font-mono text-caption ${rarityText[rarity]}`}>
      {names[rarity]} · {dealRating.toFixed(1)}
      <span className="sr-only"> out of 10 deal rating</span>
    </span>
  );
}
