"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { api, ApiError } from "@/lib/client";
import { relayablePrograms } from "@/lib/txPrograms";
import { useAppConfig } from "./Providers";

export type ActionPayload = { mode: "sim"; message: string; nonce?: string; issuedAt?: number } | { mode: "chain"; tx: string };

const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));

// Mode simulasi: wallet menandatangani pesan. Mode on-chain: wallet menandatangani transaksi,
// lalu server mengirimnya. Mengembalikan tanda tangan (base58).
// onSigned dipanggil setelah wallet menyetujui, saat transaksi menunggu konfirmasi jaringan.
export function useWalletAction() {
  const wallet = useWallet();
  const cfg = useAppConfig();
  return async (payload: ActionPayload, opts?: { onSigned?: () => void }): Promise<string> => {
    if (!wallet.publicKey) throw new ApiError("Connect your wallet first.");
    if (payload.mode === "sim") {
      if (!wallet.signMessage) throw new ApiError("This wallet does not support message signing.");
      const sig = await wallet.signMessage(new TextEncoder().encode(payload.message));
      opts?.onSigned?.();
      return bs58.encode(sig);
    }
    if (!wallet.signTransaction) throw new ApiError("This wallet does not support transaction signing.");
    const tx = VersionedTransaction.deserialize(fromB64(payload.tx));
    // Transaksi dirakit server: pastikan pembayar biayanya wallet ini dan hanya program yang dikenal dipanggil.
    const keys = tx.message.staticAccountKeys;
    if (!keys[0]?.equals(wallet.publicKey)) throw new ApiError("The transaction is not for this wallet. Reload and try again.");
    if (cfg?.programId) {
      const allowed = relayablePrograms(cfg.programId, cfg.swapMode === "jupiter");
      const invoked = tx.message.compiledInstructions.map((ix) => keys[ix.programIdIndex]?.toBase58());
      if (invoked.some((p) => !p || !allowed.has(p))) throw new ApiError("Unexpected program in the transaction. Not signing it.");
    }
    const signed = await wallet.signTransaction(tx);
    opts?.onSigned?.();
    const r = await api<{ signature: string }>("/api/tx/send", { method: "POST", json: { tx: toB64(signed.serialize()) } });
    return r.signature;
  };
}
