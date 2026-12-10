"use client";

import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { api, fmtClock, fmtToken, fmtUsdPrice, mult, usdc, type TokenInfo } from "@/lib/client";
import { payableTestTokenFor, testSymbol, testTokenFor } from "@/lib/testTokens";
import { FaucetButton } from "./FaucetButton";
import { useAppConfig } from "./Providers";
import { Button, CoinGeckoAttribution, ErrorText, PlaneIcon, SimNotice, TokenBadge } from "./ui";
import { useWalletAction, type ActionPayload } from "./useWalletAction";

// Widget beli 4 langkah. Dibuat mandiri supaya nanti bisa ditempel di halaman checkout OTA.

type Offer = {
  route: string;
  multiplierBps: number;
  sampleSize: number;
  maxPayout: number;
  range: { min: number; max: number; step: number };
  capacityOk: boolean;
  limitedBy: "airport-day" | "flight" | null;
  pTriggerBps: number;
  base: { meanBps: number; upperBps: number; flights: number; source: string };
  weather: { origin: Wx; destination: Wx; factor: number };
  utilization: { pct: number; adjustment: number };
  forSale: boolean;
  reason?: string;
  airportDayCapPct: number;
};
type SearchResp = {
  flight: {
    flightKey: string;
    flightNumber: string;
    date: string;
    origin: string;
    destination: string;
    scheduledDep: string;
    status: string;
    isDemo: boolean;
    mirrorOf?: string | null; // demo yang meniru penerbangan asli
  };
  eligible: boolean;
  reason?: string;
  offer: Offer | null;
};
type TicketResp = { issuer: string; ticketHash: string; bookingCodeMasked: string; passengerMasked: string };
type QuoteResp = {
  id: string;
  premium: number;
  payout: number;
  multiplierBps: number;
  payTokenSymbol: string;
  payTokenAmt: string;
  priceUsd: number;
  expiresAt: string;
};

const STEPS = ["Flight", "E-ticket", "Premium", "Pay"];
const USDC_MAINNET = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const QUOTE_TTL = 60;
const MIN_PAY_SECONDS = 10;

function defaultDate() {
  return new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
}

export function CoverWidget() {
  const cfg = useAppConfig();
  const router = useRouter();
  const wallet = useWallet();
  const modal = useWalletModal();
  const runAction = useWalletAction();
  const params = useSearchParams();

  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Bisa diisi dari URL, misalnya /buy?flight=GA402&date=2026-12-20 (dipakai tautan dari /admin atau OTA).
  const [flightNo, setFlightNo] = useState(() => (params.get("flight") ?? "").toUpperCase());
  const [date, setDate] = useState(() => params.get("date") ?? defaultDate());
  const [search, setSearch] = useState<SearchResp | null>(null);
  const [ticket, setTicket] = useState<TicketResp | null>(null);
  // E-tiket dengan lebih dari satu penumpang: file disimpan sampai pembeli memilih penumpangnya.
  const [paxChoice, setPaxChoice] = useState<{ file: File; names: string[] } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [premium, setPremium] = useState(0);
  const [tokens, setTokens] = useState<TokenInfo[]>([]);
  const [tokensOnline, setTokensOnline] = useState(true);
  const [tokensFailed, setTokensFailed] = useState(false);
  // Tahap pembayaran: menunggu tanda tangan wallet, lalu menunggu konfirmasi jaringan.
  const [payStage, setPayStage] = useState<"wallet" | "confirming">("wallet");
  const [payToken, setPayToken] = useState(USDC_MAINNET);
  const [payoutToken, setPayoutToken] = useState(USDC_MAINNET);
  // Quote yang ditandatangani server berlaku untuk satu wallet, premi, tiket, dan token tertentu.
  // Setiap perubahan pada salah satunya mengosongkan quote supaya yang dibayar = yang ditampilkan.
  const [quote, setQuote] = useState<(QuoteResp & { wallet: string; receivedAt: number }) | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const offer = search?.offer ?? null;
  const walletKey = wallet.publicKey?.toBase58() ?? null;
  // Ganti atau putus wallet: quote lama tidak berlaku lagi (dibuat untuk alamat lain).
  const activeQuote = quote && quote.wallet === walletKey ? quote : null;
  const rootRef = useRef<HTMLDivElement>(null);

  // Ganti langkah: kalau atas widget sudah tergulir keluar layar, bawa kembali dengan halus.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top;
    if (top < 80) window.scrollTo({ top: window.scrollY + top - 88, behavior: "smooth" });
  }, [step]);

  useEffect(() => {
    api<{ tokens: TokenInfo[]; online: boolean }>("/api/tokens")
      .then((r) => {
        setTokens(r.tokens);
        setTokensOnline(r.online);
      })
      .catch(() => setTokensFailed(true));
  }, []);

  useEffect(() => {
    if (!quote) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [quote]);

  // Hitung mundur dari saat quote diterima, bukan dari expiresAt server: jam laptop yang meleset
  // semenit saja membuat semua quote tampak kedaluwarsa. 1 detik dikurangi untuk jeda jaringan.
  const secondsLeft = activeQuote ? Math.max(0, (activeQuote.receivedAt + (QUOTE_TTL - 1) * 1000 - now) / 1000) : 0;
  // Merakit transaksi + persetujuan wallet butuh waktu; di bawah ini lebih aman minta quote baru.
  const canPay = secondsLeft > MIN_PAY_SECONDS;
  // Perkiraan dari hasil pencarian (langkah premi). Setelah ada quote, angka quote yang dipakai.
  const estimatedPayout = offer ? Math.floor((premium * offer.multiplierBps) / 10_000) : 0;
  const payout = activeQuote ? activeQuote.payout : estimatedPayout;
  const repriced = !!activeQuote && !!offer && activeQuote.multiplierBps !== offer.multiplierBps;
  const eligibleTokens = useMemo(() => tokens.filter((t) => t.eligible), [tokens]);
  // On-chain: Jupiter (mainnet) menukar token apa pun; meja tukar demo (devnet) hanya token yang punya versi tiruan.
  // Tanpa keduanya hanya USDC. Santunan dalam token hanya lewat meja tukar.
  const desk = cfg?.ledgerMode === "chain" && cfg.swapMode === "desk";
  const payDisabled = (t: TokenInfo) =>
    cfg?.ledgerMode === "chain" && t.mint !== USDC_MAINNET && (desk ? !payableTestTokenFor(t.mint) : cfg.swapMode !== "jupiter");
  const payoutDisabled = (t: TokenInfo) => cfg?.ledgerMode === "chain" && t.mint !== USDC_MAINNET && !(desk && testTokenFor(t.mint));
  const tokenLabel = (symbol: string) => (desk && symbol !== "USDC" ? testSymbol(symbol) : symbol);
  const payoutTokenInfo = eligibleTokens.find((t) => t.mint === payoutToken);
  const fill = offer ? ((premium - offer.range.min) / Math.max(1, offer.range.max - offer.range.min)) * 100 : 50;

  async function guard(fn: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function searchFlight(fn: string, d: string) {
    const r = await api<SearchResp>(`/api/flights/search?flight=${encodeURIComponent(fn)}&date=${d}`);
    setSearch(r);
    setTicket(null);
    setPaxChoice(null);
    setQuote(null);
    if (r.offer) {
      const { min, max, step: s } = r.offer.range;
      setPremium(Math.round((min + max) / 2 / s) * s); // posisi awal di tengah rentang
    }
  }
  const doSearch = () => guard(() => searchFlight(flightNo, date));

  // Mode demo: penerbangan uji (ZZ) tanpa token admin, langsung dicari.
  const startDemo = () =>
    guard(async () => {
      const f = await api<{ flightNumber: string; date: string }>("/api/demo/flight", { method: "POST", json: {} });
      setFlightNo(f.flightNumber);
      setDate(f.date);
      await searchFlight(f.flightNumber, f.date);
    });

  // Data asli, hasil simulasi: penerbangan demo dengan rute dan jadwal penerbangan asli yang baru dicari.
  // Server memakai hasil pencarian yang sudah di-cache, jadi tidak ada panggilan API penerbangan tambahan.
  const mirrorDemo = () =>
    guard(async () => {
      if (!search) return;
      const f = await api<{ flightNumber: string; date: string }>("/api/demo/flight", {
        method: "POST",
        json: { mirror: { flightNumber: search.flight.flightNumber, date } },
      });
      setFlightNo(f.flightNumber);
      setDate(f.date);
      await searchFlight(f.flightNumber, f.date);
    });

  // Nomor yang ditampilkan: nomor asli untuk demo tiruan (nomor ZZ hanya label internal).
  const shownFlight = search ? (search.flight.mirrorOf ?? search.flight.flightNumber) : "";

  async function verifyTicketFile(file: File, passenger?: number) {
    if (!search) return;
    setQuote(null); // quote terikat ke ticket_hash tiket sebelumnya
    setTicket(null);
    setPaxChoice(null);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("flightKey", search.flight.flightKey);
    if (passenger !== undefined) fd.append("passenger", String(passenger));
    const r = await api<TicketResp | { choosePassenger: string[] }>("/api/tickets/verify", { method: "POST", body: fd });
    if ("choosePassenger" in r) setPaxChoice({ file, names: r.choosePassenger });
    else setTicket(r);
  }
  const uploadTicket = (file: File, passenger?: number) => guard(() => verifyTicketFile(file, passenger));

  // Mode demo: e-tiket demo bertanda tangan DKIM, diverifikasi lewat jalur yang sama dengan email maskapai.
  const loadDemoTicket = () =>
    guard(async () => {
      if (!search) return;
      const res = await fetch("/api/demo/eticket", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ flightKey: search.flight.flightKey }),
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Could not create a demo e-ticket.");
      await verifyTicketFile(new File([await res.text()], "demo-eticket.eml", { type: "message/rfc822" }));
    });

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f) uploadTicket(f);
  };

  const getQuote = () =>
    guard(async () => {
      if (!wallet.publicKey) {
        modal.setVisible(true);
        throw new Error("Connect your wallet first. The quote is signed for your address.");
      }
      const w = wallet.publicKey.toBase58();
      const r = await api<QuoteResp>("/api/quote", {
        method: "POST",
        json: {
          flightKey: search!.flight.flightKey,
          ticketHash: ticket!.ticketHash,
          premium: premium / 1e6,
          payToken,
          payoutMint: payoutToken,
          wallet: w,
        },
      });
      setQuote({ ...r, wallet: w, receivedAt: Date.now() });
      setNow(Date.now());
    });

  const pay = () =>
    guard(async () => {
      if (!wallet.publicKey) {
        modal.setVisible(true);
        throw new Error("Connect your wallet to pay.");
      }
      const quote = activeQuote;
      if (!quote || !canPay) throw new Error("This quote is no longer valid. Get a new quote.");
      setPayStage("wallet");
      const w = quote.wallet;
      const payload = await api<ActionPayload & { policyId?: string; demoKey?: string }>("/api/tx/buy", {
        method: "POST",
        json: { quoteId: quote.id, wallet: w },
      });
      const signature = await runAction(payload, { onSigned: () => setPayStage("confirming") });
      let policyId = payload.policyId ?? ticket!.ticketHash;
      let demoKey = payload.demoKey;
      if (payload.mode === "sim") {
        const r = await api<{ policyId: string; demoKey?: string }>("/api/sim/buy", { method: "POST", json: { quoteId: quote.id, wallet: w, signature } });
        policyId = r.policyId;
        demoKey = r.demoKey;
      }
      // Kunci tombol demo hanya untuk browser pembeli; dibawa lewat hash (tidak terkirim ke server) lalu disimpan halaman polis.
      router.push(`/policy/${policyId}?new=1${demoKey ? `#k=${demoKey}` : ""}`);
    });

  return (
    <div ref={rootRef} className="card overflow-hidden rounded-[32px]">
      {/* Stepper: kapsul tersegmen dengan penanda yang meluncur */}
      <div className="px-4 pt-4 sm:px-6 sm:pt-6">
        <div className="relative grid grid-cols-4 rounded-full bg-canvas p-1">
          <span
            className="absolute bottom-1 top-1 rounded-full bg-white shadow-[0_2px_10px_rgba(11,11,14,0.08)] transition-transform duration-500 ease-out-soft"
            style={{ width: `calc((100% - 0.5rem) / ${STEPS.length})`, left: "0.25rem", transform: `translateX(${step * 100}%)` }}
          />
          {STEPS.map((s, i) => (
            <span
              key={s}
              className={`relative z-10 flex items-center justify-center gap-1.5 py-2 text-[13px] transition-colors duration-300 ${
                i === step ? "font-medium text-ink" : i < step ? "text-mist" : "text-fog"
              }`}
            >
              <span
                className={`hidden h-4 w-4 place-items-center rounded-full text-[10px] sm:grid ${
                  i < step ? "bg-cash text-white" : i === step ? "bg-ink text-white" : "bg-ink/10 text-fog"
                }`}
              >
                {i < step ? "✓" : i + 1}
              </span>
              {s}
            </span>
          ))}
        </div>
      </div>

      <div className="space-y-6 p-5 sm:p-8">
        {step === 0 && (
          <section key="s0" className="animate-rise space-y-6">
            <div>
              <h2 className="display text-[26px]">Which flight are you taking?</h2>
              <p className="mt-1 text-sm text-fog">Cover is sold up to 24 hours before departure.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-[1.2fr_1fr_auto] sm:items-end">
              <label className="space-y-2">
                <span className="micro">Flight number</span>
                <input
                  value={flightNo}
                  onChange={(e) => setFlightNo(e.target.value.toUpperCase())}
                  onKeyDown={(e) => e.key === "Enter" && !busy && flightNo.length >= 3 && doSearch()}
                  placeholder="GA402"
                  className="field h-12 w-full px-4 font-mono text-lg uppercase tracking-wider"
                />
              </label>
              <label className="space-y-2">
                <span className="micro">Departure date (local)</span>
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="field h-12 w-full px-4 text-base" />
              </label>
              <Button size="lg" onClick={doSearch} disabled={busy || flightNo.length < 3}>
                {busy ? "Searching…" : "Search"}
              </Button>
            </div>
            {cfg?.demoMode && !search && (
              <div className="flex flex-wrap items-center gap-3">
                <Button size="sm" variant="secondary" onClick={startDemo} disabled={busy}>
                  Try a demo flight
                </Button>
                <p className="text-xs text-fog">
                  Creates a test flight (<span className="font-mono text-mist">ZZ</span>) leaving in 3 hours. You set its delay later.
                </p>
              </div>
            )}
            {search && (
              <div className="animate-rise overflow-hidden rounded-3xl border border-ink/[0.06] bg-canvas/60">
                <div className="flex items-center justify-between gap-4 p-5 sm:p-6">
                  <div>
                    <p className="display text-4xl">{search.flight.origin}</p>
                    <p className="mt-1 text-xs text-fog">Departs {fmtClock(search.flight.scheduledDep)}</p>
                  </div>
                  <div className="flex-1">
                    <div className="relative">
                      <div className="border-t border-dashed border-ink/20" />
                      <span className="absolute left-1/2 top-1/2 grid h-8 w-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white shadow-sm">
                        <PlaneIcon className="h-4 w-4 rotate-90 text-ink" />
                      </span>
                    </div>
                    <p className="mt-6 text-center font-mono text-xs text-fog">
                      {shownFlight} · {search.flight.date}
                    </p>
                    {search.flight.mirrorOf && (
                      <p className="mt-1.5 text-center text-[11px] text-jet-deep">Real route &amp; schedule · simulated outcome</p>
                    )}
                  </div>
                  <p className="display text-4xl">{search.flight.destination}</p>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink/[0.06] bg-white px-5 py-4 sm:px-6">
                  {search.eligible && offer && !offer.forSale ? (
                    <p className="text-sm text-alert">{offer.reason}</p>
                  ) : search.eligible && offer?.capacityOk ? (
                    <>
                      <p className="flex items-center gap-2 text-sm text-mist">
                        <span className="grid h-5 w-5 place-items-center rounded-full bg-mint/30 text-[10px] text-cash">✓</span>
                        Eligible · route multiplier <b className="font-medium text-ink">{mult(offer.multiplierBps)}</b>
                      </p>
                      <Button onClick={() => setStep(1)}>Continue →</Button>
                    </>
                  ) : (
                    <p className="text-sm text-alert">
                      {search.reason ??
                        (offer?.limitedBy === "airport-day"
                          ? `Today's cover limit for flights from ${search.flight.origin} is reached. It protects the pool when a storm hits one airport.`
                          : "Pool capacity for this flight is currently full.")}
                    </p>
                  )}
                </div>
              </div>
            )}
            {cfg?.demoMode && search && !search.flight.isDemo && (
              <div className="animate-rise flex flex-wrap items-center gap-3 rounded-2xl bg-jet/[0.05] px-4 py-3">
                <Button size="sm" variant="secondary" onClick={mirrorDemo} disabled={busy}>
                  Demo this flight
                </Button>
                <p className="flex-1 text-xs text-mist">
                  Same route, schedule and live weather pricing as {search.flight.flightNumber}, with a demo e-ticket. You decide what happens to the
                  flight, so you don&apos;t have to wait for the real one.
                </p>
              </div>
            )}
            {search?.eligible && offer && <div className="animate-rise"><PriceBreakdown offer={offer} /></div>}
          </section>
        )}

        {step === 1 && search && (
          <section key="s1" className="animate-rise space-y-6">
            <div>
              <h2 className="display text-[26px]">Prove your ticket</h2>
              {search.flight.mirrorOf ? (
                <p className="mt-1 text-sm text-fog">
                  This is a demo of {search.flight.mirrorOf}, so it takes a demo e-ticket (internal number{" "}
                  <span className="font-mono text-mist">{search.flight.flightNumber}</span>). Real flights need the airline&apos;s own email.
                </p>
              ) : (
                <p className="mt-1 text-sm text-fog">
                  Upload the confirmation email for {search.flight.flightNumber} as an <span className="font-mono text-mist">.eml</span> file.
                  In Gmail: open the email → ⋮ menu → <b className="font-medium text-mist">Download message</b>.
                </p>
              )}
            </div>
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={`relative flex cursor-pointer flex-col items-center justify-center gap-3 overflow-hidden rounded-3xl border-2 border-dashed p-10 text-center transition-all duration-300 ${
                dragging ? "scale-[1.01] border-jet bg-jet/[0.05]" : "border-ink/10 bg-canvas/60 hover:border-ink/25 hover:bg-canvas"
              }`}
            >
              {busy && (
                <span className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-transparent via-jet/10 to-transparent [animation:scan_1.2s_linear_infinite]" />
              )}
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white text-xl shadow-sm">✉</span>
              <span className="font-medium text-ink">{busy ? "Checking the DKIM signature…" : "Drop your .eml here, or click to browse"}</span>
              <span className="text-xs text-fog">Forwarded emails and PDFs won&apos;t work. We never store the email, only its fingerprint.</span>
              <input
                type="file"
                accept=".eml,message/rfc822"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && uploadTicket(e.target.files[0])}
              />
            </label>
            {search.flight.isDemo && cfg?.demoMode && !ticket && (
              <div className="flex flex-wrap items-center gap-3">
                <Button size="sm" variant="secondary" onClick={loadDemoTicket} disabled={busy}>
                  Use a demo e-ticket
                </Button>
                <p className="text-xs text-fog">Signed by the demo airline&apos;s DKIM key and checked exactly like a real airline email.</p>
              </div>
            )}
            {paxChoice && !ticket && (
              <div className="animate-rise space-y-3">
                <p className="text-sm text-ink">This booking has {paxChoice.names.length} passengers. Who is this cover for?</p>
                <div className="flex flex-wrap gap-2">
                  {paxChoice.names.map((name, i) => (
                    <Button key={i} size="sm" variant="secondary" disabled={busy} onClick={() => uploadTicket(paxChoice.file, i)}>
                      <span className="font-mono">{name}</span>
                    </Button>
                  ))}
                </div>
                <p className="text-xs text-fog">Names stay masked. Each passenger needs their own cover.</p>
              </div>
            )}
            {ticket && (
              <div className="animate-rise flex items-center gap-4 rounded-3xl bg-mint/20 p-4">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-cash text-white">✓</span>
                <div className="text-sm">
                  <p className="font-medium text-ink">Authentic e-ticket from {ticket.issuer}</p>
                  <p className="mt-0.5 font-mono text-xs text-mist">
                    Booking {ticket.bookingCodeMasked} · Passenger {ticket.passengerMasked}
                  </p>
                </div>
              </div>
            )}
            <div className="flex justify-between">
              <Button variant="ghost" onClick={() => setStep(0)}>
                ← Back
              </Button>
              <Button onClick={() => setStep(2)} disabled={!ticket}>
                Continue →
              </Button>
            </div>
          </section>
        )}

        {step === 2 && offer && (
          <section key="s2" className="animate-rise space-y-8">
            <div className="text-center">
              <p className="text-sm text-fog">If {shownFlight} is 60+ min late or cancelled, you get</p>
              <p className="display mt-3 text-7xl tabular-nums leading-none text-cash sm:text-8xl">{usdc(payout)}</p>
              <p className="mt-3 text-sm text-fog">USDC</p>
              <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-canvas px-3.5 py-1.5 text-sm text-mist">
                for a <b className="font-medium tabular-nums text-ink">{usdc(premium)} USDC</b> premium · {mult(offer.multiplierBps)}
              </p>
            </div>
            <div className="space-y-3 px-1">
              <input
                type="range"
                min={offer.range.min}
                max={offer.range.max}
                step={offer.range.step}
                value={premium}
                onChange={(e) => {
                  setPremium(Number(e.target.value));
                  setQuote(null); // premi berubah: quote lama untuk premi lain
                }}
                className="premium"
                style={{ ["--fill" as string]: `${fill}%` }}
                aria-label="Premium"
              />
              <div className="flex justify-between font-mono text-xs text-fog">
                <span>{usdc(offer.range.min)}</span>
                <span>{usdc(offer.range.max)} USDC</span>
              </div>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-3">
              <Outcome label="Under 60 min late" value="No payout" tone="fog" />
              <Outcome label="60+ min late" value={`${usdc(payout)} USDC`} tone="cash" />
              <Outcome label="Cancelled" value={`${usdc(payout)} USDC`} tone="cash" />
            </div>
            <p className="text-center text-xs text-fog">
              Priced at a {(offer.pTriggerBps / 100).toFixed(0)}% chance of 60+ min delay or cancellation, from route history and the weather
              forecast. On average about 70% of premiums return as payouts.
            </p>
            <div className="flex justify-between">
              <Button variant="ghost" onClick={() => setStep(1)}>
                ← Back
              </Button>
              <Button onClick={() => setStep(3)}>Continue to payment →</Button>
            </div>
          </section>
        )}

        {step === 3 && offer && (
          <section key="s3" className="animate-rise space-y-6">
            <div className="grid gap-6 md:grid-cols-2">
              <TokenPicker
                label="Pay with"
                hint="Swapped to USDC instantly"
                tokens={eligibleTokens}
                value={payToken}
                onChange={(v) => {
                  setPayToken(v);
                  setQuote(null);
                }}
                isDisabled={payDisabled}
              />
              <TokenPicker
                label="Receive payout in"
                hint={cfg?.ledgerMode === "chain" && !desk ? "USDC only on-chain for now" : "Priced when you're paid"}
                tokens={eligibleTokens}
                value={payoutToken}
                onChange={(v) => {
                  setPayoutToken(v);
                  setQuote(null);
                }}
                isDisabled={payoutDisabled}
              />
            </div>
            {desk ? (
              <p className="text-xs text-fog">
                Devnet: you pay and get paid in test tokens (tBONK, tWIF, …) at the real token&apos;s live CoinGecko price.
              </p>
            ) : (
              cfg?.ledgerMode === "chain" &&
              cfg.swapMode !== "jupiter" && <p className="text-xs text-fog">On devnet you pay in USDC: Jupiter only runs on mainnet.</p>
            )}
            {tokensFailed && (
              <p className="text-xs text-alert">The token list is unavailable right now. You can still pay and get paid in USDC.</p>
            )}
            <FaucetButton />

            <div className="overflow-hidden rounded-3xl bg-ink text-white">
              <div className="flex flex-wrap items-end justify-between gap-4 p-5 sm:p-6">
                <div>
                  <p className="text-xs text-white/55">Your payout if late</p>
                  <p className="display mt-1 text-3xl text-[#7ef0bb]">
                    {usdc(payout)} USDC
                    {payoutTokenInfo && payoutTokenInfo.symbol !== "USDC" && (
                      <span className="ml-2 font-sans text-sm font-normal text-white/55">
                        ≈ {fmtToken(payout / 1e6 / payoutTokenInfo.priceUsd)} {tokenLabel(payoutTokenInfo.symbol)} today
                      </span>
                    )}
                  </p>
                  {repriced && activeQuote && (
                    <p className="mt-1 text-xs text-white/55">
                      Updated since your search ({mult(activeQuote.multiplierBps)}): pool use or the forecast changed.
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <p className="text-xs text-white/55">{activeQuote ? "You pay" : "Premium"}</p>
                  <p className="display mt-1 text-3xl">
                    {activeQuote ? `${fmtToken(activeQuote.payTokenAmt)} ${activeQuote.payTokenSymbol}` : `${usdc(premium)} USDC`}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/10 px-5 py-4 sm:px-6">
                {activeQuote ? (
                  <>
                    <Countdown seconds={secondsLeft} total={QUOTE_TTL} />
                    {canPay ? (
                      <button
                        type="button"
                        onClick={pay}
                        disabled={busy}
                        className="h-12 rounded-full bg-white px-7 text-[15px] font-medium text-ink transition-all duration-300 hover:bg-white/90 active:scale-[0.97] disabled:opacity-40"
                      >
                        {busy ? (payStage === "confirming" ? "Confirming on Solana…" : "Waiting for wallet…") : "Pay & activate cover"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={getQuote}
                        disabled={busy}
                        className="h-12 rounded-full bg-white/10 px-7 text-[15px] font-medium text-white transition-all hover:bg-white/15 disabled:opacity-40"
                      >
                        Refresh quote
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <p className="text-xs text-white/55">Quotes are signed and valid for 60 seconds.</p>
                    <button
                      type="button"
                      onClick={getQuote}
                      disabled={busy}
                      className="h-12 rounded-full bg-white px-7 text-[15px] font-medium text-ink transition-all duration-300 hover:bg-white/90 active:scale-[0.97] disabled:opacity-40"
                    >
                      {busy ? "Pricing…" : wallet.publicKey ? "Get quote" : "Connect wallet"}
                    </button>
                  </>
                )}
              </div>
              {activeQuote && activeQuote.payTokenSymbol !== "USDC" && (
                <p className="px-5 pb-4 text-xs text-white/55 sm:px-6">
                  {activeQuote.payTokenSymbol} at {fmtUsdPrice(activeQuote.priceUsd)} · includes 1% slippage headroom
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button variant="ghost" onClick={() => setStep(2)}>
                ← Back
              </Button>
              <CoinGeckoAttribution offline={!tokensOnline} />
            </div>
            <SimNotice />
          </section>
        )}

        <ErrorText error={error} />
      </div>
    </div>
  );
}

function Outcome({ label, value, tone }: { label: string; value: string; tone: "cash" | "fog" }) {
  return (
    <div className={`rounded-2xl p-4 ${tone === "cash" ? "bg-mint/18" : "bg-canvas"}`}>
      <p className="text-xs text-fog">{label}</p>
      <p className={`mt-1 font-medium tabular-nums ${tone === "cash" ? "text-cash" : "text-mist"}`}>{value}</p>
    </div>
  );
}

function Countdown({ seconds, total }: { seconds: number; total: number }) {
  const r = 16;
  const c = 2 * Math.PI * r;
  const frac = Math.max(0, Math.min(1, seconds / total));
  const urgent = seconds < 15;
  return (
    <div className="flex items-center gap-3">
      <svg width="40" height="40" viewBox="0 0 40 40" className="-rotate-90">
        <circle cx="20" cy="20" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="3.5" />
        <circle
          cx="20"
          cy="20"
          r={r}
          fill="none"
          stroke={urgent ? "#ff7a80" : "#14f195"}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
          style={{ transition: "stroke-dashoffset 0.25s linear" }}
        />
      </svg>
      <div>
        <p className={`font-mono text-base font-medium tabular-nums ${urgent ? "text-[#ff9ca1]" : "text-white"}`}>{Math.ceil(seconds)}s</p>
        <p className="text-xs text-white/55">{seconds > 0 ? "quote valid" : "quote expired"}</p>
      </div>
    </div>
  );
}

function TokenPicker({
  label,
  hint,
  tokens,
  value,
  onChange,
  isDisabled,
}: {
  label: string;
  hint: string;
  tokens: TokenInfo[];
  value: string;
  onChange: (v: string) => void;
  isDisabled?: (t: TokenInfo) => boolean;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between">
        <p className="text-sm font-medium text-ink">{label}</p>
        <p className="text-xs text-fog">{hint}</p>
      </div>
      <div className="grid max-h-64 grid-cols-2 gap-2 overflow-auto p-0.5">
        {tokens.map((t) => {
          const disabled = !!isDisabled?.(t); // per mint: token tiruan bernama "USDC" tetap dikunci
          const active = value === t.mint;
          return (
            <button
              key={t.mint}
              type="button"
              disabled={disabled}
              onClick={() => onChange(t.mint)}
              className={`flex items-center gap-2.5 rounded-2xl px-3 py-2.5 text-left transition-all duration-300 ease-out-soft disabled:opacity-30 ${
                active ? "bg-white shadow-[0_0_0_1.5px_var(--color-ink),0_6px_20px_-8px_rgba(11,11,14,0.25)]" : "bg-canvas hover:bg-ink/[0.06]"
              }`}
            >
              <TokenBadge symbol={t.symbol} imageUrl={t.imageUrl} size={26} />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-ink">{t.symbol}</span>
                <span className="block font-mono text-[11px] text-fog">{fmtUsdPrice(t.priceUsd)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

type Wx = { airport: string; severity: "clear" | "moderate" | "bad" | "severe" | null; label: string; factor: number };

function WeatherIcon({ severity }: { severity: Wx["severity"] }) {
  const cls = "h-5 w-5";
  if (severity === "severe")
    return (
      <svg viewBox="0 0 24 24" className={`${cls} text-flap`} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
        <path d="M7 15a4 4 0 0 1 .5-8A5.5 5.5 0 0 1 18 8a3.5 3.5 0 0 1 0 7" strokeLinecap="round" />
        <path d="m12.5 13-2.5 4h3l-2 4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  if (severity === "bad" || severity === "moderate")
    return (
      <svg viewBox="0 0 24 24" className={`${cls} ${severity === "bad" ? "text-flap" : "text-jet-deep"}`} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
        <path d="M7 14a4 4 0 0 1 .5-8A5.5 5.5 0 0 1 18 7a3.5 3.5 0 0 1 0 7" strokeLinecap="round" />
        <path d="M9 17l-1 3M13 17l-1 3M17 17l-1 3" strokeLinecap="round" />
      </svg>
    );
  if (severity === "clear")
    return (
      <svg viewBox="0 0 24 24" className={`${cls} text-cash`} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" strokeLinecap="round" />
      </svg>
    );
  return <span className={`${cls} grid place-items-center text-xs text-fog`}>?</span>;
}

// Rincian "kenapa harganya segini": sejarah rute, cuaca asal/tujuan, peluang yang dipakai, pengali.
function PriceBreakdown({ offer }: { offer: Offer }) {
  const pct = (bps: number) => `${(bps / 100).toFixed(bps < 1000 ? 1 : 0)}%`;
  const wx = offer.weather;
  return (
    <div className="space-y-2.5">
      <p className="micro">Why this price</p>
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="rounded-2xl bg-canvas p-3.5">
          <p className="text-xs text-fog">Route history</p>
          <p className="mt-1 font-medium tabular-nums">{pct(offer.base.meanBps)} run 60+ min late</p>
          <p className="mt-0.5 text-[11px] text-fog">
            {offer.base.source}
            {offer.base.flights > 0 ? ` · ${offer.base.flights.toLocaleString("en-US")} flights` : ""} · priced at {pct(offer.base.upperBps)} to stay safe
          </p>
        </div>
        <div className="rounded-2xl bg-canvas p-3.5">
          <p className="text-xs text-fog">Weather forecast</p>
          {[wx.origin, wx.destination].map((w) => (
            <p key={w.airport} className="mt-1 flex items-center gap-2 text-sm">
              <WeatherIcon severity={w.severity} />
              <span className="font-mono text-xs text-mist">{w.airport}</span>
              <span className="leading-tight">{w.label}</span>
            </p>
          ))}
          <p className="mt-0.5 text-[11px] text-fog">{wx.factor > 1 ? `Risk × ${wx.factor.toFixed(2)}` : "No weather adjustment"} · Open-Meteo</p>
        </div>
        <div className="rounded-2xl bg-ink p-3.5 text-white">
          <p className="text-xs text-white/55">We price this flight at</p>
          <p className="mt-1 font-medium tabular-nums">{pct(offer.pTriggerBps)} chance → {mult(offer.multiplierBps)}</p>
          <p className="mt-0.5 text-[11px] text-white/55">
            {offer.utilization.adjustment < 1
              ? `Pool ${offer.utilization.pct}% used, multiplier trimmed ${Math.round((1 - offer.utilization.adjustment) * 100)}%`
              : "About 70% of premiums return as payouts on average"}
          </p>
        </div>
      </div>
      {offer.airportDayCapPct < 30 && (
        <p className="text-[11px] text-fog">
          Bad weather at {wx.origin.airport}: cover from this airport today is capped at {offer.airportDayCapPct}% of the pool to protect LPs.
        </p>
      )}
    </div>
  );
}
