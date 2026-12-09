// Tes program di validator lokal. Jalankan dari folder program/: `anchor test` (lihat Anchor.toml),
// atau `npm run program:test` dari root web.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { AnchorProvider, BN, Program, type Idl } from "@coral-xyz/anchor";
import {
  Connection,
  Ed25519Program,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  VersionedTransaction,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  createMint,
  getAccount,
  getAssociatedTokenAddressSync,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import nacl from "tweetnacl";
import { encodeQuote } from "../../src/lib/quote";

const idl = JSON.parse(readFileSync(new URL("../target/idl/mora.json", import.meta.url), "utf8")) as Idl;
const USDC = 1_000_000;

const conn = new Connection(process.env.ANCHOR_PROVIDER_URL ?? "http://127.0.0.1:8899", "confirmed");
const payer = Keypair.fromSecretKey(
  Uint8Array.from(JSON.parse(readFileSync(process.env.ANCHOR_WALLET ?? new URL("../keys/test-wallet.json", import.meta.url), "utf8"))),
);
const wallet = {
  publicKey: payer.publicKey,
  payer,
  signTransaction: async <T extends Transaction | VersionedTransaction>(tx: T) => {
    if (tx instanceof VersionedTransaction) tx.sign([payer]);
    else tx.partialSign(payer);
    return tx;
  },
  signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]) => {
    for (const tx of txs) {
      if (tx instanceof VersionedTransaction) tx.sign([payer]);
      else tx.partialSign(payer);
    }
    return txs;
  },
};
const provider = new AnchorProvider(conn, wallet, { commitment: "confirmed" });
const program = new Program(idl, provider) as Program<Idl> & { account: Record<string, any> };
const P = program.programId;

const quoteSigner = Keypair.generate();
const keeper = Keypair.generate();
const buyer = Keypair.generate();
let mint: PublicKey;
let pool: PublicKey;
let vault: PublicKey;
let treasury: PublicKey;
let buyerUsdc: PublicKey;
let lpUsdc: PublicKey;

const pda = (...seeds: (Buffer | Uint8Array)[]) => PublicKey.findProgramAddressSync(seeds, P)[0];
const BPF_UPGRADEABLE = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const programData = PublicKey.findProgramAddressSync([P.toBuffer()], BPF_UPGRADEABLE)[0];
const flightHash = (key: string) => createHash("sha256").update(key).digest();
// Flight dan Policy terikat ke pool: seed menyertakan alamat pool.
const flightPda = (key: string, p = pool) => pda(Buffer.from("flight"), p.toBuffer(), flightHash(key));
const policyPda = (th: string, p = pool) => pda(Buffer.from("policy"), p.toBuffer(), Buffer.from(th, "hex"));
const ticketHash = (s: string) => createHash("sha256").update(s).digest("hex");
const now = () => Math.floor(Date.now() / 1000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// Jam on-chain (Clock sysvar) pada slot terkonfirmasi terakhir.
const chainNow = async () => (await conn.getBlockTime(await conn.getSlot("confirmed"))) ?? now();
const balance = async (a: PublicKey) => Number((await getAccount(conn, a)).amount);

async function expectError(p: Promise<unknown>, name: string) {
  try {
    await p;
  } catch (e: any) {
    const text = `${e?.message ?? ""} ${(e?.logs ?? e?.transactionLogs ?? []).join(" ")} ${e?.error?.errorCode?.code ?? ""}`;
    assert.ok(text.includes(name), `harus gagal dengan ${name}, dapat: ${text.slice(0, 400)}`);
    return;
  }
  assert.fail(`harus gagal dengan ${name}`);
}

type Buy = {
  flightKey: string;
  ticket: string;
  scheduledDep: number;
  premium?: number;
  multiplierBps?: number;
  isDemo?: boolean;
  expiresAt?: number;
  tamperPayout?: number;
  signer?: Keypair;
  skipEd25519?: boolean;
  as?: Keypair;
  payoutMint?: PublicKey; // token pilihan untuk santunan (default USDC)
};

async function buy(o: Buy) {
  const who = o.as ?? buyer;
  const premium = o.premium ?? 10 * USDC;
  const multiplierBps = o.multiplierBps ?? 50_000;
  const payout = Math.floor((premium * multiplierBps) / 10_000);
  const th = ticketHash(o.ticket);
  const fields = {
    flightKey: o.flightKey,
    scheduledDep: o.scheduledDep,
    multiplierBps,
    premium,
    payout,
    ticketHash: th,
    buyer: who.publicKey.toBase58(),
    payoutMint: (o.payoutMint ?? mint).toBase58(),
    isDemo: o.isDemo ?? false,
    expiresAt: o.expiresAt ?? now() + 60,
  };
  const message = encodeQuote(fields);
  const signer = o.signer ?? quoteSigner;
  const signature = nacl.sign.detached(message, signer.secretKey);
  const ix = await program.methods
    .createPolicy({
      flightKeyHash: [...flightHash(o.flightKey)],
      ticketHash: [...Buffer.from(th, "hex")],
      scheduledDep: new BN(o.scheduledDep),
      multiplierBps,
      premium: new BN(premium),
      payout: new BN(o.tamperPayout ?? payout),
      payoutMint: o.payoutMint ?? mint,
      isDemo: fields.isDemo,
      expiresAt: new BN(fields.expiresAt),
    })
    .accountsStrict({
      buyer: who.publicKey,
      pool,
      usdcMint: mint,
      flight: flightPda(o.flightKey),
      policy: policyPda(th),
      buyerUsdc: o.as ? lpUsdc : buyerUsdc,
      vault,
      treasury,
      instructionsSysvar: SYSVAR_INSTRUCTIONS_PUBKEY,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
  const tx = new Transaction();
  if (!o.skipEd25519) {
    tx.add(Ed25519Program.createInstructionWithPublicKey({ publicKey: signer.publicKey.toBytes(), message, signature }));
  }
  tx.add(ix);
  await provider.sendAndConfirm(tx, [who]);
  return { policy: policyPda(th), payout, premium };
}

const updateFlight = (flightKey: string, delay: number, status: number, signer = keeper, cancelledAt = 0) =>
  program.methods
    .updateFlight(delay, status, new BN(cancelledAt))
    .accountsStrict({ keeper: signer.publicKey, pool, flight: flightPda(flightKey) })
    .signers([signer])
    .rpc();

async function settle(policy: PublicKey, cranker: Keypair = payer) {
  const p = await program.account.policy.fetch(policy);
  return program.methods
    .settlePolicy()
    .accountsStrict({
      cranker: cranker.publicKey,
      pool,
      usdcMint: mint,
      flight: p.flight,
      policy,
      ownerUsdc: getAssociatedTokenAddressSync(mint, p.owner, true), // ATA pemilik saat ini (bisa sudah pindah tangan)
      vault,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers(cranker === payer ? [] : [cranker])
    .rpc();
}

const poolState = async () => {
  const p = await program.account.pool.fetch(pool);
  return {
    totalAssets: p.totalAssets.toNumber(),
    locked: p.locked.toNumber(),
    totalShares: p.totalShares.toNumber(),
    unearned: p.unearned.toNumber(),
    premiumsTotal: p.premiumsTotal.toNumber(),
    payoutsTotal: p.payoutsTotal.toNumber(),
  };
};

before(async () => {
  for (const k of [payer, keeper, buyer]) {
    const sig = await conn.requestAirdrop(k.publicKey, 2 * LAMPORTS_PER_SOL);
    await conn.confirmTransaction(sig, "confirmed");
  }
  mint = await createMint(conn, payer, payer.publicKey, null, 6);
  pool = pda(Buffer.from("pool"), mint.toBuffer());
  vault = pda(Buffer.from("vault"), pool.toBuffer());
  treasury = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, Keypair.generate().publicKey)).address;
  lpUsdc = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, payer.publicKey)).address;
  buyerUsdc = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, buyer.publicKey)).address;
  await mintTo(conn, payer, mint, lpUsdc, payer, 20_000 * USDC);
  await mintTo(conn, payer, mint, buyerUsdc, payer, 1_000 * USDC);

  await program.methods
    .initializePool({
      quoteSigner: quoteSigner.publicKey,
      keeper: keeper.publicKey,
      feeBps: 1000,
      maxPayoutPerPolicy: new BN(100 * USDC),
      maxPolicyBpsOfFree: 500,
      maxFlightBpsOfPool: 1500,
      minMultiplierBps: 20_000,
      maxMultiplierBps: 200_000,
      withdrawCooldown: new BN(2),
      demoEnabled: true,
    })
    .accountsStrict({
      authority: payer.publicKey,
      usdcMint: mint,
      pool,
      vault,
      treasury,
      programData,
      systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .rpc();

  await program.methods
    .depositLp(new BN(10_000 * USDC))
    .accountsStrict({
      owner: payer.publicKey,
      pool,
      usdcMint: mint,
      lpPosition: pda(Buffer.from("lp"), pool.toBuffer(), payer.publicKey.toBuffer()),
      ownerUsdc: lpUsdc,
      vault,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .rpc();
});

const DAY = 86400;

test("beli polis: premi masuk vault, biaya ke treasury, santunan dikunci", async () => {
  const dep = now() + 3 * DAY;
  const before = await poolState();
  const { policy, payout, premium } = await buy({ flightKey: "GA402-A", ticket: "t1", scheduledDep: dep });
  const after = await poolState();
  assert.equal(after.locked - before.locked, payout);
  assert.equal(after.totalAssets - before.totalAssets, premium * 0.9);
  assert.equal(after.unearned - before.unearned, premium * 0.9, "premi bersih ditahan sebagai cadangan");
  assert.equal(after.premiumsTotal - before.premiumsTotal, premium * 0.9);
  assert.equal(await balance(treasury), premium * 0.1);
  assert.equal((await program.account.policy.fetch(policy)).netPremium.toNumber(), premium * 0.9);
  const p = await program.account.policy.fetch(policy);
  assert.equal(p.status, 0);
  assert.equal(p.payout.toNumber(), 50 * USDC);
});

test("satu tiket hanya bisa satu polis", async () => {
  await expectError(buy({ flightKey: "GA402-A", ticket: "t1", scheduledDep: now() + 3 * DAY }), "already in use");
});

test("quote ditolak kalau isinya diubah, penandatangan salah, tanpa Ed25519, atau kedaluwarsa", async () => {
  const dep = now() + 3 * DAY;
  await expectError(buy({ flightKey: "GA402-A", ticket: "t2", scheduledDep: dep, tamperPayout: 60 * USDC }), "QuoteMismatch");
  await expectError(buy({ flightKey: "GA402-A", ticket: "t3", scheduledDep: dep, signer: Keypair.generate() }), "BadQuoteSignature");
  await expectError(buy({ flightKey: "GA402-A", ticket: "t4", scheduledDep: dep, skipEd25519: true }), "BadQuoteSignature");
  // Kedaluwarsa menurut jam validator (bukan jam komputer, yang bisa lebih cepat beberapa detik).
  await expectError(buy({ flightKey: "GA402-A", ticket: "t5", scheduledDep: dep, expiresAt: (await chainNow()) - 5 }), "QuoteExpired");
});

test("aturan beli: 24 jam, pengali, batas per polis, jadwal harus sama", async () => {
  await expectError(buy({ flightKey: "QZ1-B", ticket: "t6", scheduledDep: now() + 3600 }), "TooLateToBuy");
  await expectError(buy({ flightKey: "QZ1-B", ticket: "t7", scheduledDep: now() + 3 * DAY, multiplierBps: 300_000 }), "MultiplierOutOfRange");
  await expectError(buy({ flightKey: "QZ1-B", ticket: "t8", scheduledDep: now() + 3 * DAY, premium: 30 * USDC }), "PayoutOverCap");
  const dep = now() + 4 * DAY;
  await buy({ flightKey: "QZ2-C", ticket: "t9", scheduledDep: dep });
  await expectError(buy({ flightKey: "QZ2-C", ticket: "t10", scheduledDep: dep + 600 }), "ScheduleMismatch");
});

test("batas 5% dana bebas per polis", async () => {
  const set = (bps: number) =>
    program.methods
      .updateConfig({ ...nullConfig(), maxPolicyBpsOfFree: bps })
      .accountsStrict({ authority: payer.publicKey, pool })
      .rpc();
  await set(40); // 0,4% dari ~10.000 = ~40 USDC < santunan 50
  await expectError(buy({ flightKey: "QZ3-D", ticket: "t11", scheduledDep: now() + 3 * DAY }), "PolicyOverPoolShare");
  await set(500);
});

test("hanya keeper yang boleh update_flight; belum ada yang bisa dicairkan", async () => {
  await expectError(updateFlight("GA402-A", 70, 1, Keypair.generate()), "NotKeeper");
  const policy = policyPda(ticketHash("t1"));
  await expectError(settle(policy), "NothingToSettle");
  await updateFlight("GA402-A", 30, 1);
  await expectError(settle(policy), "NothingToSettle");
});

test("telat 65 menit: santunan penuh ke pembeli, kuncian dan aset kolam turun", async () => {
  const policy = policyPda(ticketHash("t1"));
  const before = await poolState();
  const bal = await balance(buyerUsdc);
  await updateFlight("GA402-A", 65, 1);
  await settle(policy);
  const after = await poolState();
  assert.equal((await balance(buyerUsdc)) - bal, 50 * USDC);
  assert.equal(before.locked - after.locked, 50 * USDC);
  assert.equal(before.totalAssets - after.totalAssets, 50 * USDC);
  assert.equal(before.unearned - after.unearned, 9 * USDC, "cadangan polis ini dilepas");
  assert.equal(after.payoutsTotal - before.payoutsTotal, 50 * USDC);
  assert.equal((await program.account.policy.fetch(policy)).status, 1);
  await expectError(settle(policy), "PolicyNotActive");
});

test("penerbangan yang sudah telat tidak bisa dibeli lagi", async () => {
  const f = await program.account.flight.fetch(flightPda("GA402-A"));
  await expectError(buy({ flightKey: "GA402-A", ticket: "t12", scheduledDep: f.scheduledDep.toNumber() }), "FlightNotOpen");
});

test("berangkat tepat waktu: polis ditutup tanpa bayar, kuncian dilepas, final tidak bisa diubah", async () => {
  const { policy, payout } = await buy({ flightKey: "ZZ1-E", ticket: "t13", scheduledDep: now() + 600, isDemo: true });
  const before = await poolState();
  const bal = await balance(buyerUsdc);
  await updateFlight("ZZ1-E", 10, 2);
  await settle(policy);
  const after = await poolState();
  assert.equal(await balance(buyerUsdc), bal);
  assert.equal(before.locked - after.locked, payout);
  assert.equal(after.totalAssets, before.totalAssets);
  assert.equal(before.unearned - after.unearned, (await program.account.policy.fetch(policy)).netPremium.toNumber());
  assert.equal((await program.account.policy.fetch(policy)).status, 2);
  await expectError(updateFlight("ZZ1-E", 90, 1), "FlightFinal");
});

test("batal setelah polis dibeli: cair penuh", async () => {
  const { policy, payout } = await buy({ flightKey: "ZZ2-F", ticket: "t14", scheduledDep: now() + 900, isDemo: true });
  const bal = await balance(buyerUsdc);
  await updateFlight("ZZ2-F", 0, 3);
  await settle(policy);
  assert.equal((await balance(buyerUsdc)) - bal, payout);
});

test("batal yang diumumkan sebelum polis dibeli: ditutup tanpa bayar", async () => {
  const { policy } = await buy({ flightKey: "ZZ5-K", ticket: "t-cancel-early", scheduledDep: now() + 900, isDemo: true });
  const bal = await balance(buyerUsdc);
  // Hasil cek manual: pembatalan sudah diumumkan satu jam sebelum polis dibeli.
  await updateFlight("ZZ5-K", 0, 3, keeper, now() - 3600);
  const f = await program.account.flight.fetch(flightPda("ZZ5-K"));
  assert.ok(f.cancelledAt.toNumber() < (await program.account.policy.fetch(policy)).createdAt.toNumber());
  await settle(policy);
  assert.equal(await balance(buyerUsdc), bal);
  assert.equal((await program.account.policy.fetch(policy)).status, 2);
});

test("mode demo bisa dimatikan", async () => {
  await program.methods.updateConfig({ ...nullConfig(), demoEnabled: false }).accountsStrict({ authority: payer.publicKey, pool }).rpc();
  await expectError(buy({ flightKey: "ZZ3-G", ticket: "t15", scheduledDep: now() + 600, isDemo: true }), "DemoDisabled");
  await program.methods.updateConfig({ ...nullConfig(), demoEnabled: true }).accountsStrict({ authority: payer.publicKey, pool }).rpc();
  await expectError(
    program.methods.updateConfig({ ...nullConfig(), paused: true }).accountsStrict({ authority: buyer.publicKey, pool }).signers([buyer]).rpc(),
    "NotAuthority",
  );
});

test("LP baru membeli share tanpa premi polis aktif (cadangan premi)", async () => {
  // Polis aktif: premi bersihnya ada di vault tapi belum milik LP.
  await buy({ flightKey: "ZZ4-H", ticket: "t16", scheduledDep: now() + 3600, isDemo: true });
  const s = await poolState();
  assert.ok(s.unearned > 0);
  const amount = 100 * USDC;
  const lp = pda(Buffer.from("lp"), pool.toBuffer(), buyer.publicKey.toBuffer());
  await program.methods
    .depositLp(new BN(amount))
    .accountsStrict({
      owner: buyer.publicKey,
      pool,
      usdcMint: mint,
      lpPosition: lp,
      ownerUsdc: buyerUsdc,
      vault,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .signers([buyer])
    .rpc();
  const got = (await program.account.lpPosition.fetch(lp)).shares.toNumber();
  assert.equal(got, Math.floor((amount * s.totalShares) / (s.totalAssets - s.unearned)));
  assert.ok(got > Math.floor((amount * s.totalShares) / s.totalAssets), "tanpa cadangan, penyetor baru membayar premi aktif");
});

test("LP: tarik dieksekusi keeper setelah masa tunggu, sebesar nilai share", async () => {
  const lp = pda(Buffer.from("lp"), pool.toBuffer(), payer.publicKey.toBuffer());
  const base = { owner: payer.publicKey, pool, usdcMint: mint, lpPosition: lp, ownerUsdc: lpUsdc, vault, tokenProgram: TOKEN_PROGRAM_ID };
  const byOwner = () => program.methods.withdrawLp().accountsStrict({ caller: payer.publicKey, ...base }).rpc();
  const byKeeper = () => program.methods.withdrawLp().accountsStrict({ caller: keeper.publicKey, ...base }).signers([keeper]).rpc();
  const shares = 1000 * USDC;
  await program.methods.requestWithdraw(new BN(shares)).accountsStrict({ owner: payer.publicKey, pool, lpPosition: lp }).rpc();
  await expectError(byKeeper(), "CooldownActive");
  await sleep(2500); // masa tunggu kolam tes = 2 detik
  // Setelah terbuka, pemilik belum boleh memilih sendiri saat keluar: keeper yang mengeksekusi.
  await expectError(byOwner(), "WithdrawByKeeper");
  // Orang lain tidak bisa menarik posisi ini.
  const stranger = Keypair.generate();
  await conn.confirmTransaction(await conn.requestAirdrop(stranger.publicKey, LAMPORTS_PER_SOL), "confirmed");
  await expectError(
    program.methods.withdrawLp().accountsStrict({ caller: stranger.publicKey, ...base }).signers([stranger]).rpc(),
    "NotLpOwner",
  );
  const s = await poolState();
  assert.ok(s.unearned > 0, "masih ada polis aktif");
  // Nilai share tidak termasuk premi polis aktif; uang selalu ke token account pemilik.
  const expected = Math.floor((shares * (s.totalAssets - s.unearned)) / s.totalShares);
  const bal = await balance(lpUsdc);
  await byKeeper();
  assert.equal((await balance(lpUsdc)) - bal, expected);
  assert.equal((await program.account.lpPosition.fetch(lp)).pendingShares.toNumber(), 0);
});

test("LP: pemilik boleh menarik sendiri kalau keeper tidak bergerak satu masa tunggu, dengan harga kasus terburuk", async () => {
  const lp = pda(Buffer.from("lp"), pool.toBuffer(), payer.publicKey.toBuffer());
  const accounts = { caller: payer.publicKey, owner: payer.publicKey, pool, usdcMint: mint, lpPosition: lp, ownerUsdc: lpUsdc, vault, tokenProgram: TOKEN_PROGRAM_ID };
  const shares = 500 * USDC;
  await program.methods.requestWithdraw(new BN(shares)).accountsStrict({ owner: payer.publicKey, pool, lpPosition: lp }).rpc();
  await sleep(4500); // terbuka setelah 2 detik, cadangan pemilik setelah 2 detik lagi
  const s = await poolState();
  assert.ok(s.locked > s.unearned, "masih ada polis aktif yang santunannya dikunci");
  // Pemilik memilih sendiri saat keluar, jadi harganya kasus terburuk: semua polis aktif dianggap cair (free),
  // bukan nilai share biasa (nav). Selisihnya tetap di kolam untuk LP lain.
  const worstCase = Math.floor((shares * (s.totalAssets - s.locked)) / s.totalShares);
  const navValue = Math.floor((shares * (s.totalAssets - s.unearned)) / s.totalShares);
  assert.ok(worstCase < navValue);
  const bal = await balance(lpUsdc);
  await program.methods.withdrawLp().accountsStrict(accounts).rpc();
  assert.equal((await balance(lpUsdc)) - bal, worstCase);
  assert.equal((await program.account.lpPosition.fetch(lp)).pendingShares.toNumber(), 0);
  const after = await poolState();
  assert.equal(after.totalAssets, s.totalAssets - worstCase);
});

test("batal tanpa waktu pengumuman (VOID): premi bersih dikembalikan, bukan santunan", async () => {
  const { policy, payout } = await buy({ flightKey: "ZZ6-V", ticket: "t-void", scheduledDep: now() + 900, isDemo: true });
  const net = (await program.account.policy.fetch(policy)).netPremium.toNumber();
  const before = await poolState();
  const bal = await balance(buyerUsdc);
  await updateFlight("ZZ6-V", 0, 4);
  await expectError(buy({ flightKey: "ZZ6-V", ticket: "t-void-2", scheduledDep: (await program.account.flight.fetch(flightPda("ZZ6-V"))).scheduledDep.toNumber(), isDemo: true }), "FlightNotOpen");
  await settle(policy);
  const after = await poolState();
  assert.equal((await balance(buyerUsdc)) - bal, net, "premi bersih kembali ke pembeli");
  assert.equal((await program.account.policy.fetch(policy)).status, 3);
  assert.equal(before.locked - after.locked, payout);
  assert.equal(before.totalAssets - after.totalAssets, net);
  assert.equal(before.unearned - after.unearned, net);
  assert.equal(before.premiumsTotal - after.premiumsTotal, net, "statistik premi tidak menghitung yang dikembalikan");
  assert.equal(after.payoutsTotal, before.payoutsTotal);
});

// Regresi audit 2026-12-06: dulu initialize_pool terbuka untuk siapa saja, jadi penyerang bisa membuat
// pool sendiri dengan dirinya sebagai keeper. Sekarang hanya upgrade authority yang boleh membuat pool,
// tapi pool lain (mis. kolam mint lain yang keeper-nya bocor) tetap tidak boleh menyentuh kolam ini.
async function attackerPool(asAuthority = true) {
  const attacker = Keypair.generate();
  await conn.confirmTransaction(await conn.requestAirdrop(attacker.publicKey, 2 * LAMPORTS_PER_SOL), "confirmed");
  const fakeMint = await createMint(conn, attacker, attacker.publicKey, null, 6);
  const fakePool = pda(Buffer.from("pool"), fakeMint.toBuffer());
  const fakeVault = pda(Buffer.from("vault"), fakePool.toBuffer());
  const fakeTreasury = (await getOrCreateAssociatedTokenAccount(conn, attacker, fakeMint, attacker.publicKey)).address;
  const creator = asAuthority ? payer : attacker;
  await program.methods
    .initializePool({
      quoteSigner: attacker.publicKey,
      keeper: attacker.publicKey,
      feeBps: 1000,
      maxPayoutPerPolicy: new BN(100 * USDC),
      maxPolicyBpsOfFree: 500,
      maxFlightBpsOfPool: 1500,
      minMultiplierBps: 20_000,
      maxMultiplierBps: 200_000,
      withdrawCooldown: new BN(2),
      demoEnabled: true,
    })
    .accountsStrict({
      authority: creator.publicKey,
      usdcMint: fakeMint,
      pool: fakePool,
      vault: fakeVault,
      treasury: fakeTreasury,
      programData,
      systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers([creator])
    .rpc();
  return { attacker, fakeMint, fakePool, fakeVault };
}

async function expectRejected(p: Promise<unknown>, names: string[]) {
  try {
    await p;
  } catch (e: any) {
    const text = `${e?.message ?? ""} ${(e?.logs ?? e?.transactionLogs ?? []).join(" ")} ${e?.error?.errorCode?.code ?? ""}`;
    assert.ok(names.some((n) => text.includes(n)), `harus ditolak (${names.join("/")}), dapat: ${text.slice(0, 400)}`);
    return;
  }
  assert.fail(`harus ditolak (${names.join("/")})`);
}

test("hanya upgrade authority yang boleh membuat pool", async () => {
  await expectError(attackerPool(false), "NotAuthority");
});

test("keeper pool lain tidak bisa mengubah penerbangan kolam ini", async () => {
  const { policy } = await buy({ flightKey: "GA777-X", ticket: "t-attack-1", scheduledDep: now() + 3 * DAY });
  const { attacker, fakePool } = await attackerPool();
  await expectRejected(
    program.methods
      .updateFlight(180, 2, new BN(0))
      .accountsStrict({ keeper: attacker.publicKey, pool: fakePool, flight: flightPda("GA777-X") })
      .signers([attacker])
      .rpc(),
    ["WrongPool", "ConstraintSeeds"],
  );
  const f = await program.account.flight.fetch(flightPda("GA777-X"));
  assert.equal(f.triggered, false);
  assert.equal(f.isFinal, false);
  assert.ok(f.pool.equals(pool));
  assert.equal((await program.account.policy.fetch(policy)).status, 0, "polis tetap aktif");
});

test("polis kolam ini tidak bisa diselesaikan lewat pool lain", async () => {
  const { policy, payout } = await buy({ flightKey: "GA778-Y", ticket: "t-attack-2", scheduledDep: now() + 3 * DAY });
  const { attacker, fakeMint, fakePool, fakeVault } = await attackerPool();
  // Polis "dibayar" dengan token palsu, kuncian kolam asli tidak pernah dilepas.
  const victimFake = (await getOrCreateAssociatedTokenAccount(conn, attacker, fakeMint, buyer.publicKey)).address;
  await updateFlight("GA778-Y", 70, 1); // keeper asli: penerbangan memang telat
  const before = await poolState();
  await expectRejected(
    program.methods
      .settlePolicy()
      .accountsStrict({
        cranker: attacker.publicKey,
        pool: fakePool,
        usdcMint: fakeMint,
        flight: flightPda("GA778-Y"),
        policy,
        ownerUsdc: victimFake,
        vault: fakeVault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([attacker])
      .rpc(),
    ["WrongPool", "ConstraintSeeds"],
  );
  assert.equal((await program.account.policy.fetch(policy)).status, 0, "polis tetap aktif");
  // Jalur yang benar tetap jalan: santunan dari kolam ini ke pembeli.
  const bal = await balance(buyerUsdc);
  await settle(policy);
  assert.equal((await balance(buyerUsdc)) - bal, payout);
  assert.equal(before.locked - (await poolState()).locked, payout);
});

// ---- Pasar sekunder ----
const listingPda = (policy: PublicKey) => pda(Buffer.from("listing"), policy.toBuffer());
const ataOf = (owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true);

async function newTrader(usdc = 100) {
  const k = Keypair.generate();
  await conn.confirmTransaction(await conn.requestAirdrop(k.publicKey, 2 * LAMPORTS_PER_SOL), "confirmed");
  const ata = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, k.publicKey)).address;
  if (usdc > 0) await mintTo(conn, payer, mint, ata, payer, usdc * USDC);
  return k;
}

async function list(policy: PublicKey, price: number, expiresAt: number, seller: Keypair = buyer) {
  const p = await program.account.policy.fetch(policy);
  return program.methods
    .listPolicy(new BN(price), new BN(expiresAt))
    .accountsStrict({
      owner: seller.publicKey,
      pool,
      flight: p.flight,
      policy,
      listing: listingPda(policy),
      systemProgram: SystemProgram.programId,
    })
    .signers([seller])
    .rpc();
}

async function cancel(policy: PublicKey, caller: Keypair) {
  const [p, l] = await Promise.all([program.account.policy.fetch(policy), program.account.listing.fetch(listingPda(policy))]);
  return program.methods
    .cancelListing()
    .accountsStrict({ caller: caller.publicKey, seller: l.seller, flight: p.flight, policy, listing: listingPda(policy) })
    .signers([caller])
    .rpc();
}

async function buyListing(policy: PublicKey, who: Keypair, expectedPrice?: number, sellerUsdcOverride?: PublicKey) {
  const [p, l] = await Promise.all([program.account.policy.fetch(policy), program.account.listing.fetch(listingPda(policy))]);
  return program.methods
    .buyListing(new BN(expectedPrice ?? l.price.toNumber()))
    .accountsStrict({
      buyer: who.publicKey,
      seller: l.seller,
      pool,
      usdcMint: mint,
      flight: p.flight,
      policy,
      listing: listingPda(policy),
      buyerUsdc: ataOf(who.publicKey),
      sellerUsdc: sellerUsdcOverride ?? ataOf(l.seller),
      treasury,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers([who])
    .rpc();
}

test("pasar sekunder: cover dijual, uang ke penjual, 1% ke treasury, pemilik pindah, kolam tidak berubah", async () => {
  const trader = await newTrader();
  const dep = now() + 3 * DAY;
  const { policy, payout } = await buy({ flightKey: "SEC1-A", ticket: "s1", scheduledDep: dep });
  await list(policy, 8 * USDC, dep - DAY - 3600);
  const l = await program.account.listing.fetch(listingPda(policy));
  assert.ok(l.seller.equals(buyer.publicKey) && l.pool.equals(pool) && l.policy.equals(policy));

  const poolBefore = await poolState();
  const feesBefore = (await program.account.pool.fetch(pool)).feesTotal.toNumber();
  const [sellerBal, traderBal, treasuryBal] = await Promise.all([balance(buyerUsdc), balance(ataOf(trader.publicKey)), balance(treasury)]);
  await buyListing(policy, trader);
  assert.equal((await program.account.pool.fetch(pool)).feesTotal.toNumber() - feesBefore, 0.08 * USDC, "biaya jual-beli tercatat");
  assert.equal((await balance(buyerUsdc)) - sellerBal, 7.92 * USDC, "penjual menerima harga − 1%");
  assert.equal(traderBal - (await balance(ataOf(trader.publicKey))), 8 * USDC);
  assert.equal((await balance(treasury)) - treasuryBal, 0.08 * USDC);
  assert.ok((await program.account.policy.fetch(policy)).owner.equals(trader.publicKey));
  assert.equal(await program.account.listing.fetchNullable(listingPda(policy)), null, "listing ditutup");
  assert.deepEqual(await poolState(), poolBefore, "kolam tidak tersentuh");

  // Santunan ke pemilik baru, bukan ke penumpang asli.
  const before = await balance(buyerUsdc);
  await updateFlight("SEC1-A", 70, 1);
  await settle(policy);
  assert.equal((await balance(ataOf(trader.publicKey))) - (traderBal - 8 * USDC), payout);
  assert.equal(await balance(buyerUsdc), before);
});

test("pasar sekunder: pemilik baru bisa menjual lagi", async () => {
  const [b, c] = [await newTrader(), await newTrader()];
  const dep = now() + 3 * DAY;
  const { policy } = await buy({ flightKey: "SEC2-B", ticket: "s2", scheduledDep: dep });
  await list(policy, 5 * USDC, dep - DAY - 3600);
  await buyListing(policy, b);
  await expectError(list(policy, 6 * USDC, dep - DAY - 3600, buyer), "NotPolicyOwner");
  await list(policy, 6 * USDC, dep - DAY - 3600, b);
  await buyListing(policy, c);
  assert.ok((await program.account.policy.fetch(policy)).owner.equals(c.publicKey));
});

test("aturan listing: hanya pemilik, harga 0 < h < santunan, kedaluwarsa paling lambat 24 jam sebelum berangkat, satu per polis", async () => {
  const stranger = await newTrader(0);
  const dep = now() + 3 * DAY;
  const { policy, payout } = await buy({ flightKey: "SEC3-C", ticket: "s3", scheduledDep: dep });
  await expectError(list(policy, 5 * USDC, dep - DAY - 3600, stranger), "NotPolicyOwner");
  await expectError(list(policy, 0, dep - DAY - 3600), "InvalidPrice");
  await expectError(list(policy, payout, dep - DAY - 3600), "InvalidPrice");
  await expectError(list(policy, 5 * USDC, dep + 60), "InvalidListingExpiry");
  await expectError(list(policy, 5 * USDC, dep - 3600), "InvalidListingExpiry"); // di dalam 24 jam terakhir
  await expectError(list(policy, 5 * USDC, (await chainNow()) - 1), "InvalidListingExpiry");
  await list(policy, 5 * USDC, dep - DAY - 3600);
  await expectError(list(policy, 6 * USDC, dep - DAY - 3600), "already in use");
  // Penerbangan demo tidak punya batas waktu (jadwalnya dekat, hasilnya disimulasikan).
  const demo = await buy({ flightKey: "ZZ-SEC3", ticket: "s3-demo", scheduledDep: now() + 600, isDemo: true });
  await list(demo.policy, 5 * USDC, now() + 3600);
});

test("aturan beli listing: bukan milik sendiri, harga harus sama, belum kedaluwarsa, uang selalu ke penjual", async () => {
  const trader = await newTrader();
  const dep = now() + 3 * DAY;
  const { policy } = await buy({ flightKey: "SEC4-D", ticket: "s4", scheduledDep: dep });
  await list(policy, 5 * USDC, dep - DAY - 3600);
  await expectError(buyListing(policy, buyer), "CannotBuyOwn");
  await expectError(buyListing(policy, trader, 4 * USDC), "PriceChanged");
  // Pembeli tidak bisa mengarahkan bayaran ke token account-nya sendiri.
  await expectRejected(buyListing(policy, trader, undefined, ataOf(trader.publicKey)), ["ConstraintTokenOwner"]);
  // Orang lain tidak bisa membatalkan listing yang masih berlaku; penjual bisa.
  await expectError(cancel(policy, trader), "NotSeller");
  await cancel(policy, buyer);
  assert.equal(await program.account.listing.fetchNullable(listingPda(policy)), null);

  // Kedaluwarsa: tidak bisa dibeli, dan siapa pun boleh membersihkannya (sewa kembali ke penjual).
  // Pakai jam validator, bukan jam komputer: jam validator lokal bisa tertinggal 1–2 detik, sehingga simulasi
  // masih melihat listing berlaku dan transaksinya baru gagal saat dieksekusi (nama error-nya lalu hilang).
  const expiresAt = (await chainNow()) + 3;
  await list(policy, 5 * USDC, expiresAt);
  while ((await chainNow()) <= expiresAt) await sleep(400);
  await expectError(buyListing(policy, trader), "ListingExpired");
  const lamports = await conn.getBalance(buyer.publicKey);
  await cancel(policy, trader);
  assert.ok((await conn.getBalance(buyer.publicKey)) > lamports, "sewa listing kembali ke penjual");
});

test("perdagangan tutup begitu ada delay tercatat, telat >= 60 menit, atau selesai", async () => {
  const trader = await newTrader();
  const dep = now() + 3 * DAY;
  const a = await buy({ flightKey: "SEC5-E", ticket: "s5a", scheduledDep: dep });
  const b = await buy({ flightKey: "SEC5-E", ticket: "s5b", scheduledDep: dep });
  await list(a.policy, 5 * USDC, dep - DAY - 3600);
  // Telat 30 menit belum mencairkan apa pun, tapi kabarnya sudah timpang: listing lama tidak boleh disambar.
  await updateFlight("SEC5-E", 30, 1);
  await expectError(buyListing(a.policy, trader), "TradingClosed");
  await expectError(list(b.policy, 9 * USDC, dep - DAY - 3600), "TradingClosed");
  await updateFlight("SEC5-E", 0, 0); // delay dicabut: buka lagi
  await list(b.policy, 9 * USDC, dep - DAY - 3600);
  await updateFlight("SEC5-E", 75, 1); // lewat ambang: hasilnya sudah pasti
  await expectError(buyListing(a.policy, trader), "TradingClosed");
  // Listing basi: boleh dibersihkan siapa pun, dan tidak bisa dipasang lagi.
  await cancel(a.policy, trader);
  await cancel(b.policy, trader);
  await expectError(list(a.policy, 5 * USDC, dep - DAY - 3600), "TradingClosed");
  assert.ok((await program.account.policy.fetch(a.policy)).owner.equals(buyer.publicKey), "tetap milik penjual");
});

test("perdagangan tutup 24 jam sebelum berangkat, sama dengan batas beli polis baru", async () => {
  const trader = await newTrader();
  // Jadwal tepat di luar batas 24 jam menurut jam validator, lalu ditunggu sampai batasnya lewat.
  const dep = (await chainNow()) + DAY + 15;
  const a = await buy({ flightKey: "SEC7-G", ticket: "s7a", scheduledDep: dep });
  const b = await buy({ flightKey: "SEC7-G", ticket: "s7b", scheduledDep: dep });
  await list(a.policy, 5 * USDC, dep - DAY);
  while ((await chainNow()) <= dep - DAY) await sleep(400);
  await expectError(buyListing(a.policy, trader), "TradingClosed");
  await expectError(list(b.policy, 5 * USDC, dep - 60), "TradingClosed");
  // Listing basi: boleh dibersihkan siapa pun.
  await cancel(a.policy, trader);
  assert.ok((await program.account.policy.fetch(a.policy)).owner.equals(buyer.publicKey), "tetap milik penjual");
});

test("polis yang sudah dicairkan tidak bisa dijual; kolam dijeda menghentikan jual-beli", async () => {
  const trader = await newTrader();
  const dep = now() + 3 * DAY;
  const { policy } = await buy({ flightKey: "ZZ-SEC6", ticket: "s6", scheduledDep: now() + 900, isDemo: true });
  await list(policy, 5 * USDC, now() + 3600);
  await updateFlight("ZZ-SEC6", 0, 3); // batal setelah dibeli: cair penuh
  await settle(policy);
  await expectError(buyListing(policy, trader), "PolicyNotActive");
  await cancel(policy, trader);
  await expectError(list(policy, 5 * USDC, now() + 3600), "PolicyNotActive");

  const other = await buy({ flightKey: "SEC6-F", ticket: "s6b", scheduledDep: dep });
  await list(other.policy, 5 * USDC, dep - DAY - 3600);
  const setPaused = (paused: boolean) =>
    program.methods.updateConfig({ ...nullConfig(), paused }).accountsStrict({ authority: payer.publicKey, pool }).rpc();
  await setPaused(true);
  try {
    await expectError(buyListing(other.policy, trader), "Paused");
  } finally {
    await setPaused(false);
  }
  await buyListing(other.policy, trader);
});

// ---- Santunan dalam token pilihan (settle_policy_in_token) ----
let tokenMint: PublicKey; // token pilihan uji (mis. BONK, 5 desimal)

async function settleInToken(policy: PublicKey, amountOut: number, o: { signer?: Keypair; tokenMint?: PublicKey } = {}) {
  const p = await program.account.policy.fetch(policy);
  const signer = o.signer ?? keeper;
  const tm: PublicKey = o.tokenMint ?? p.payoutMint;
  return program.methods
    .settlePolicyInToken(new BN(amountOut))
    .accountsStrict({
      keeper: signer.publicKey,
      pool,
      usdcMint: mint,
      flight: p.flight,
      policy,
      payoutMint: tm,
      keeperUsdc: getAssociatedTokenAddressSync(mint, signer.publicKey),
      keeperPayout: getAssociatedTokenAddressSync(tm, signer.publicKey),
      ownerPayout: getAssociatedTokenAddressSync(tm, p.owner, true),
      vault,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers([signer])
    .rpc();
}

test("santunan dalam token: USDC ke keeper, token pilihan ke pemilik, pembukuan kolam sama", async () => {
  tokenMint = await createMint(conn, payer, payer.publicKey, null, 5);
  const keeperUsdc = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, keeper.publicKey)).address;
  const keeperTok = (await getOrCreateAssociatedTokenAccount(conn, payer, tokenMint, keeper.publicKey)).address;
  const ownerTok = (await getOrCreateAssociatedTokenAccount(conn, payer, tokenMint, buyer.publicKey)).address;
  await mintTo(conn, payer, tokenMint, keeperTok, payer, 10_000_000_000);

  const { policy, payout, premium } = await buy({ flightKey: "TOK1-A", ticket: "k1", scheduledDep: now() + 3 * DAY, payoutMint: tokenMint });
  assert.ok((await program.account.policy.fetch(policy)).payoutMint.equals(tokenMint));
  await expectError(settleInToken(policy, 1_000), "NothingToSettle");

  await updateFlight("TOK1-A", 70, 1);
  // Selama jendela keeper, orang lain tidak bisa mencairkannya dalam USDC.
  await expectError(settle(policy), "TokenPayoutPending");
  // Hanya keeper pool ini yang boleh menjadi meja tukar.
  const mallory = await newTrader(0);
  await getOrCreateAssociatedTokenAccount(conn, payer, tokenMint, mallory.publicKey);
  await expectError(settleInToken(policy, 1, { signer: mallory }), "NotKeeper");
  await expectError(settleInToken(policy, 0), "InvalidTokenPayout");

  const before = await poolState();
  const [kU, oT, oU] = await Promise.all([balance(keeperUsdc), balance(ownerTok), balance(buyerUsdc)]);
  await settleInToken(policy, 123_456_789);
  const after = await poolState();
  assert.equal((await balance(keeperUsdc)) - kU, payout, "santunan USDC ke meja tukar");
  assert.equal((await balance(ownerTok)) - oT, 123_456_789, "pemilik menerima token pilihan");
  assert.equal(await balance(buyerUsdc), oU, "pemilik tidak menerima USDC");
  assert.equal(before.locked - after.locked, payout);
  assert.equal(before.totalAssets - after.totalAssets, payout);
  assert.equal(before.unearned - after.unearned, premium * 0.9);
  assert.equal(after.payoutsTotal - before.payoutsTotal, payout);
  assert.equal((await program.account.policy.fetch(policy)).status, 1);
  await expectError(settleInToken(policy, 1), "PolicyNotActive");
  await expectError(settle(policy), "PolicyNotActive");
});

test("santunan dalam token: polis USDC ditolak; keeper boleh mencairkan polis token dalam USDC", async () => {
  const dep = now() + 3 * DAY;
  const a = await buy({ flightKey: "TOK2-B", ticket: "k2", scheduledDep: dep });
  const b = await buy({ flightKey: "TOK2-B", ticket: "k3", scheduledDep: dep, payoutMint: tokenMint });
  await updateFlight("TOK2-B", 0, 3); // batal setelah polis dibeli: cair penuh
  await expectRejected(settleInToken(a.policy, 1_000, { tokenMint: mint }), ["InvalidTokenPayout", "ConstraintDuplicateMutableAccount"]);
  // Jalur cadangan: keeper (mis. harga token tidak tersedia) mencairkan dalam USDC tanpa menunggu.
  const bal = await balance(buyerUsdc);
  await settle(b.policy, keeper);
  assert.equal((await balance(buyerUsdc)) - bal, b.payout);
  await settle(a.policy);
  assert.equal((await balance(buyerUsdc)) - bal, b.payout + a.payout);
});

test("santunan dalam token: tidak bisa untuk polis yang tidak cair", async () => {
  const { policy } = await buy({ flightKey: "TOK3-C", ticket: "k4", scheduledDep: now() + 3 * DAY, payoutMint: tokenMint });
  await updateFlight("TOK3-C", 10, 2); // berangkat, telat 10 menit: tutup tanpa santunan
  await expectError(settleInToken(policy, 1_000), "NotAPayout");
  await settle(policy); // siapa pun boleh menutupnya
  assert.equal((await program.account.policy.fetch(policy)).status, 2);
});

function nullConfig() {
  return {
    newAuthority: null,
    quoteSigner: null,
    keeper: null,
    feeBps: null,
    maxPayoutPerPolicy: null,
    maxPolicyBpsOfFree: null,
    maxFlightBpsOfPool: null,
    minMultiplierBps: null,
    maxMultiplierBps: null,
    withdrawCooldown: null,
    demoEnabled: null,
    paused: null,
  };
}
