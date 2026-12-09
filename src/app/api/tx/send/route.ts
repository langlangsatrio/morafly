import { NextRequest } from "next/server";
import { SendTransactionError, VersionedTransaction } from "@solana/web3.js";
import { z } from "zod";
import { HttpError, handle, json, rateLimit } from "@/lib/api";
import { allowedProgramIds, explainTxError } from "@/lib/txErrors";
import { connection, programId } from "@/lib/solana";
import { invalidatePoolCache } from "@/lib/ledger/chain";
import { invalidateMarketFeed } from "@/lib/marketFeed";
import { recordMarketTx, touchesMarket } from "@/lib/marketHistory";
import { consumeDeskApprovals, cosignWithDesk } from "@/lib/desk";
import { fetchConfirmedTx, recordActivitySafe } from "@/lib/activity";

const Body = z.object({ tx: z.string().max(4000) });
const CONFIRM_TIMEOUT_MS = 60_000;

// POST /api/tx/send: kirim transaksi yang sudah ditandatangani wallet lewat RPC server,
// supaya URL RPC (yang bisa berisi API key) tidak pernah sampai ke browser.
// Hanya transaksi untuk program ini yang di-relay, dan dibatasi per IP, supaya kredit RPC tidak dipakai orang lain.
export const POST = handle(async (req: NextRequest) => {
  rateLimit(req, "tx-send", 20, 60_000);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) throw new HttpError(400, "Missing transaction.");
  let tx: VersionedTransaction;
  try {
    tx = VersionedTransaction.deserialize(Buffer.from(body.data.tx, "base64"));
  } catch {
    throw new HttpError(400, "Invalid transaction.");
  }

  // Program yang dipanggil harus berasal dari kunci statis (v0 tidak boleh memuat program dari lookup table).
  const keys = tx.message.staticAccountKeys;
  const invoked = tx.message.compiledInstructions.map((ix) => keys[ix.programIdIndex]?.toBase58());
  const allowed = allowedProgramIds();
  if (!invoked.includes(programId().toBase58()) || invoked.some((p) => !p || !allowed.has(p))) {
    throw new HttpError(400, "This endpoint only relays mora.fly transactions.");
  }

  // Bayar dengan token tiruan (devnet): meja tukar menandatangani setelah wallet, hanya untuk isi yang dirakit server.
  const deskApprovals = await cosignWithDesk(tx);

  const conn = connection();
  let sig: string;
  try {
    sig = await conn.sendTransaction(tx, { maxRetries: 3 });
  } catch (e) {
    // Simulasi sebelum kirim gagal: terjemahkan log program jadi pesan yang bisa dipahami.
    const logs = e instanceof SendTransactionError ? ((await e.getLogs(conn).catch(() => null)) ?? e.logs ?? []) : [];
    throw new HttpError(400, explainTxError(logs, (e as Error).message));
  }

  // Tunggu konfirmasi sampai blockhash transaksi ini kedaluwarsa (bukan blockhash baru, yang bisa
  // membuat tombol menggantung lama untuk transaksi yang sudah pasti gagal).
  const started = Date.now();
  const blockhash = tx.message.recentBlockhash;
  for (;;) {
    const st = (await conn.getSignatureStatuses([sig])).value[0];
    if (st?.err) {
      const detail = await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }).catch(() => null);
      throw new HttpError(400, explainTxError(detail?.meta?.logMessages ?? [], JSON.stringify(st.err)));
    }
    if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") {
      await consumeDeskApprovals(deskApprovals).catch(() => {});
      invalidatePoolCache(); // isi kolam berubah: jangan tampilkan angka lama
      // Catat riwayat uang wallet (halaman Activity) dan, untuk listing / pembelian di pasar sekunder, grafik harga.
      // Transaksinya dibaca sekali untuk keduanya. Gagal mencatat tidak menggagalkan transaksi.
      const confirmed = await fetchConfirmedTx(sig).catch(() => null);
      await recordActivitySafe(sig, { tx: confirmed });
      if (touchesMarket(tx)) await recordMarketTx(sig, confirmed).catch((e) => console.warn("market history:", (e as Error).message));
      await invalidateMarketFeed(); // pasang, batal, atau beli mengubah isi pasar
      return json({ signature: sig });
    }
    if (Date.now() - started > CONFIRM_TIMEOUT_MS || !(await conn.isBlockhashValid(blockhash)).value) {
      throw new HttpError(504, "The transaction was not confirmed in time. Check your wallet before trying again.");
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
});
