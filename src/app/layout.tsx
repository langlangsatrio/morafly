import type { Metadata, Viewport } from "next";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL } from "@/lib/site";
import Link from "next/link";
import { Suspense } from "react";
import { Funnel_Display, Geist, Geist_Mono } from "next/font/google";
import { Providers } from "@/components/Providers";
import { Header, Logo } from "@/components/ui";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const funnel = Funnel_Display({ variable: "--font-funnel", subsets: ["latin"], weight: ["400", "500", "600"] });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_TITLE, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: ["flight delay", "flight delay protection", "Solana", "onchain", "travel", "memecoin", "USDC", "CoinGecko"],
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: "/",
    locale: "en_US",
  },
  twitter: { card: "summary_large_image", title: SITE_TITLE, description: SITE_DESCRIPTION },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = { themeColor: "#f6f2ec" };

// Product mengisi dua kolom (3 baris, dibaca ke bawah dulu); Data satu kolom.
const FOOTER = [
  {
    title: "Product",
    wide: true,
    links: [
      ["Get covered", "/buy"],
      ["Market", "/market"],
      ["Liquidity pool", "/pool"],
      ["My covers", "/policies"],
      ["Activity", "/activity"],
    ],
  },
  {
    title: "Data",
    links: [
      ["CoinGecko API", "https://www.coingecko.com/en/api"],
      ["Solana Explorer", "https://explorer.solana.com/?cluster=devnet"],
    ],
  },
];

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // data-scroll-behavior="smooth": globals.css memakai scroll-behavior smooth. Tanpa atribut ini Next 16 tidak mematikannya
    // saat pindah halaman, sehingga reset scroll ke atas gagal (halaman baru mulai di ±110px, judulnya tertutup navbar).
    <html lang="en" data-scroll-behavior="smooth" className={`${geistSans.variable} ${geistMono.variable} ${funnel.variable} h-full`}>
      <body className="relative flex min-h-full flex-col">
        <div className="column-guides" aria-hidden>
          <div>
            <span />
            <span />
            <span />
            <span />
          </div>
        </div>
        <Providers>
          <Suspense fallback={<div className="h-[64px]" />}>
            <Header />
          </Suspense>
          <main className="relative z-10 mx-auto w-full max-w-6xl flex-1 px-4 pb-16 pt-8 sm:px-6">{children}</main>
          <footer className="relative z-10 border-t border-ink/[0.06] bg-canvas">
            <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-4">
              <div className="space-y-3">
                <Logo />
                <p className="max-w-xs text-sm text-fog">Flight delay protection on Solana.</p>
              </div>
              {FOOTER.map((col) => (
                <div key={col.title} className={`space-y-3 ${"wide" in col ? "md:col-span-2" : ""}`}>
                  <p className="micro">{col.title}</p>
                  <ul className={`text-sm ${"wide" in col ? "grid grid-flow-col grid-rows-3 gap-x-8 gap-y-2" : "space-y-2"}`}>
                    {col.links.map(([label, href]) => (
                      <li key={label}>
                        {href.startsWith("http") ? (
                          <a href={href} target="_blank" rel="noreferrer" className="text-mist transition-colors hover:text-ink">
                            {label}
                          </a>
                        ) : (
                          <Link href={href} className="text-mist transition-colors hover:text-ink">
                            {label}
                          </Link>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 border-t border-ink/[0.06] px-4 py-5 text-xs text-fog sm:px-6">
              <span>
                Made with ❤️ by{" "}
                <a href="https://x.com/langlangsatrio" target="_blank" rel="noreferrer" className="text-mist underline-offset-2 transition-colors hover:text-ink hover:underline">
                  langlangsatrio
                </a>
              </span>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
