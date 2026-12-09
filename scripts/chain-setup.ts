// Siapkan program di sebuah cluster (default: validator lokal):
//   1. mint USDC uji (6 desimal) dengan mint authority milik proyek
//   2. initialize_pool dengan quote signer dan keeper dari .env.local
//   3. setor modal awal sebagai LP
// Lalu tulis .env.chain.local berisi variabel untuk menjalankan web dalam mode chain.
//
//   npm run chain:setup                         # localnet (validator di 127.0.0.1:8899)
//   CHAIN_RPC_URL=https://api.devnet.solana.com npm run chain:setup   # devnet, authority program/keys/devnet-authority.json
//   NEW_MINT=1 SEED_USDC=100000 ...            # kolam baru di mint USDC uji baru (mint lama disimpan ke <file>.prev)
/* eslint-disable @typescript-eslint/no-explicit-any */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { AnchorProvider, BN, Program, type Idl } from "@coral-xyz/anchor";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  VersionedTransaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, createMint, getAccount, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";
import bs58 from "bs58";
import nacl from "tweetnacl";

const RPC = process.env.CHAIN_RPC_URL ?? "http://127.0.0.1:8899";
const CLUSTER = RPC.includes("devnet") ? "devnet" : RPC.includes("mainnet") ? "mainnet-beta" : "localnet";
const LOCAL = CLUSTER === "localnet";
const AUTH_PATH = process.env.AUTHORITY_KEYPAIR ?? (LOCAL ? "program/keys/test-wallet.json" : `program/keys/${CLUSTER}-authority.json`);
// Mint USDC uji dan file env dipisah per cluster supaya devnet tidak menimpa konfigurasi lokal.
const MINT_AUTH_PATH = LOCAL ? "program/keys/usdc-mint-authority.json" : `program/keys/usdc-mint-authority-${CLUSTER}.json`;
const MINT_FILE = LOCAL ? "program/keys/usdc-mint.txt" : `program/keys/usdc-mint-${CLUSTER}.txt`;
const ENV_OUT = LOCAL ? ".env.chain.local" : `.env.chain.${CLUSTER}.local`;
const SEED_USDC = Number(process.env.SEED_USDC ?? 10_000);
const USDC = 1_000_000;

const loadKp = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));
function loadOrCreate(p: string) {
  if (existsSync(p)) return loadKp(p);
  const kp = Keypair.generate();
  writeFileSync(p, JSON.stringify([...kp.secretKey]));
  return kp;
}

async function fund(conn: Connection, to: PublicKey, sol: number, from?: Keypair) {
  const bal = await conn.getBalance(to);
  if (bal >= sol * LAMPORTS_PER_SOL * 0.5) return;
  if (!LOCAL && from) {
    // Faucet devnet sering dibatasi: isi langsung dari authority.
    const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: to, lamports: Math.round(sol * LAMPORTS_PER_SOL) }));
    await sendAndConfirmTransaction(conn, tx, [from]);
    return;
  }
  try {
    const sig = await conn.requestAirdrop(to, sol * LAMPORTS_PER_SOL);
    await conn.confirmTransaction(sig, "confirmed");
  } catch (e) {
    if (!from) throw new Error(`Airdrop ke ${to.toBase58()} gagal: ${(e as Error).message}`);
    const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: to, lamports: sol * LAMPORTS_PER_SOL }));
    await sendAndConfirmTransaction(conn, tx, [from]);
  }
}

async function main() {
  const quoteSecret = process.env.QUOTE_SIGNER_SECRET;
  const keeperSecret = process.env.KEEPER_SECRET;
  if (!quoteSecret || !keeperSecret) throw new Error("QUOTE_SIGNER_SECRET dan KEEPER_SECRET belum diisi (npm run keys)");
  const quoteSigner = new PublicKey(nacl.sign.keyPair.fromSecretKey(bs58.decode(quoteSecret)).publicKey);
  const keeper = Keypair.fromSecretKey(bs58.decode(keeperSecret));

  const conn = new Connection(RPC, "confirmed");
  const authority = loadKp(AUTH_PATH);
  const mintAuthority = loadOrCreate(MINT_AUTH_PATH);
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
  const program = new Program(idl, new AnchorProvider(conn, wallet, { commitment: "confirmed" })) as Program<Idl> & {
    account: Record<string, any>;
  };
  console.log(`RPC ${RPC}\nProgram ${program.programId.toBase58()}\nAuthority ${authority.publicKey.toBase58()}`);
  if (!(await conn.getAccountInfo(program.programId))) throw new Error("Program belum di-deploy di cluster ini.");

  if (LOCAL) await fund(conn, authority.publicKey, 5);
  else console.log(`Saldo authority ${(await conn.getBalance(authority.publicKey)) / LAMPORTS_PER_SOL} SOL`);
  await fund(conn, mintAuthority.publicKey, LOCAL ? 2 : 0.6, authority);
  await fund(conn, keeper.publicKey, LOCAL ? 2 : 0.3, authority);

  // 1. Mint USDC uji
  if (process.env.NEW_MINT && existsSync(MINT_FILE)) {
    // Kolam ditentukan oleh mint, jadi mint baru = kolam baru. Alamat mint lama tetap disimpan.
    renameSync(MINT_FILE, `${MINT_FILE}.prev`);
    console.log(`Mint lama disimpan di ${MINT_FILE}.prev`);
  }
  let mint: PublicKey;
  if (existsSync(MINT_FILE) && (await conn.getAccountInfo(new PublicKey(readFileSync(MINT_FILE, "utf8").trim())))) {
    mint = new PublicKey(readFileSync(MINT_FILE, "utf8").trim());
  } else {
    mint = await createMint(conn, authority, mintAuthority.publicKey, null, 6);
    writeFileSync(MINT_FILE, mint.toBase58());
  }
  console.log(`USDC uji ${mint.toBase58()}`);

  // 2. Kolam
  const pool = PublicKey.findProgramAddressSync([Buffer.from("pool"), mint.toBuffer()], program.programId)[0];
  const vault = PublicKey.findProgramAddressSync([Buffer.from("vault"), pool.toBuffer()], program.programId)[0];
  const authUsdc = (await getOrCreateAssociatedTokenAccount(conn, authority, mint, authority.publicKey)).address;
  if (!(await conn.getAccountInfo(pool))) {
    await program.methods
      .initializePool({
        quoteSigner,
        keeper: keeper.publicKey,
        feeBps: 1000,
        maxPayoutPerPolicy: new BN(100 * USDC),
        maxPolicyBpsOfFree: 500,
        maxFlightBpsOfPool: 1500,
        minMultiplierBps: 20_000,
        maxMultiplierBps: 200_000,
        withdrawCooldown: new BN(5 * 60),
        demoEnabled: true,
      })
      .accountsStrict({
        authority: authority.publicKey,
        usdcMint: mint,
        pool,
        vault,
        treasury: authUsdc,
        // Hanya upgrade authority program yang boleh membuat pool.
        programData: PublicKey.findProgramAddressSync([program.programId.toBuffer()], new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111"))[0],
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
    console.log(`Kolam dibuat ${pool.toBase58()}`);
  } else {
    console.log(`Kolam sudah ada ${pool.toBase58()}`);
  }

  // 3. Modal awal
  const p = await program.account.pool.fetch(pool);
  if (p.totalAssets.toNumber() < SEED_USDC * USDC) {
    await mintTo(conn, authority, mint, authUsdc, mintAuthority, SEED_USDC * USDC);
    await program.methods
      .depositLp(new BN(SEED_USDC * USDC))
      .accountsStrict({
        owner: authority.publicKey,
        pool,
        usdcMint: mint,
        lpPosition: PublicKey.findProgramAddressSync([Buffer.from("lp"), pool.toBuffer(), authority.publicKey.toBuffer()], program.programId)[0],
        ownerUsdc: authUsdc,
        vault,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    console.log(`Setor ${SEED_USDC} USDC ke kolam`);
  }
  console.log(`Vault berisi ${Number((await getAccount(conn, vault)).amount) / USDC} USDC`);

  const cluster = CLUSTER;
  const env = [
    "# Dibuat oleh npm run chain:setup. Pakai bersama .env.local untuk menjalankan web dalam mode chain.",
    "LEDGER_MODE=chain",
    `SOLANA_CLUSTER=${cluster}`,
    `SOLANA_RPC_URL=${RPC}`,
    `PROGRAM_ID=${program.programId.toBase58()}`,
    `USDC_MINT=${mint.toBase58()}`,
    `DEMO_USDC_MINT_AUTHORITY=${bs58.encode(mintAuthority.secretKey)}`,
    "",
  ].join("\n");
  writeFileSync(ENV_OUT, env);
  console.log(`\n${ENV_OUT} ditulis.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
