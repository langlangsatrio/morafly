"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { api, ApiError } from "@/lib/client";
import { relayablePrograms } from "@/lib/txPrograms";
import { useAppConfig } from "./Providers";

export type ActionPayload = { mode: "sim"; message: string; nonce?: string; issuedAt?: number } | { mode: "chain"; tx: string };

const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));

// Kode 4100 (EIP-1193, dipakai Phantom): akun yang aktif di wallet belum mengizinkan situs ini,
// biasanya karena pengguna ganti akun di wallet sementara situs masih memegang akun lama.
function isUnauthorized(e: unknown): boolean {
  const err = e as { code?: number; message?: string; error?: { code?: number; message?: string } } | null;
  if (err?.code === 4100 || err?.error?.code === 4100) return true;
  return /not been authorized/i.test(`${err?.message ?? ""} ${err?.error?.message ?? ""}`);
}

// Mode simulasi: wallet menandatangani pesan. Mode on-chain: wallet menandatangani transaksi,
// lalu server mengirimnya. Mengembalikan tanda tangan (base58).
// onSigned dipanggil setelah wallet menyetujui, saat transaksi menunggu konfirmasi jaringan.
export function useWalletAction() {
  const wallet = useWallet();
  const modal = useWalletModal();
  const cfg = useAppConfig();
  // Sambungan lama tidak berlaku lagi: putuskan, buka pilihan wallet, minta pengguna menyambung ulang.
  const signing = async <T,>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      if (!isUnauthorized(e)) throw e;
      await wallet.disconnect().catch(() => {});
      modal.setVisible(true);
      throw new ApiError("Your wallet hasn't approved this site for the account that is active in it (did you switch accounts?). Connect again, then retry.");
    }
  };
  return async (payload: ActionPayload, opts?: { onSigned?: () => void }): Promise<string> => {
    if (!wallet.publicKey) throw new ApiError("Connect your wallet first.");
    if (payload.mode === "sim") {
      const signMessage = wallet.signMessage;
      if (!signMessage) throw new ApiError("This wallet does not support message signing.");
      const sig = await signing(() => signMessage(new TextEncoder().encode(payload.message)));
      opts?.onSigned?.();
      return bs58.encode(sig);
    }
    const signTransaction = wallet.signTransaction;
    if (!signTransaction) throw new ApiError("This wallet does not support transaction signing.");
    const tx = VersionedTransaction.deserialize(fromB64(payload.tx));
    // Transaksi dirakit server: pastikan pembayar biayanya wallet ini dan hanya program yang dikenal dipanggil.
    const keys = tx.message.staticAccountKeys;
    if (!keys[0]?.equals(wallet.publicKey)) throw new ApiError("The transaction is not for this wallet. Reload and try again.");
    if (cfg?.programId) {
      const allowed = relayablePrograms(cfg.programId, cfg.swapMode === "jupiter");
      const invoked = tx.message.compiledInstructions.map((ix) => keys[ix.programIdIndex]?.toBase58());
      if (invoked.some((p) => !p || !allowed.has(p))) throw new ApiError("Unexpected program in the transaction. Not signing it.");
    }
    const signed = await signing(() => signTransaction(tx));
    opts?.onSigned?.();
    const r = await api<{ signature: string }>("/api/tx/send", { method: "POST", json: { tx: toB64(signed.serialize()) } });
    return r.signature;
  };
}
