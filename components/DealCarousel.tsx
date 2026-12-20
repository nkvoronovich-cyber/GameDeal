"use client";

/**
 * Carousel of the top 3 deals on the home page.
 *
 * How it works:
 * - The sliding itself is plain CSS (`overflow-x: auto` + scroll-snap), so
 *   swiping on phones works with no JavaScript and no carousel library.
 * - This Client Component only adds the arrow buttons, the dots, arrow-key
 *   support and the "1 / 3" counter.
 *
 * Accessibility (W3C ARIA Authoring Practices, Carousel pattern):
 * - No automatic rotation (WCAG 2.2.2 Pause, Stop, Hide): the user decides.
 * - Each slide is a group labelled "1 of 3"; the counter is announced.
 * - Buttons are 48px and dots have a 44px click area.
 * - All three games also appear in the deals board below, so nothing is
 *   only reachable through the carousel.
 */
import Image from "next/image";
import Link from "next/link";
import { useRef, useState } from "react";
import { verdictText } from "@/components/BuyOrWaitBadge";
import RarityLabel from "@/components/RarityLabel";
import type { Verdict } from "@/lib/dealLogic";
import { formatPrice } from "@/lib/format";

export type CarouselSlide = {
  gameId: string;
  title: string;
  imageUrl: string;
  price: number;
  /** null = unknown (never shown as $0). */
  normalPrice: number | null;
  savingsPercent: number | null;
  dealRating: number | null;
  /** null when the game details could not be loaded. */
  verdict: Verdict | null;
};

export default function DealCarousel({ slides }: { slides: CarouselSlide[] }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const count = slides.length;

  function goTo(index: number) {
    const track = trackRef.current;
    if (!track) return;
    const next = (index + count) % count; // wrap around at both ends
    track.scrollTo({ left: next * track.clientWidth });
    setCurrent(next);
  }

  // Keep the dots and counter right when the user swipes instead of clicking.
  function handleScroll() {
    const track = trackRef.current;
    if (!track) return;
    setCurrent(Math.round(track.scrollLeft / track.clientWidth));
  }

  function handleKeyDown(event: React.KeyboardEvent) {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      goTo(current + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      goTo(current - 1);
    }
  }

  return (
    <section aria-roledescription="carousel" aria-labelledby="carousel-heading" className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="carousel-heading" className="label-caps text-signal">
          Top 3 departures today
        </h2>
        <p className="font-mono text-caption text-muted tabular-nums" aria-live="polite">
          {current + 1} / {count}
        </p>
      </div>

      <div
        ref={trackRef}
        onScroll={handleScroll}
        onKeyDown={handleKeyDown}
        tabIndex={0}
        aria-label="Deals, use the left and right arrow keys"
        className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] motion-safe:scroll-smooth"
      >
        {slides.map((slide, index) => (
          <div
            key={slide.gameId}
            role="group"
            aria-roledescription="slide"
            aria-label={`${index + 1} of ${count}`}
            className="relative h-64 w-full shrink-0 snap-start sm:h-80"
          >
            <Image
              src={slide.imageUrl}
              alt=""
              fill
              sizes="(min-width: 1024px) 976px, 100vw"
              // Only the first slide is visible on load; the others load later.
              loading={index === 0 ? "eager" : "lazy"}
              fetchPriority={index === 0 ? "high" : "auto"}
              className="object-cover"
            />
            {/* Dark fade so the text keeps its contrast on any artwork. */}
            <div className="absolute inset-0 bg-linear-to-t from-board via-board/85 to-board/0" aria-hidden="true" />
            <Link
              href={`/game/${slide.gameId}`}
              className="absolute inset-x-0 bottom-0 flex flex-col gap-2 p-4 sm:p-6"
            >
              <p className="flex flex-wrap gap-x-4 font-mono text-caption">
                <span className="text-signal">GATE {String(index + 1).padStart(2, "0")}</span>
                {slide.dealRating !== null && <RarityLabel dealRating={slide.dealRating} />}
              </p>
              <h3 className="text-title font-semibold text-ink sm:text-display">{slide.title}</h3>
              <p className="flex flex-wrap items-baseline gap-x-4 gap-y-2 font-mono tabular-nums">
                <span className="text-title text-ink">{formatPrice(slide.price)}</span>
                {slide.normalPrice !== null && slide.normalPrice > slide.price && (
                  <s className="text-caption text-muted">
                    <span className="sr-only">was </span>
                    {formatPrice(slide.normalPrice)}
                  </s>
                )}
                {slide.savingsPercent !== null && slide.savingsPercent >= 1 && (
                  <span className="bg-signal px-2 py-1 text-caption text-board">−{Math.round(slide.savingsPercent)}%</span>
                )}
                {slide.verdict && (
                  <span className={`text-caption ${verdictText[slide.verdict]}`}>STATUS: {slide.verdict}</span>
                )}
              </p>
            </Link>
          </div>
        ))}
      </div>

      {count > 1 && (
        <div className="flex items-center justify-between">
          <button type="button" onClick={() => goTo(current - 1)} className="btn-secondary w-12 px-0" aria-label="Previous deal">
            ‹
          </button>
          <div className="flex">
            {slides.map((slide, index) => (
              <button
                key={slide.gameId}
                type="button"
                onClick={() => goTo(index)}
                aria-label={`Show deal ${index + 1}: ${slide.title}`}
                aria-current={index === current ? "true" : undefined}
                className="group flex size-11 items-center justify-center"
              >
                <span className="h-1 w-6 bg-line group-aria-[current=true]:bg-signal" />
              </button>
            ))}
          </div>
          <button type="button" onClick={() => goTo(current + 1)} className="btn-secondary w-12 px-0" aria-label="Next deal">
            ›
          </button>
        </div>
      )}
    </section>
  );
}
