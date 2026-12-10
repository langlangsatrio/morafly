import { AnchorProvider, BN, EventParser, Program, type Idl } from "@coral-xyz/anchor";
import {
  ComputeBudgetProgram,
  Ed25519Program,
  Keypair,
  Transaction,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
  type AddressLookupTableAccount,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import bs58 from "bs58";
import idlJson from "@/idl/mora.json";
import { config, deskMode } from "../config";
import { freshToken } from "../coingecko";
import { deskKeypair, deskMintIx, fromBaseUnits, tokenUnitsForUsd } from "../desk";
import { realMintFor, testSymbol, testTokenFor } from "../testTokens";
import { db } from "../db";
import { flightKeyHash } from "../flightKey";
import type { FlightStatus } from "../flights/types";
import { quoteSignerPublicKey } from "../quote";
import { settleDecision, tradingOpen, type FlightState } from "./rules";
import { connection, keeperKeypair, pdas, programId } from "../solana";
import { explainTxError } from "../txErrors";
import {
  FlightUpdate,
  FlightView,
  Ledger,
  LedgerError,
  ListingView,
  LpSummary,
  LpView,
  PolicyStatus,
  PolicyView,
  PoolView,
  SettleOutcome,
} from "./types";

// Ledger on-chain: membaca akun program Anchor (program/) dan merakit transaksi.
// Layout akun mengikuti src/idl/mora.json (disalin oleh program/build.sh).

const STATUS: FlightStatus[] = ["scheduled", "delayed", "departed", "cancelled", "void"];
const POLICY_STATUS: PolicyStatus[] = ["active", "paid", "closed", "refunded"];
const POLICY_STATUS_OFFSET = 8 + 32 + 32 + 32 + 8 + 8 + 32 + 8; // setelah created_at
const POLICY_POOL_OFFSET = POLICY_STATUS_OFFSET + 1 + 8 + 1 + 8; // setelah net_premium
// Ukuran akun Policy versi sekarang (dengan pool). Akun versi lama (tanpa field pool) dilewati.
const POLICY_SIZE = POLICY_POOL_OFFSET + 32;
type MemcmpFilter = { memcmp: { offset: number; bytes: string } };
// Hanya polis milik pool kita: siapa pun bisa membuat pool lain di program yang sama.
// RPC membatasi 4 filter dan Anchor menambah satu (discriminator), jadi maksimal satu filter tambahan di sini.
const policyFilter = (f?: MemcmpFilter) => [
  { dataSize: POLICY_SIZE },
  { memcmp: { offset: POLICY_POOL_OFFSET, bytes: pdas.pool().toBase58() } },
  ...(f ? [f] : []),
];
// Filter flight sudah menyiratkan pool (PDA flight memakai seed pool), jadi filter pool tidak perlu.
const policyFilterByFlight = (flight: PublicKey, f: MemcmpFilter) => [
  { dataSize: POLICY_SIZE },
  { memcmp: { offset: 8 + 32, bytes: flight.toBase58() } },
  f,
];

/* eslint-disable @typescript-eslint/no-explicit-any */
// Wallet Anchor dari keypair keeper (NodeWallet tidak diekspor di build ESM Anchor).
function keypairWallet(kp: Keypair) {
  const sign = <T extends Transaction | VersionedTransaction>(tx: T): T => {
    if (tx instanceof VersionedTransaction) tx.sign([kp]);
    else tx.partialSign(kp);
    return tx;
  };
  return {
    publicKey: kp.publicKey,
    payer: kp,
    signTransaction: async <T extends Transaction | VersionedTransaction>(tx: T) => sign(tx),
    signAllTransactions: async <T extends Transaction | VersionedTransaction>(txs: T[]) => txs.map(sign),
  };
}

function program() {
  const conn = connection();
  const provider = new AnchorProvider(conn, keypairWallet(keeperKeypair()), { commitment: "confirmed" });
  return new Program({ ...(idlJson as Idl), address: programId().toBase58() } as Idl, provider) as Program<Idl> & {
    account: Record<string, any>;
  };
}

const num = (v: BN | number) => (typeof v === "number" ? v : v.toNumber());

// Kirim transaksi keeper dan tunggu sampai terkonfirmasi.
// Bukan .rpc() milik Anchor: untuk transaksi yang lolos simulasi lalu gagal saat dieksekusi, Anchor 0.32.1 membuat
// SendTransactionError dengan tanda tangan lama, sehingga pesannya jadi "Unknown action 'undefined'" tanpa log
// dan tanpa nama error. Di sini log transaksinya diambil, supaya log keeper menyebut penyebabnya.
async function sendAsKeeper(builder: { transaction(): Promise<Transaction> }, extraSigners: Keypair[] = []): Promise<string> {
  const conn = connection();
  const keeper = keeperKeypair();
  const tx = await builder.transaction();
  const latest = await conn.getLatestBlockhash("confirmed");
  tx.feePayer = keeper.publicKey;
  tx.recentBlockhash = latest.blockhash;
  tx.sign(keeper, ...extraSigners);
  // Gagal di simulasi: web3.js sudah menyertakan log program di pesannya.
  const sig = await conn.sendRawTransaction(tx.serialize(), { preflightCommitment: "confirmed" });
  const res = await conn.confirmTransaction({ signature: sig, ...latest }, "confirmed");
  if (res.value.err) {
    const detail = await conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }).catch(() => null);
    throw new Error(`${explainTxError(detail?.meta?.logMessages ?? [], JSON.stringify(res.value.err))} (tx ${sig})`);
  }
  return sig;
}

// Semua event program di log satu transaksi. Nama event huruf kecil (IDL bisa dikonversi ke camelCase oleh Program).
export function programEvents(logs: string[]): { name: string; data: Record<string, any> }[] {
  return [...new EventParser(programId(), program().coder).parseLogs(logs)].map((ev) => ({ name: ev.name.toLowerCase(), data: ev.data }));
}

// id polis (ticket_hash hex) dan pool-nya untuk alamat akun Policy, dalam satu panggilan RPC. Akun yang tidak ada dilewati.
export async function policyIdsByAddress(addresses: PublicKey[]) {
  const out = new Map<string, { id: string; pool: string }>();
  if (!addresses.length) return out;
  const accs = await program().account.policy.fetchMultiple(addresses);
  accs.forEach((a: any, i: number) => {
    if (a) out.set(addresses[i].toBase58(), { id: Buffer.from(a.ticketHash).toString("hex"), pool: a.pool.toBase58() });
  });
  return out;
}

// Event pasar sekunder di log satu transaksi: listing baru (PolicyListed) dan cover yang terjual (PolicyTransferred).
// Nama event dibandingkan tanpa huruf besar karena IDL bisa dikonversi ke camelCase oleh Program.
export async function marketEventsFromLogs(logs: string[]) {
  const out: { kind: "listed" | "sold"; policy: PolicyView; price: number }[] = [];
  for (const ev of new EventParser(programId(), program().coder).parseLogs(logs)) {
    const name = ev.name.toLowerCase();
    const kind = name === "policylisted" ? "listed" : name === "policytransferred" ? "sold" : null;
    if (!kind) continue;
    const a = await program().account.policy.fetchNullable(ev.data.policy as PublicKey);
    if (a) out.push({ kind, policy: await policyView(a), price: num(ev.data.price as BN) });
  }
  return out;
}
const iso = (sec: BN | number) => (num(sec) ? new Date(num(sec) * 1000).toISOString() : null);
const usdcMint = () => new PublicKey(config.usdcMint);
const usdcAta = (owner: PublicKey) => getAssociatedTokenAddressSync(usdcMint(), owner, true);
const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const SYSTEM_PROGRAM = new PublicKey("11111111111111111111111111111111");
const IX_SYSVAR = new PublicKey("Sysvar1nstructions1111111111111111111111111");

function flightState(f: FlightView): FlightState {
  return {
    scheduledDep: new Date(f.scheduledDep),
    delayMinutes: f.delayMinutes,
    status: f.status,
    triggered: f.triggered,
    cancelledAt: f.cancelledAt ? new Date(f.cancelledAt) : null,
    isFinal: f.isFinal,
    totalLocked: f.totalLocked,
    isDemo: f.isDemo,
  };
}

// Akun Flight hanya menyimpan sha256(flight_key), jadi flight_key dicari dari data server: tiket yang
// diverifikasi, penerbangan uji, dan cache pencarian. Kalau tidak ketemu, alamat akun yang dipakai.
async function knownFlightKeys() {
  const [t, tf, fc] = await Promise.all([
    db.ticket.findMany({ select: { flightKey: true }, distinct: ["flightKey"] }),
    db.testFlight.findMany({ select: { flightKey: true } }),
    db.flightCache.findMany({ select: { flightKey: true } }),
  ]);
  return [...new Set([...t, ...tf, ...fc].map((x) => x.flightKey))];
}
async function resolveFlightKeys(flightPdas: PublicKey[]) {
  const wanted = new Set(flightPdas.map((p) => p.toBase58()));
  const out = new Map<string, string>();
  if (!wanted.size) return out;
  for (const k of await knownFlightKeys()) {
    const a = pdas.flight(k).toBase58();
    if (wanted.has(a)) out.set(a, k);
  }
  return out;
}
async function flightKeyFor(flightPda: PublicKey, fallback?: string) {
  if (fallback) return fallback;
  return (await resolveFlightKeys([flightPda])).get(flightPda.toBase58()) ?? flightPda.toBase58();
}

// getPool dipanggil beberapa kali per request (/api/pool, getLp, listLps) dan menjalankan getProgramAccounts.
// Simpan sebentar; dibuang setiap kali server sendiri mengirim transaksi (lihat invalidatePoolCache).
const POOL_CACHE_MS = 3_000;
let poolCache: { at: number; value: Promise<PoolView> } | null = null;
export function invalidatePoolCache() {
  poolCache = null;
  activePoliciesCache = null;
}

// Semua polis aktif (getProgramAccounts, panggilan RPC termahal). Dipakai getPool dan activeFlights dalam
// satu quote, jadi disimpan sebentar dan dibagi; dibuang bersama cache pool saat server mengirim transaksi.
const ACTIVE_POLICIES_CACHE_MS = 5_000;
let activePoliciesCache: { at: number; value: Promise<any[]> } | null = null;
function activePolicyRows(): Promise<any[]> {
  if (activePoliciesCache && Date.now() - activePoliciesCache.at < ACTIVE_POLICIES_CACHE_MS) return activePoliciesCache.value;
  const value = program().account.policy.all(policyFilter({ memcmp: { offset: POLICY_STATUS_OFFSET, bytes: bs58.encode([0]) } })) as Promise<any[]>;
  const entry = { at: Date.now(), value };
  activePoliciesCache = entry;
  value.catch(() => {
    if (activePoliciesCache === entry) activePoliciesCache = null;
  });
  return value;
}

function flightView(flightKey: string, a: any): FlightView {
  return {
    flightKey,
    scheduledDep: iso(a.scheduledDep)!,
    delayMinutes: a.delayMinutes,
    status: STATUS[a.status] ?? "scheduled",
    triggered: a.triggered,
    cancelledAt: iso(a.cancelledAt),
    isFinal: a.isFinal,
    totalLocked: num(a.totalLocked),
    isDemo: a.isDemo,
    lastUpdate: iso(a.lastUpdate) ?? new Date(0).toISOString(),
  };
}

async function policyView(a: any): Promise<PolicyView> {
  const id = Buffer.from(a.ticketHash).toString("hex");
  const ticket = await db.ticket.findUnique({ where: { ticketHash: id } });
  return {
    id,
    owner: a.owner.toBase58(),
    flightKey: await flightKeyFor(a.flight, ticket?.flightKey),
    premium: num(a.premium),
    payout: num(a.payout),
    payoutMint: a.payoutMint.toBase58(),
    status: POLICY_STATUS[a.status] ?? "active",
    netPremium: num(a.netPremium),
    createdAt: iso(a.createdAt)!,
    settledAt: iso(a.settledAt),
  };
}

// Listing (pasar sekunder): policy @8, seller @40, pool @72.
const LISTING_POOL_OFFSET = 8 + 32 + 32;

function listingView(policyId: string, l: any, policy: PolicyView | null, flight: FlightView | null, now = new Date()): ListingView {
  const seller = l.seller.toBase58();
  const expiresAt = iso(l.expiresAt)!;
  const live =
    !!policy &&
    !!flight &&
    policy.status === "active" &&
    policy.owner === seller &&
    now <= new Date(expiresAt) &&
    tradingOpen({ ...flight, scheduledDep: new Date(flight.scheduledDep) }, now);
  return { policyId, seller, price: num(l.price), expiresAt, createdAt: iso(l.createdAt)!, live };
}

async function unsignedTx(payer: PublicKey, ixs: TransactionInstruction[]) {
  const { blockhash } = await connection().getLatestBlockhash();
  const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message();
  return Buffer.from(new VersionedTransaction(msg).serialize()).toString("base64");
}

// Santunan dalam token tiruan (meja tukar demo): jumlah dari harga CoinGecko token aslinya saat cair.
// null = bayar USDC (bukan mode meja, token tidak dikenal, atau harga tidak tersedia/tidak lolos saringan).
async function tokenPayout(p: PolicyView) {
  if (!deskMode()) return null;
  const real = realMintFor(p.payoutMint);
  const tt = real ? testTokenFor(real) : null;
  if (!real || !tt) return null;
  const t = await freshToken(real).catch(() => null);
  if (!t?.eligible || !(t.priceUsd > 0)) return null;
  const amount = tokenUnitsForUsd(p.payout, t.priceUsd, tt.decimals, "down");
  if (amount <= BigInt(0)) return null;
  return { mint: new PublicKey(tt.mint), symbol: tt.symbol, decimals: tt.decimals, amount, priceUsd: t.priceUsd };
}

// Isi akun Pool + jumlah polis aktif milik pool ini.
async function fetchPool(): Promise<PoolView> {
  const p = await program().account.pool.fetch(pdas.pool());
  const totalAssets = num(p.totalAssets);
  const totalShares = num(p.totalShares);
  const unearned = num(p.unearned);
  const nav = Math.max(0, totalAssets - unearned);
  const active = await activePolicyRows();
  return {
    totalAssets,
    locked: num(p.locked),
    free: totalAssets - num(p.locked),
    totalShares,
    unearned,
    nav,
    sharePrice: totalShares ? nav / totalShares : 1,
    feesTotal: num(p.feesTotal),
    premiumsTotal: num(p.premiumsTotal),
    payoutsTotal: num(p.payoutsTotal),
    createdAt: iso(p.createdAt),
    activePolicies: active.length,
  };
}

export const chainLedger: Ledger & {
  buildCreatePolicyTx(opts: {
    quoteMessage: Buffer;
    quoteSignature: Buffer;
    buyer: PublicKey;
    flightKey: string;
    ticketHash: string;
    scheduledDep: number;
    multiplierBps: number;
    premium: number;
    payout: number;
    payoutMint: string;
    isDemo: boolean;
    expiresAt: number;
    swap?: { instructions: TransactionInstruction[]; lookupTables: AddressLookupTableAccount[] };
    onInstructions?: (ixs: TransactionInstruction[]) => Promise<void>;
  }): Promise<string>;
  buildLpTx(action: "deposit" | "request_withdraw" | "withdraw", owner: PublicKey, amount: number): Promise<string>;
  getListing(policyId: string, policy?: PolicyView | null, flight?: FlightView | null): Promise<ListingView | null>;
  listListings(): Promise<{ listing: ListingView; policy: PolicyView; flight: FlightView | null }[]>;
  buildListTx(owner: PublicKey, policyId: string, price: number, expiresAt: number): Promise<string>;
  buildCancelListingTx(caller: PublicKey, policyId: string): Promise<string>;
  buildBuyListingTx(
    buyer: PublicKey,
    policyId: string,
    expectedPrice: number,
    pay?: { instructions: TransactionInstruction[]; approve: (ixs: TransactionInstruction[]) => Promise<void> },
  ): Promise<string>;
} = {
  mode: "chain",

  async getPool(): Promise<PoolView> {
    if (poolCache && Date.now() - poolCache.at < POOL_CACHE_MS) return poolCache.value;
    const value = fetchPool();
    poolCache = { at: Date.now(), value };
    value.catch(() => (poolCache = null));
    return value;
  },

  async listLps(limit = 10) {
    const pool = pdas.pool();
    // LpPosition: owner @8, pool @40.
    const [rows, p] = await Promise.all([
      program().account.lpPosition.all([{ memcmp: { offset: 8 + 32, bytes: pool.toBase58() } }]),
      this.getPool(),
    ]);
    const all = (rows as any[])
      .map((r) => ({ owner: r.account.owner.toBase58(), shares: num(r.account.shares), pending: num(r.account.pendingShares) }))
      .filter((r) => r.shares > 0)
      .sort((a, b) => b.shares - a.shares);
    const lps: LpSummary[] = all.slice(0, limit).map((r) => ({
      owner: r.owner,
      shares: r.shares,
      value: p.totalShares ? Math.floor((r.shares * p.nav) / p.totalShares) : 0,
      pct: p.totalShares ? r.shares / p.totalShares : 0,
      withdrawing: r.pending > 0,
    }));
    return { lps, count: all.length };
  },

  async getLp(owner): Promise<LpView | null> {
    const pool = pdas.pool();
    const lp = await program().account.lpPosition.fetchNullable(pdas.lp(pool, new PublicKey(owner)));
    if (!lp) return null;
    const p = await this.getPool();
    const shares = num(lp.shares);
    return {
      owner,
      shares,
      value: p.totalShares ? Math.floor((shares * p.nav) / p.totalShares) : 0,
      pendingShares: num(lp.pendingShares),
      unlockAt: iso(lp.unlockAt),
    };
  },

  async getFlight(flightKey) {
    const a = await program().account.flight.fetchNullable(pdas.flight(flightKey));
    return a ? flightView(flightKey, a) : null;
  },

  async getPolicy(id) {
    const a = await program().account.policy.fetchNullable(pdas.policy(id));
    return a ? policyView(a) : null;
  },

  async listPolicies(owner) {
    const rows = await program().account.policy.all(policyFilter({ memcmp: { offset: 8, bytes: owner } }));
    const views = await Promise.all(rows.map((r: any) => policyView(r.account)));
    return views.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async activeFlights() {
    const rows = await activePolicyRows();
    const flightPdas = [...new Map(rows.map((r) => [r.account.flight.toBase58(), r.account.flight as PublicKey])).values()];
    const resolved = await resolveFlightKeys(flightPdas);
    for (const f of flightPdas) {
      if (resolved.has(f.toBase58())) continue;
      // Polis aktif yang penerbangannya tidak dikenal server (mis. DB direset): jangan diam-diam dilewati.
      const flightKey = `account:${f.toBase58()}`;
      if (!(await db.flightReview.findFirst({ where: { flightKey, resolved: false } }))) {
        await db.flightReview.create({ data: { flightKey, note: "Active policies on a flight account the server cannot map to a flight number." } });
      }
    }
    // Penerbangan final tetap ikut kalau masih ada polis aktif (mis. settle gagal karena RPC setelah
    // update_flight berhasil): keeper akan mencoba settle lagi di putaran berikutnya.
    const flights = await Promise.all([...resolved.values()].map((k) => this.getFlight(k)));
    return flights.filter((f): f is FlightView => !!f);
  },

  async activePolicyIds(flightKey) {
    const flight = pdas.flight(flightKey);
    const rows = await program().account.policy.all(
      policyFilterByFlight(flight, { memcmp: { offset: POLICY_STATUS_OFFSET, bytes: bs58.encode([0]) } }),
    );
    return (rows as any[]).map((r) => Buffer.from(r.account.ticketHash).toString("hex"));
  },

  async updateFlight(u: FlightUpdate) {
    invalidatePoolCache();
    const keeper = keeperKeypair();
    return sendAsKeeper(
      program()
        .methods.updateFlight(u.delayMinutes, STATUS.indexOf(u.status), new BN(u.cancelledAt ? Math.floor(u.cancelledAt.getTime() / 1000) : 0))
        .accountsStrict({ keeper: keeper.publicKey, pool: pdas.pool(), flight: pdas.flight(u.flightKey) }),
    );
  },

  async settlePolicy(id): Promise<SettleOutcome> {
    const before = await this.getPolicy(id);
    if (!before || before.status !== "active") return { outcome: "noop", amount: 0, tx: null };
    // Cek dulu dengan aturan yang sama dengan program, supaya tidak mengirim transaksi yang pasti gagal.
    const flight = await this.getFlight(before.flightKey);
    const decision = flight ? settleDecision(flightState(flight), new Date(before.createdAt), new Date()) : "wait";
    if (decision === "wait") return { outcome: "noop", amount: 0, tx: null };
    invalidatePoolCache();
    const keeper = keeperKeypair();
    const owner = new PublicKey(before.owner);
    const pool = pdas.pool();
    // Cair dalam token pilihan: harga diambil sekarang. Kalau harga tidak tersedia, keeper membayar USDC
    // lewat settle_policy (program mengizinkan keeper tanpa menunggu).
    const token = decision === "pay" && before.payoutMint !== config.usdcMint ? await tokenPayout(before) : null;
    const sig = token
      ? await sendAsKeeper(
          program()
            .methods.settlePolicyInToken(new BN(token.amount.toString()))
            .accountsStrict({
              keeper: keeper.publicKey,
              pool,
              usdcMint: usdcMint(),
              flight: pdas.flight(before.flightKey),
              policy: pdas.policy(id),
              payoutMint: token.mint,
              keeperUsdc: usdcAta(keeper.publicKey),
              keeperPayout: getAssociatedTokenAddressSync(token.mint, keeper.publicKey, true),
              ownerPayout: getAssociatedTokenAddressSync(token.mint, owner, true),
              vault: pdas.vault(pool),
              tokenProgram: TOKEN_PROGRAM,
            })
            .preInstructions([
              createAssociatedTokenAccountIdempotentInstruction(keeper.publicKey, usdcAta(keeper.publicKey), keeper.publicKey, usdcMint()),
              createAssociatedTokenAccountIdempotentInstruction(
                keeper.publicKey,
                getAssociatedTokenAddressSync(token.mint, keeper.publicKey, true),
                keeper.publicKey,
                token.mint,
              ),
              createAssociatedTokenAccountIdempotentInstruction(
                keeper.publicKey,
                getAssociatedTokenAddressSync(token.mint, owner, true),
                owner,
                token.mint,
              ),
              // Meja tukar demo mencetak token tiruan senilai santunan ke keeper, lalu keeper mengantarnya.
              deskMintIx(token.mint, getAssociatedTokenAddressSync(token.mint, keeper.publicKey, true), token.amount),
            ]),
          [deskKeypair()],
        )
      : await sendAsKeeper(
      program()
      .methods.settlePolicy()
      .accountsStrict({
        cranker: keeper.publicKey,
        pool,
        usdcMint: usdcMint(),
        flight: pdas.flight(before.flightKey),
        policy: pdas.policy(id),
        ownerUsdc: usdcAta(owner),
        vault: pdas.vault(pool),
        tokenProgram: TOKEN_PROGRAM,
      })
      .preInstructions([createAssociatedTokenAccountIdempotentInstruction(keeper.publicKey, usdcAta(owner), owner, usdcMint())]),
    );
    const after = await this.getPolicy(id);
    if (!after || after.status === "active") return { outcome: "noop", amount: 0, tx: sig };
    const outcome = after.status === "paid" ? "paid" : after.status === "refunded" ? "refunded" : "closed";
    const amount = outcome === "paid" ? before.payout : outcome === "refunded" ? before.netPremium : 0;
    await db.payoutLog.create({
      data: {
        policyId: id,
        flightKey: before.flightKey,
        kind: outcome,
        amount: BigInt(amount),
        tx: sig,
        payoutSymbol: token ? testSymbol(token.symbol) : "USDC",
        tokenAmount: token ? fromBaseUnits(token.amount, token.decimals) : null,
        priceUsd: token?.priceUsd ?? null,
      },
    });
    return { outcome, amount, tx: sig };
  },

  // Satu transaksi: [compute budget] [tukar Jupiter] [Ed25519 quote] [create_policy].
  async buildCreatePolicyTx(o) {
    const conn = connection();
    const pool = pdas.pool();
    const poolAcc = await program().account.pool.fetch(pool);
    // Meja tukar: tanpa compute budget supaya muat 1232 byte. Batas bawaan sudah 200k CU per instruksi
    // (6 instruksi = 1,2 juta CU), jauh di atas kebutuhan Ed25519 + create_policy.
    const ixs: TransactionInstruction[] = o.onInstructions ? [] : [ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 })];
    if (o.swap) ixs.push(...o.swap.instructions);
    else ixs.push(createAssociatedTokenAccountIdempotentInstruction(o.buyer, usdcAta(o.buyer), o.buyer, usdcMint()));
    ixs.push(
      Ed25519Program.createInstructionWithPublicKey({
        publicKey: quoteSignerPublicKey().toBytes(),
        message: o.quoteMessage,
        signature: o.quoteSignature,
      }),
    );
    ixs.push(
      await program()
        .methods.createPolicy({
          flightKeyHash: [...flightKeyHash(o.flightKey)],
          ticketHash: [...Buffer.from(o.ticketHash, "hex")],
          scheduledDep: new BN(o.scheduledDep),
          multiplierBps: o.multiplierBps,
          premium: new BN(o.premium),
          payout: new BN(o.payout),
          payoutMint: new PublicKey(o.payoutMint),
          isDemo: o.isDemo,
          expiresAt: new BN(o.expiresAt),
        })
        .accountsStrict({
          buyer: o.buyer,
          pool,
          usdcMint: usdcMint(),
          flight: pdas.flight(o.flightKey),
          policy: pdas.policy(o.ticketHash),
          buyerUsdc: usdcAta(o.buyer),
          vault: pdas.vault(pool),
          treasury: poolAcc.treasury,
          instructionsSysvar: IX_SYSVAR,
          tokenProgram: TOKEN_PROGRAM,
          systemProgram: SYSTEM_PROGRAM,
        })
        .instruction(),
    );
    const { blockhash } = await conn.getLatestBlockhash();
    const msg = new TransactionMessage({ payerKey: o.buyer, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message(
      o.swap?.lookupTables ?? [],
    );
    const tx = new VersionedTransaction(msg);
    const size = tx.serialize().length;
    if (size > 1232) {
      throw new LedgerError(`Transaction too large (${size} bytes); split it into a swap and then create_policy.`);
    }
    await o.onInstructions?.(ixs);
    return Buffer.from(tx.serialize()).toString("base64");
  },

  async pendingWithdrawals() {
    const pool = pdas.pool();
    // LpPosition: owner @8, pool @40.
    const rows = (await program().account.lpPosition.all([{ memcmp: { offset: 8 + 32, bytes: pool.toBase58() } }])) as any[];
    return rows
      .filter((r) => num(r.account.pendingShares) > 0)
      .map((r) => ({ owner: r.account.owner.toBase58(), shares: num(r.account.pendingShares), unlockAt: iso(r.account.unlockAt) ?? new Date(0).toISOString() }));
  },

  // Keeper mengeksekusi penarikan LP pada putarannya sendiri; uang selalu ke token account pemilik.
  async keeperWithdraw(ownerB58) {
    invalidatePoolCache();
    const keeper = keeperKeypair();
    const owner = new PublicKey(ownerB58);
    const pool = pdas.pool();
    const before = await fetchPool();
    const lp = await program().account.lpPosition.fetch(pdas.lp(pool, owner));
    const amount = before.totalShares ? Math.floor((num(lp.pendingShares) * before.nav) / before.totalShares) : 0;
    const tx = await sendAsKeeper(
      program()
      .methods.withdrawLp()
      .accountsStrict({
        caller: keeper.publicKey,
        owner,
        pool,
        lpPosition: pdas.lp(pool, owner),
        usdcMint: usdcMint(),
        ownerUsdc: usdcAta(owner),
        vault: pdas.vault(pool),
        tokenProgram: TOKEN_PROGRAM,
      })
      .preInstructions([createAssociatedTokenAccountIdempotentInstruction(keeper.publicKey, usdcAta(owner), owner, usdcMint())]),
    );
    invalidatePoolCache();
    return { amount, tx };
  },

  async buildLpTx(action, owner, amount) {
    const conn = connection();
    const pool = pdas.pool();
    const lp = pdas.lp(pool, owner);
    const common = { owner, pool, lpPosition: lp };
    const tokenAccounts = { usdcMint: usdcMint(), ownerUsdc: usdcAta(owner), vault: pdas.vault(pool), tokenProgram: TOKEN_PROGRAM };
    const p = program();
    let ix: TransactionInstruction;
    if (action === "deposit") {
      ix = await p.methods
        .depositLp(new BN(amount))
        .accountsStrict({ ...common, ...tokenAccounts, systemProgram: SYSTEM_PROGRAM })
        .instruction();
    } else if (action === "request_withdraw") {
      ix = await p.methods.requestWithdraw(new BN(amount)).accountsStrict(common).instruction();
    } else {
      // Jalur cadangan pemilik (setelah satu masa tunggu tambahan); jalur normal dieksekusi keeper.
      ix = await p.methods.withdrawLp().accountsStrict({ caller: owner, ...common, ...tokenAccounts }).instruction();
    }
    const { blockhash } = await conn.getLatestBlockhash();
    const msg = new TransactionMessage({ payerKey: owner, recentBlockhash: blockhash, instructions: [ix] }).compileToV0Message();
    return Buffer.from(new VersionedTransaction(msg).serialize()).toString("base64");
  },

  // ---- Pasar sekunder ----

  async getListing(policyId, policy, flight) {
    const l = await program().account.listing.fetchNullable(pdas.listing(pdas.policy(policyId)));
    if (!l) return null;
    const p = policy === undefined ? await this.getPolicy(policyId) : policy;
    const f = flight === undefined ? (p ? await this.getFlight(p.flightKey) : null) : flight;
    return listingView(policyId, l, p, f);
  },

  // Listing yang bisa dibeli sekarang, termurah relatif ke santunan dulu.
  async listListings() {
    const rows = (await program().account.listing.all([
      { memcmp: { offset: LISTING_POOL_OFFSET, bytes: pdas.pool().toBase58() } },
    ])) as any[];
    if (!rows.length) return [];
    const accounts = (await program().account.policy.fetchMultiple(rows.map((r) => r.account.policy))) as any[];
    const policies = await Promise.all(accounts.map((a) => (a ? policyView(a) : null)));
    const flightKeys = [...new Set(policies.filter((p): p is PolicyView => !!p).map((p) => p.flightKey))];
    const flights = new Map((await Promise.all(flightKeys.map((k) => this.getFlight(k)))).filter((f): f is FlightView => !!f).map((f) => [f.flightKey, f]));
    const out: { listing: ListingView; policy: PolicyView; flight: FlightView | null }[] = [];
    rows.forEach((r, i) => {
      const p = policies[i];
      if (!p) return;
      const flight = flights.get(p.flightKey) ?? null;
      const listing = listingView(p.id, r.account, p, flight);
      if (listing.live) out.push({ listing, policy: p, flight });
    });
    return out.sort((a, b) => a.listing.price / a.policy.payout - b.listing.price / b.policy.payout);
  },

  async buildListTx(owner, policyId, price, expiresAt) {
    const pool = pdas.pool();
    const policy = pdas.policy(policyId);
    const a = await program().account.policy.fetch(policy);
    const ix = await program()
      .methods.listPolicy(new BN(price), new BN(expiresAt))
      .accountsStrict({ owner, pool, flight: a.flight, policy, listing: pdas.listing(policy), systemProgram: SYSTEM_PROGRAM })
      .instruction();
    return unsignedTx(owner, [ix]);
  },

  async buildCancelListingTx(caller, policyId) {
    const policy = pdas.policy(policyId);
    const [a, l] = await Promise.all([program().account.policy.fetch(policy), program().account.listing.fetchNullable(pdas.listing(policy))]);
    if (!l) throw new LedgerError("This cover is not listed.");
    const ix = await program()
      .methods.cancelListing()
      .accountsStrict({ caller, seller: l.seller, flight: a.flight, policy, listing: pdas.listing(policy) })
      .instruction();
    return unsignedTx(caller, [ix]);
  },

  // Bayar dengan USDC: harga − 1% ke penjual, 1% ke treasury, lalu policy.owner = pembeli.
  // `pay`: instruksi tukar meja demo (token tiruan → USDC uji senilai harga) di depan buy_listing, dalam satu transaksi.
  async buildBuyListingTx(buyer, policyId, expectedPrice, pay) {
    const pool = pdas.pool();
    const policy = pdas.policy(policyId);
    const [a, l, poolAcc] = await Promise.all([
      program().account.policy.fetch(policy),
      program().account.listing.fetchNullable(pdas.listing(policy)),
      program().account.pool.fetch(pool),
    ]);
    if (!l) throw new LedgerError("This cover is no longer for sale.");
    const seller = l.seller as PublicKey;
    const ix = await program()
      .methods.buyListing(new BN(expectedPrice))
      .accountsStrict({
        buyer,
        seller,
        pool,
        usdcMint: usdcMint(),
        flight: a.flight,
        policy,
        listing: pdas.listing(policy),
        buyerUsdc: usdcAta(buyer),
        sellerUsdc: usdcAta(seller),
        treasury: poolAcc.treasury,
        tokenProgram: TOKEN_PROGRAM,
      })
      .instruction();
    // Token account USDC penjual biasanya sudah ada (dia membayar premi dengan USDC); kalau tidak, pembeli membuatnya.
    const ixs = [...(pay?.instructions ?? []), createAssociatedTokenAccountIdempotentInstruction(buyer, usdcAta(seller), seller, usdcMint()), ix];
    await pay?.approve(ixs);
    return unsignedTx(buyer, ixs);
  },
};
