// Isi kolam dengan beberapa wallet LP uji, supaya kolam tidak hanya dimodali satu wallet proyek.
// Wallet ini milik proyek (kuncinya di program/keys/, tidak di-commit) dan disebut "seed LP" di README.
//
//   CHAIN_RPC_URL=https://api.devnet.solana.com npm run seed:lps        # devnet (pakai .env.chain.devnet.local)
//   npm run seed:lps                                                   # mode simulasi (database)
//
// Opsi:
//   LP_AMOUNTS=25000,15000,10000,6000,4000   jumlah setoran tiap wallet (USDC uji)
//   REDUCE_AUTHORITY_TO=40000                kurangi porsi wallet authority: ajukan tarik, tunggu masa tunggu, lalu tarik
/* eslint-disable @typescript-eslint/no-explicit-any */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { AnchorProvider, BN, Program, type Idl } from "@coral-xyz/anchor";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, VersionedTransaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, getAccount, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import bs58 from "bs58";

const USDC = 1_000_000;
const AMOUNTS = (process.env.LP_AMOUNTS ?? "25000,15000,10000,6000,4000").split(",").map(Number);
const REDUCE_TO = process.env.REDUCE_AUTHORITY_TO ? Number(process.env.REDUCE_AUTHORITY_TO) : null;
const RPC = process.env.CHAIN_RPC_URL;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const loadKp = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));
function loadOrCreate(p: string) {
  if (existsSync(p)) return loadKp(p);
  const kp = Keypair.generate();
  writeFileSync(p, JSON.stringify([...kp.secretKey]));
  return kp;
}
function envFile(path: string) {
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].replace(/^"|"$/g, "");
  }
  return out;
}

async function seedSim() {
  process.env.LEDGER_MODE = "sim";
  const { simLedger } = await import("../src/lib/ledger");
  const { db } = await import("../src/lib/db");
  for (const [i, amount] of AMOUNTS.entries()) {
    const owner = loadOrCreate(`program/keys/lp-sim-${i + 1}.json`).publicKey.toBase58();
    if (await db.simLp.findUnique({ where: { owner } })) {
      console.log(`LP ${i + 1} ${owner} sudah setor, dilewati`);
      continue;
    }
    const r = await simLedger.deposit(owner, amount * USDC);
    console.log(`LP ${i + 1} ${owner} setor ${amount} → ${r.shares / USDC} share`);
  }
  await db.$disconnect();
}

async function seedChain(rpc: string) {
  const cluster = rpc.includes("devnet") ? "devnet" : rpc.includes("mainnet") ? "mainnet-beta" : "localnet";
  if (cluster === "mainnet-beta") throw new Error("Wallet LP uji tidak boleh dipakai di mainnet.");
  const local = cluster === "localnet";
  const env = envFile(local ? ".env.chain.local" : `.env.chain.${cluster}.local`);
  const conn = new Connection(rpc, "confirmed");
  const authority = loadKp(local ? "program/keys/test-wallet.json" : `program/keys/${cluster}-authority.json`);
  const mintAuthority = Keypair.fromSecretKey(bs58.decode(env.DEMO_USDC_MINT_AUTHORITY));
  const mint = new PublicKey(env.USDC_MINT);
  const idl = JSON.parse(readFileSync("src/idl/mora.json", "utf8")) as Idl & { address: string };
  const wallet = {
    publicKey: authority.publicKey,
    payer: authority,
    signTransaction: async <T extends Transaction | VersionedTransaction>(tx: T) => {
      if (tx instanceof VersionedTransaction) tx.sign([authority]);
      else tx.partialSign(authority);
      return tx;
    },
    signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]) => txs,
  };
  const program = new Program(idl, new AnchorProvider(conn, wallet, { commitment: "confirmed" })) as Program<Idl> & { account: Record<string, any> };
  const pool = PublicKey.findProgramAddressSync([Buffer.from("pool"), mint.toBuffer()], program.programId)[0];
  const vault = PublicKey.findProgramAddressSync([Buffer.from("vault"), pool.toBuffer()], program.programId)[0];
  const lpPda = (owner: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("lp"), pool.toBuffer(), owner.toBuffer()], program.programId)[0];
  console.log(`${cluster} · kolam ${pool.toBase58()} · USDC uji ${mint.toBase58()}`);

  for (const [i, amount] of AMOUNTS.entries()) {
    const lp = loadOrCreate(`program/keys/lp-${cluster}-${i + 1}.json`);
    const pos = await program.account.lpPosition.fetchNullable(lpPda(lp.publicKey));
    if (pos && pos.shares.toNumber() > 0) {
      console.log(`LP ${i + 1} ${lp.publicKey.toBase58()} sudah setor, dilewati`);
      continue;
    }
    // SOL secukupnya untuk sewa akun posisi LP (biaya transaksi dibayar authority).
    if ((await conn.getBalance(lp.publicKey)) < 0.005 * LAMPORTS_PER_SOL) {
      const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: authority.publicKey, toPubkey: lp.publicKey, lamports: 0.01 * LAMPORTS_PER_SOL }));
      await sendAndConfirmTransaction(conn, tx, [authority]);
    }
    const ata = (await getOrCreateAssociatedTokenAccount(conn, authority, mint, lp.publicKey)).address;
    // Aman diulang: cetak hanya kekurangannya (RPC publik devnet kadang memutus di tengah jalan).
    const have = Number((await getAccount(conn, ata)).amount);
    if (have < amount * USDC) await mintTo(conn, authority, mint, ata, mintAuthority, amount * USDC - have);
    const sig = await program.methods
      .depositLp(new BN(amount * USDC))
      .accountsStrict({
        owner: lp.publicKey,
        pool,
        usdcMint: mint,
        lpPosition: lpPda(lp.publicKey),
        ownerUsdc: ata,
        vault,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([lp])
      .rpc();
    console.log(`LP ${i + 1} ${lp.publicKey.toBase58()} setor ${amount} · ${sig.slice(0, 16)}…`);
    await sleep(1500); // beri jeda untuk RPC publik
  }

  if (REDUCE_TO !== null) {
    const authUsdc = (await getOrCreateAssociatedTokenAccount(conn, authority, mint, authority.publicKey)).address;
    const p = await program.account.pool.fetch(pool);
    const nav = p.totalAssets.toNumber() - p.unearned.toNumber();
    const totalShares = p.totalShares.toNumber();
    let pos = await program.account.lpPosition.fetch(lpPda(authority.publicKey));
    const value = Math.floor((pos.shares.toNumber() * nav) / totalShares);
    if (!pos.pendingShares.toNumber()) {
      const excess = value - REDUCE_TO * USDC;
      if (excess <= 0) {
        console.log(`Porsi authority ${value / USDC} sudah ≤ ${REDUCE_TO}`);
        return;
      }
      const shares = Math.floor((excess * totalShares) / nav);
      await program.methods.requestWithdraw(new BN(shares)).accountsStrict({ owner: authority.publicKey, pool, lpPosition: lpPda(authority.publicKey) }).rpc();
      pos = await program.account.lpPosition.fetch(lpPda(authority.publicKey));
      console.log(`Authority ajukan tarik ${shares / USDC} share (≈ ${excess / USDC} USDC uji)`);
    }
    const waitMs = pos.unlockAt.toNumber() * 1000 - Date.now() + 5_000;
    if (waitMs > 0) {
      console.log(`Menunggu masa tunggu ${Math.ceil(waitMs / 1000)} detik…`);
      await sleep(waitMs);
    }
    const sig = await program.methods
      .withdrawLp()
      .accountsStrict({
        owner: authority.publicKey,
        pool,
        usdcMint: mint,
        lpPosition: lpPda(authority.publicKey),
        ownerUsdc: authUsdc,
        vault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
    console.log(`Authority tarik dana · ${sig.slice(0, 16)}…`);
  }

  const all = await program.account.lpPosition.all([{ memcmp: { offset: 8 + 32, bytes: pool.toBase58() } }]);
  const p = await program.account.pool.fetch(pool);
  const nav = p.totalAssets.toNumber() - p.unearned.toNumber();
  console.log(`\nKolam ${(p.totalAssets.toNumber() / USDC).toFixed(2)} USDC uji, ${all.length} LP:`);
  for (const a of all.sort((x: any, y: any) => y.account.shares.cmp(x.account.shares))) {
    const s = a.account.shares.toNumber();
    console.log(`  ${a.account.owner.toBase58()}  ${((s / p.totalShares.toNumber()) * 100).toFixed(1)}%  ≈ ${((s * nav) / p.totalShares.toNumber() / USDC).toFixed(2)}`);
  }
}

(RPC ? seedChain(RPC) : seedSim()).catch((e) => {
  console.error(e);
  process.exit(1);
});
