// Token tiruan untuk devnet: satu mint SPL per token kandidat (kecuali USDC dan SOL), dengan desimal yang sama
// dengan token aslinya. Harganya mengikuti harga CoinGecko token asli (lihat src/lib/testTokens.ts).
//   - mint authority: meja tukar demo (DEMO_USDC_MINT_AUTHORITY, juga mint authority USDC uji)
//   - metadata Metaplex (nama "Test BONK · mora.fly", simbol "tBONK") supaya wallet menampilkannya; USDC uji juga
//     diberi metadata (nama "Test USDC · mora.fly", simbol "USDC")
//   - ATA meja tukar dan keeper untuk tiap token (keeper mengantar santunan dalam token pilihan)
// Hasilnya ditulis ke src/lib/testTokens.devnet.json (alamat publik, aman di-commit).
// Aman dijalankan ulang: token yang sudah ada di file itu tidak dibuat lagi.
//
//   npm run tokens:setup:devnet
//   DESK_SOL=4 npm run tokens:setup:devnet   # isi SOL meja tukar/faucet sampai 4 SOL dari authority
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { createMint, getOrCreateAssociatedTokenAccount } from "@solana/spl-token";
import bs58 from "bs58";
import { CANDIDATES } from "../src/lib/coingecko";

const RPC = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
if (!RPC.includes("devnet")) throw new Error(`Hanya untuk devnet (SOLANA_RPC_URL=${RPC}).`);
const OUT = "src/lib/testTokens.devnet.json";
const SITE = process.env.TEST_TOKEN_URI_BASE ?? "https://morafly.vercel.app/test-tokens";
const METADATA_PROGRAM = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const loadKp = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));
const fromB58 = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} belum diisi`);
  return Keypair.fromSecretKey(bs58.decode(v));
};

export type TestToken = { mint: string; symbol: string; decimals: number };

// Borsh: string = u32 LE panjang + byte UTF-8.
const str = (s: string) => {
  const b = Buffer.from(s, "utf8");
  const len = Buffer.alloc(4);
  len.writeUInt32LE(b.length);
  return Buffer.concat([len, b]);
};

// Token Metadata CreateMetadataAccountV3 (diskriminator 33), tanpa creators/collection/uses, bisa diubah.
function createMetadataIx(o: { mint: PublicKey; authority: PublicKey; payer: PublicKey; name: string; symbol: string; uri: string }) {
  const [metadata] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), METADATA_PROGRAM.toBuffer(), o.mint.toBuffer()],
    METADATA_PROGRAM,
  );
  const data = Buffer.concat([
    Buffer.from([33]),
    str(o.name),
    str(o.symbol),
    str(o.uri),
    Buffer.from([0, 0]), // seller_fee_basis_points
    Buffer.from([0, 0, 0]), // creators, collection, uses: None
    Buffer.from([1]), // is_mutable
    Buffer.from([0]), // collection_details: None
  ]);
  return new TransactionInstruction({
    programId: METADATA_PROGRAM,
    keys: [
      { pubkey: metadata, isSigner: false, isWritable: true },
      { pubkey: o.mint, isSigner: false, isWritable: false },
      { pubkey: o.authority, isSigner: true, isWritable: false },
      { pubkey: o.payer, isSigner: true, isWritable: true },
      { pubkey: o.authority, isSigner: true, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
}

async function main() {
  const conn = new Connection(RPC, "confirmed");
  const payer = loadKp("program/keys/devnet-authority.json");
  const desk = fromB58("DEMO_USDC_MINT_AUTHORITY");
  const keeper = fromB58("KEEPER_SECRET");
  console.log(`payer ${payer.publicKey.toBase58()}  desk ${desk.publicKey.toBase58()}  keeper ${keeper.publicKey.toBase58()}`);

  const out: Record<string, TestToken> = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : {};
  for (const c of CANDIDATES) {
    if (c.symbol === "USDC" || c.symbol === "SOL") continue;
    let t = out[c.mint];
    if (!t) {
      const mint = await createMint(conn, payer, desk.publicKey, null, c.decimals, Keypair.generate());
      const tx = new Transaction().add(
        createMetadataIx({
          mint,
          authority: desk.publicKey,
          payer: payer.publicKey,
          name: `Test ${c.symbol} · mora.fly`,
          symbol: `t${c.symbol}`.slice(0, 10),
          uri: `${SITE}/${c.symbol.toLowerCase()}.json`,
        }),
      );
      await sendAndConfirmTransaction(conn, tx, [payer, desk]);
      t = { mint: mint.toBase58(), symbol: c.symbol, decimals: c.decimals };
      out[c.mint] = t;
      writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n"); // simpan tiap token, supaya gagal di tengah tidak membuat mint ganda
      console.log(`+ t${c.symbol} ${t.mint}`);
    } else {
      console.log(`= t${c.symbol} ${t.mint}`);
    }
    // ATA meja tukar (menerima token saat pembeli membayar) dan keeper (sumber santunan dalam token).
    for (const owner of [desk.publicKey, keeper.publicKey]) {
      await getOrCreateAssociatedTokenAccount(conn, payer, new PublicKey(t.mint), owner);
      await sleep(1500); // RPC publik devnet membalas 429 kalau dipanggil beruntun
    }
  }
  // Keeper juga butuh ATA USDC uji: menerima santunan USDC dari vault saat mengantar token.
  await getOrCreateAssociatedTokenAccount(conn, payer, new PublicKey(process.env.USDC_MINT!), keeper.publicKey);

  // Metadata USDC uji, supaya wallet (Phantom) menampilkan "USDC" dan bukan "Unknown" saat menandatangani.
  // Mint authority-nya juga meja tukar. Simbolnya "USDC" karena aplikasi menyebutnya USDC; namanya menandai versi uji.
  const usdcMint = new PublicKey(process.env.USDC_MINT!);
  const [usdcMeta] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), METADATA_PROGRAM.toBuffer(), usdcMint.toBuffer()],
    METADATA_PROGRAM,
  );
  if (await conn.getAccountInfo(usdcMeta)) {
    console.log(`= metadata USDC uji ${usdcMint.toBase58()}`);
  } else {
    const tx = new Transaction().add(
      createMetadataIx({
        mint: usdcMint,
        authority: desk.publicKey,
        payer: payer.publicKey,
        name: "Test USDC · mora.fly",
        symbol: "USDC",
        uri: `${SITE}/usdc.json`,
      }),
    );
    await sendAndConfirmTransaction(conn, tx, [payer, desk]);
    console.log(`+ metadata USDC uji ${usdcMint.toBase58()}`);
  }

  const deskSol = Number(process.env.DESK_SOL ?? 0);
  if (deskSol > 0) {
    const bal = await conn.getBalance(desk.publicKey);
    const need = Math.round(deskSol * LAMPORTS_PER_SOL) - bal;
    if (need > 0) {
      await sendAndConfirmTransaction(
        conn,
        new Transaction().add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: desk.publicKey, lamports: need })),
        [payer],
      );
      console.log(`desk +${(need / LAMPORTS_PER_SOL).toFixed(3)} SOL`);
    }
  }
  console.log(`OK: ${Object.keys(out).length} token di ${OUT}`);
}

main()
  .then(() => process.exit(0)) // klien Prisma (lewat coingecko.ts) membuat proses tetap hidup
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
