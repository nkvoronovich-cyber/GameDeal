/**
 * Root layout: the HTML shell shared by every page (header, main, footer).
 * Fonts: IBM Plex Sans for text and IBM Plex Mono for prices, labels and
 * statuses (the "departure board" look). next/font downloads them at build
 * time and serves them from our own domain, so visitors make no request to
 * Google and the text does not jump when the font loads.
 * Default metadata lives here; each page adds its own via generateMetadata,
 * and `title.template` turns a page title "Search" into "Search | GameDeal".
 */
import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";
import UserMenu from "@/components/UserMenu";
import "./globals.css";

const plexSans = IBM_Plex_Sans({
  variable: "--font-plex-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

export const metadata: Metadata = {
  // Base for relative URLs in metadata (canonical links, Open Graph).
  metadataBase: new URL(process.env.SITE_URL ?? "http://localhost:3000"),
  title: { default: "GameDeal: PC game price tracker", template: "%s | GameDeal" },
  description:
    "Compare PC game prices across stores, see the lowest price ever and get a simple Buy or Wait hint.",
  openGraph: { siteName: "GameDeal", type: "website" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${plexSans.variable} ${plexMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        {/* Lets keyboard users jump past the header. */}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-10 focus:bg-signal focus:px-4 focus:py-2 focus:text-board"
        >
          Skip to content
        </a>

        <header className="border-b border-line">
          <nav aria-label="Main" className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-4 py-2 sm:px-6">
            <Link href="/" className="flex min-h-12 items-center gap-2 font-mono text-body font-medium tracking-[0.12em]">
              <span aria-hidden="true" className="size-3 bg-signal" />
              GAMEDEAL
            </Link>
            {/* Reads the session cookie, so it streams in at request time
                while the rest of the page can be prerendered. */}
            <Suspense fallback={<span className="h-12 w-32" aria-hidden="true" />}>
              <UserMenu />
            </Suspense>
          </nav>
        </header>

        <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">
          {children}
        </main>

        <footer className="border-t border-line">
          <div className="mx-auto flex w-full max-w-5xl flex-col gap-2 px-4 py-6 text-caption text-muted sm:px-6">
            <p>
              Price data from{" "}
              <a href="https://www.cheapshark.com" className="link">
                CheapShark
              </a>
              . Prices in USD.
            </p>
            <p>Game artwork belongs to its publishers and is shown to identify each game.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
