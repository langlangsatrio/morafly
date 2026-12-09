"use client";

import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { api } from "@/lib/client";
import { useAppConfig } from "./Providers";
import { Button } from "./ui";

// Mode chain + demo: ambil USDC uji (dan sedikit SOL) supaya juri bisa langsung mencoba.
export function FaucetButton({ onDone }: { onDone?: () => void }) {
  const cfg = useAppConfig();
  const { publicKey } = useWallet();
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [msg, setMsg] = useState("");
  if (!cfg || cfg.ledgerMode !== "chain" || !cfg.demoMode || !publicKey) return null;

  async function claim() {
    setState("busy");
    try {
      const r = await api<{ usdc: number; sol: number }>("/api/demo/faucet", { method: "POST", json: { wallet: publicKey!.toBase58() } });
      setMsg(`+${r.usdc} test USDC${r.sol ? ` and ${r.sol} SOL` : ""} sent`);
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
        {state === "busy" ? "Minting…" : "Get test USDC"}
      </Button>
      {msg && <span className={`animate-rise text-xs ${state === "error" ? "text-alert" : "text-cash"}`}>{msg}</span>}
    </div>
  );
}
