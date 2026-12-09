import type { Metadata } from "next";
import { pageMetadata } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Liquidity pool: earn from flight delay premiums",
  description:
    "Fund the shared USDC pool that pays mora.fly travelers when flights run 60+ minutes late, and earn the premiums that are not paid out.",
  path: "/pool",
});

export default function PoolLayout({ children }: LayoutProps<"/pool">) {
  return children;
}
