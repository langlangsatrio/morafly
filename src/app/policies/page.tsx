"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { PolicyCard } from "@/components/PolicyCard";
import { ErrorText, WalletButton } from "@/components/ui";
import { api, usdc, type PolicyDetail } from "@/lib/client";

export default function PoliciesPage() {
  const { publicKey } = useWallet();
  const [list, setList] = useState<PolicyDetail[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!publicKey) return;
    api<{ policies: PolicyDetail[] }>(`/api/policies?wallet=${publicKey.toBase58()}`)
      .then((r) => setList(r.policies))
      .catch((e) => setError(e.message));
  }, [publicKey]);

  const received = list?.filter((d) => d.policy.status === "paid").reduce((a, d) => a + d.policy.payout, 0) ?? 0;
  const active = list?.filter((d) => d.policy.status === "active").length ?? 0;

  return (
    <div className="mx-auto max-w-4xl space-y-8 pt-4 sm:pt-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[13px] text-fog">Wallet</p>
          <h1 className="display mt-3 text-5xl">My policies</h1>
        </div>
        {list && list.length > 0 && (
          <div className="flex gap-8 text-right">
            <div>
              <p className="text-[11px] uppercase tracking-[0.14em] text-fog">Active</p>
              <p className="text-2xl font-semibold text-ink">{active}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-[0.14em] text-fog">Received</p>
              <p className="text-2xl font-semibold text-cash">{usdc(received)} USDC</p>
            </div>
          </div>
        )}
      </div>

      {!publicKey ? (
        <div className="card flex flex-col items-center gap-4 rounded-3xl p-12 text-center">
          <p className="display text-2xl">Connect your wallet to see your boarding passes.</p>
          <WalletButton />
        </div>
      ) : (
        <>
          <ErrorText error={error} />
          {list?.length === 0 && (
            <div className="card flex flex-col items-center gap-4 rounded-3xl p-12 text-center">
              <p className="display text-2xl">No policies yet.</p>
              <Link href="/buy" className="btn-ink rounded-full px-5 py-3 font-semibold">
                Cover a flight →
              </Link>
            </div>
          )}
          <div className="space-y-5">
            {list?.map((d) => (
              <PolicyCard key={d.policy.id} d={d} compact />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
