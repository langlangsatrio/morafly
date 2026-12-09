"use client";

import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { api } from "@/lib/client";
import { useAppConfig } from "./Providers";
import { Button } from "./ui";

// Mode chain + demo: ambil USDC uji, token tiruan (meja tukar), dan sedikit SOL supaya juri bisa langsung mencoba.
export function FaucetButton({ onDone }: { onDone?: () => void }) {
  const cfg = useAppConfig();
  const { publicKey } = useWallet();
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [msg, setMsg] = useState("");
  if (!cfg || cfg.ledgerMode !== "chain" || !cfg.demoMode || !publicKey) return null;

  async function claim() {
    setState("busy");
    try {
      const r = await api<{ usdc: number; sol: number; tokens?: { symbol: string; amount: number }[] }>("/api/demo/faucet", {
        method: "POST",
        json: { wallet: publicKey!.toBase58() },
      });
      const parts = [`${r.usdc} test USDC`, ...(r.tokens ?? []).map((t) => `${t.amount.toLocaleString("en-US")} ${t.symbol}`)];
      setMsg(`+${parts.join(", ")}${r.sol ? ` and ${r.sol} SOL` : ""} sent`);
      setState("done");
      onDone?.();
    } catch (e) {
      setMsg((e as Error).message);
      setState("error");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button size="sm" variant="secondary" onClick={claim} disabled={state === "busy"}>
        {state === "busy" ? "Minting…" : cfg.swapMode === "desk" ? "Get test tokens" : "Get test USDC"}
      </Button>
      {msg && <span className={`animate-rise text-xs ${state === "error" ? "text-alert" : "text-cash"}`}>{msg}</span>}
    </div>
  );
}
