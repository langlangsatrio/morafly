import type { Metadata } from "next";
import { pageMetadata } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Cover market: buy flight delay cover from other travelers",
  description:
    "Travelers who changed plans resell their flight delay cover. Buy one and the payout is yours if that flight runs 60+ minutes late or is cancelled.",
  path: "/market",
});

export default function MarketLayout({ children }: LayoutProps<"/market">) {
  return children;
}
