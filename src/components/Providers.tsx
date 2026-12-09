"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { clusterApiUrl } from "@solana/web3.js";
import "@solana/wallet-adapter-react-ui/styles.css";
import { api, type PublicConfig } from "@/lib/client";

const ConfigContext = createContext<PublicConfig | null>(null);
export const useAppConfig = () => useContext(ConfigContext);

export function Providers({ children }: { children: ReactNode }) {
  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  useEffect(() => {
    api<PublicConfig>("/api/config").then(setCfg).catch(() => setCfg(null));
  }, []);
  // Endpoint publik hanya untuk adapter wallet. Transaksi dikirim lewat /api/tx/send (RPC server).
  const endpoint = useMemo(() => clusterApiUrl("devnet"), []);
  return (
    <ConnectionProvider endpoint={endpoint}>
      {/* Daftar kosong: wallet yang mendukung Wallet Standard (Phantom, Solflare, Backpack) terdeteksi otomatis. */}
      <WalletProvider wallets={[]} autoConnect>
        <WalletModalProvider>
          <ConfigContext.Provider value={cfg}>{children}</ConfigContext.Provider>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
