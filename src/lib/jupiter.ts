import { PublicKey, TransactionInstruction, AddressLookupTableAccount, Connection } from "@solana/web3.js";
import { config, rules } from "./config";
import { LedgerError } from "./ledger/types";

// Tukar token ke USDC lewat Jupiter (mode ExactOut: keluaran USDC pas sebesar premi).
// Jupiter hanya ada di mainnet; di devnet SWAP_MODE=none dan pembayaran token lain disimulasikan.

type JupIx = { programId: string; accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[]; data: string };

const toIx = (i: JupIx) =>
  new TransactionInstruction({
    programId: new PublicKey(i.programId),
    keys: i.accounts.map((a) => ({ pubkey: new PublicKey(a.pubkey), isSigner: a.isSigner, isWritable: a.isWritable })),
    data: Buffer.from(i.data, "base64"),
  });

export type SwapPlan = {
  instructions: TransactionInstruction[];
  lookupTables: AddressLookupTableAccount[];
  inAmount: string; // jumlah token masuk (satuan terkecil)
};

// Cek silang: harga implisit Jupiter vs harga CoinGecko, tolak kalau beda > 3%.
export function checkPriceDeviation(opts: { inAmount: number; inDecimals: number; outUsdc: number; cgPriceUsd: number }) {
  const jupPrice = opts.outUsdc / 1e6 / (opts.inAmount / 10 ** opts.inDecimals);
  const dev = Math.abs(jupPrice - opts.cgPriceUsd) / opts.cgPriceUsd;
  if (dev * 10_000 > rules.maxPriceDeviationBps) {
    throw new LedgerError(`Jupiter price differs ${(dev * 100).toFixed(1)}% from CoinGecko, transaction rejected.`);
  }
}

export async function planSwapToUsdc(opts: {
  conn: Connection;
  user: PublicKey;
  inputMint: string;
  inputDecimals: number;
  usdcOut: number;
  cgPriceUsd: number;
}): Promise<SwapPlan> {
  const q = new URL(`${config.jupiterUrl}/quote`);
  q.searchParams.set("inputMint", opts.inputMint);
  q.searchParams.set("outputMint", config.usdcMint);
  q.searchParams.set("amount", String(opts.usdcOut));
  q.searchParams.set("swapMode", "ExactOut");
  q.searchParams.set("slippageBps", String(rules.maxSlippageBps));
  const quoteRes = await fetch(q, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!quoteRes.ok) throw new LedgerError("Jupiter found no route for this token.");
  const quote = (await quoteRes.json()) as { inAmount: string; outAmount: string };
  checkPriceDeviation({ inAmount: Number(quote.inAmount), inDecimals: opts.inputDecimals, outUsdc: opts.usdcOut, cgPriceUsd: opts.cgPriceUsd });

  const res = await fetch(`${config.jupiterUrl}/swap-instructions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ quoteResponse: quote, userPublicKey: opts.user.toBase58(), wrapAndUnwrapSol: true }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new LedgerError("Could not prepare the Jupiter swap.");
  const j = (await res.json()) as {
    setupInstructions: JupIx[];
    swapInstruction: JupIx;
    cleanupInstruction?: JupIx;
    addressLookupTableAddresses: string[];
  };
  const lookupTables = (
    await Promise.all(j.addressLookupTableAddresses.map((a) => opts.conn.getAddressLookupTable(new PublicKey(a))))
  )
    .map((r) => r.value)
    .filter((v): v is AddressLookupTableAccount => !!v);

  return {
    instructions: [...j.setupInstructions.map(toIx), toIx(j.swapInstruction), ...(j.cleanupInstruction ? [toIx(j.cleanupInstruction)] : [])],
    lookupTables,
    inAmount: quote.inAmount,
  };
}
