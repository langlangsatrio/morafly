import type { Metadata } from "next";
import { Suspense } from "react";
import { CoverWidget } from "@/components/CoverWidget";
import { pageMetadata } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Get covered: flight delay protection in a minute",
  description:
    "Enter your flight, verify your e-ticket, and pay with any Solana token. 60+ minutes late or cancelled: the full payout lands in your wallet automatically.",
  path: "/buy",
});

export default function BuyPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-10 pt-6 sm:pt-12">
      <div className="animate-rise text-center">
        <p className="text-[13px] text-fog">Get covered</p>
        <h1 className="display mt-3 text-5xl leading-[1.02] sm:text-6xl">Cover your flight in a minute.</h1>
        <p className="mx-auto mt-4 max-w-md text-fog">60+ minutes late or cancelled: the full payout lands in your wallet automatically.</p>
      </div>
      <div className="animate-rise [animation-delay:120ms]">
        <Suspense fallback={<div className="card h-80 animate-pulse rounded-[32px]" />}>
          <CoverWidget />
        </Suspense>
      </div>
    </div>
  );
}
