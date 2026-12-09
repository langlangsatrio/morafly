import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl py-24 text-center">
      <p className="micro">404</p>
      <h1 className="display mt-3 text-5xl leading-[1.02]">This gate doesn&apos;t exist.</h1>
      <p className="mx-auto mt-4 max-w-md text-fog">The page you were looking for has moved or never existed.</p>
      <div className="mt-8 flex justify-center gap-3">
        <Link href="/" className="inline-flex h-11 items-center rounded-full bg-ink px-6 text-[15px] font-medium text-white transition-opacity duration-300 hover:opacity-90">
          Back to home
        </Link>
        <Link href="/buy" className="inline-flex h-11 items-center rounded-full border border-ink/80 px-6 text-[15px] font-medium text-ink transition-colors duration-300 hover:bg-ink/[0.04]">
          Cover my flight
        </Link>
      </div>
    </div>
  );
}
