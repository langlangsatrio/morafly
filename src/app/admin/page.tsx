"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button, ErrorText } from "@/components/ui";
import { api, fmtTime, STATUS_LABEL, usdc, type FlightStatus, type FlightView } from "@/lib/client";

// Demo mode: buat penerbangan uji, atur delay manual, jalankan keeper, download e-tiket uji.

type TestFlight = {
  flightKey: string;
  flightNumber: string;
  date: string;
  origin: string;
  destination: string;
  scheduledDep: string;
  delayMinutes: number;
  status: FlightStatus;
  onchain: FlightView | null;
  activePolicies: number;
};
type AdminResp = {
  flights: TestFlight[];
  reviews: { id: string; flightKey: string; note: string; createdAt: string }[];
  ledgerMode: string;
  usage: { provider: string; used: number; limit: number }[];
};

const TOKEN_KEY = "dc-admin-token";

export default function AdminPage() {
  const [token, setToken] = useState("");
  const [data, setData] = useState<AdminResp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [log, setLog] = useState<{ flightKey: string; action: string; detail?: string }[] | null>(null);
  const [origin, setOrigin] = useState("CGK");
  const [weather, setWeather] = useState("");
  const [dest, setDest] = useState("DPS");
  const [departIn, setDepartIn] = useState("120");
  const [seed, setSeed] = useState("5000");
  const [passenger, setPassenger] = useState("SANTOSO/BUDI MR");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false); // cegah klik ganda (mis. dua penerbangan uji, dua putaran keeper sekaligus)

  // Token yang tersimpan di sesi ini dipakai untuk masuk otomatis.
  useEffect(() => {
    let saved = "";
    try {
      saved = sessionStorage.getItem(TOKEN_KEY) ?? "";
    } catch {}
    if (!saved) return;
    api<AdminResp>("/api/admin/flights", { headers: { "x-admin-token": saved } })
      .then((d) => {
        setToken(saved);
        setData(d);
      })
      .catch(() => {});
  }, []);

  const call = useCallback(
    async <T,>(path: string, init?: Parameters<typeof api>[1]) =>
      api<T>(path, { ...init, headers: { "x-admin-token": token, ...(init?.headers ?? {}) } }),
    [token],
  );

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setData(await call<AdminResp>("/api/admin/flights"));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [call, token]);

  async function run(fn: () => Promise<unknown>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const setFlight = (key: string, body: { delayMinutes?: number; status?: FlightStatus }) =>
    run(() => call(`/api/admin/flights/${key}`, { method: "PATCH", json: body }));

  async function downloadTicket(f: TestFlight) {
    setError(null);
    try {
      const res = await fetch("/api/admin/eticket", {
        method: "POST",
        headers: { "content-type": "application/json", "x-admin-token": token },
        body: JSON.stringify({ flightKey: f.flightKey, passenger }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        return setError(body?.error ?? `Could not create the e-ticket (${res.status}).`);
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = res.headers.get("content-disposition")?.match(/filename="(.+)"/)?.[1] ?? "eticket.eml";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const resolveReview = (flightKey: string, body: { status: string; delayMinutes: number; cancelledAt?: string | null }) =>
    run(async () => setLog((await call<{ log: typeof log }>("/api/admin/reviews", { method: "POST", json: { flightKey, ...body } })).log));


  if (!data) {
    return (
      <div className="card mx-auto max-w-md space-y-4 rounded-3xl p-7">
        <p className="text-[13px] text-fog">Operator</p>
        <h1 className="text-2xl font-semibold text-ink">Demo control room</h1>
        <p className="text-sm text-fog">Enter the ADMIN_TOKEN from .env.local.</p>
        <input
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && login()}
          className="field w-full px-4 py-3"
          placeholder="ADMIN_TOKEN"
        />
        <Button onClick={login}>Sign in</Button>
        <ErrorText error={error} />
      </div>
    );
  }

  // Token disimpan di sesi hanya setelah terbukti benar.
  async function login() {
    try {
      setData(await call<AdminResp>("/api/admin/flights"));
      setError(null);
      try {
        sessionStorage.setItem(TOKEN_KEY, token);
      } catch {}
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[13px] text-fog">Operator</p>
          <h1 className="mt-2 display text-3xl">Demo control room</h1>
        </div>
        <Button disabled={busy} onClick={() => run(async () => setLog((await call<{ log: typeof log }>("/api/admin/keeper", { method: "POST" })).log))}>
          {busy ? "Working…" : "Run keeper now"}
        </Button>
      </div>
      <ErrorText error={error} />
      <div className="flex flex-wrap gap-2">
        {data.usage.map((u) => (
          <span key={u.provider} className="rounded-full border border-ink/[0.08] bg-ink/[0.05] px-3 py-1 text-xs text-mist">
            {u.provider} today: <b className={u.used >= u.limit ? "text-alert" : "text-ink"}>{u.used}</b> / {u.limit} calls
          </span>
        ))}
      </div>
      {log && (
        <div className="card animate-rise rounded-3xl p-5 font-mono text-xs">
          <p className="mb-2 text-[11px] tracking-[0.2em] text-fog">KEEPER LOG</p>
          {log.length === 0 ? (
            <p className="text-fog">No changes.</p>
          ) : (
            log.map((l, i) => (
              <p key={i} className="text-mist">
                <span className="text-fog">›</span> {l.flightKey} <span className={l.action.startsWith("settle_paid") ? "text-cash" : "text-flap"}>{l.action}</span>{" "}
                {l.detail}
              </p>
            ))
          )}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="card space-y-4 rounded-3xl p-6">
          <h2 className="font-semibold text-ink">Create a demo flight</h2>
          <div className="flex flex-wrap items-center gap-2">
            <input value={origin} onChange={(e) => setOrigin(e.target.value.toUpperCase())} maxLength={3} className="field w-20 px-3 py-2.5 font-mono" />
            <span className="text-fog">→</span>
            <input value={dest} onChange={(e) => setDest(e.target.value.toUpperCase())} maxLength={3} className="field w-20 px-3 py-2.5 font-mono" />
            <label className="flex items-center gap-2 text-sm text-fog">
              departs in
              <input value={departIn} onChange={(e) => setDepartIn(e.target.value)} className="field w-20 px-3 py-2.5 font-mono" />
              min
            </label>
            <label className="flex items-center gap-2 text-sm text-fog">
              weather at origin
              <select value={weather} onChange={(e) => setWeather(e.target.value)} className="field px-3 py-2.5 text-sm">
                <option value="">real forecast</option>
                <option value="clear">clear</option>
                <option value="moderate">rain or fog</option>
                <option value="bad">heavy rain / wind</option>
                <option value="severe">thunderstorms</option>
              </select>
            </label>
          </div>
          <Button disabled={busy} onClick={() => run(() => call("/api/admin/flights", { method: "POST", json: { origin, destination: dest, departInMinutes: Number(departIn), weather: weather || null } }))}>
            Create flight
          </Button>
        </div>
        <div className="card space-y-4 rounded-3xl p-6">
          <h2 className="font-semibold text-ink">Seed the pool (simulation)</h2>
          <div className="flex items-center gap-2">
            <input value={seed} onChange={(e) => setSeed(e.target.value)} className="field w-32 px-3 py-2.5 font-mono" />
            <span className="text-sm text-fog">USDC</span>
            <Button
              variant="secondary"
              disabled={data.ledgerMode !== "sim"}
              onClick={() => run(() => call("/api/admin/seed-pool", { method: "POST", json: { amount: Number(seed) } }))}
            >
              Deposit as demo LP
            </Button>
          </div>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium uppercase tracking-[0.14em] text-fog">Passenger name for demo e-tickets</span>
            <input value={passenger} onChange={(e) => setPassenger(e.target.value)} className="field w-full px-3 py-2.5 font-mono" />
          </label>
        </div>
      </div>

      <div className="space-y-4">
        {data.flights.map((f) => (
          <div key={f.flightKey} className="card space-y-4 rounded-3xl p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="display text-2xl">
                <span className="font-mono">{f.flightNumber}</span> · {f.origin} → {f.destination}
                <span className="ml-2 text-sm font-normal text-fog">{f.date}</span>
              </p>
              <p className="text-sm text-fog">Departs {fmtTime(f.scheduledDep)}</p>
            </div>
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <p className="rounded-xl bg-ink/[0.03] px-3 py-2 text-mist">
                Demo feed: <b className="text-ink">{STATUS_LABEL[f.status]}</b>, {f.delayMinutes} min late
              </p>
              <p className="rounded-xl bg-ink/[0.03] px-3 py-2 text-mist">
                Flight account:{" "}
                {f.onchain ? (
                  <>
                    <b className="text-ink">{STATUS_LABEL[f.onchain.status]}</b>, {f.onchain.delayMinutes} min{f.onchain.isFinal && ", final"} ·{" "}
                    {f.activePolicies} active · {usdc(f.onchain.totalLocked)} USDC locked
                  </>
                ) : (
                  <span className="text-fog">not created yet (created by the first purchase)</span>
                )}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => setFlight(f.flightKey, { delayMinutes: 30 })}>
                +30 min
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setFlight(f.flightKey, { delayMinutes: 65 })}>
                +65 min
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setFlight(f.flightKey, { delayMinutes: 130 })}>
                +130 min
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setFlight(f.flightKey, { status: "departed" })}>
                Departed
              </Button>
              <Button size="sm" variant="danger" onClick={() => setFlight(f.flightKey, { status: "cancelled" })}>
                Cancel
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setFlight(f.flightKey, { delayMinutes: 0, status: "scheduled" })}>
                Reset
              </Button>
              <span className="mx-1 hidden w-px bg-ink/[0.08] sm:block" />
              <Button size="sm" onClick={() => downloadTicket(f)}>
                Download demo e-ticket
              </Button>
              <a href={`/buy?flight=${f.flightNumber}&date=${f.date}`} className="inline-flex items-center px-2 text-xs font-medium text-jet-deep hover:underline">
                Open in checkout →
              </a>
            </div>
          </div>
        ))}
        {data.flights.length === 0 && <p className="text-fog">No demo flights yet.</p>}
      </div>

      {data.reviews.length > 0 && (
        <div className="card space-y-2 rounded-3xl p-6">
          <h2 className="font-semibold text-ink">Needs manual review</h2>
          <p className="text-xs text-fog">
            Set the real outcome after checking the airline. A cancellation announced before the policies were bought closes them without
            payout; if you cannot tell when it was announced, pick the refund option.
          </p>
          {data.reviews.map((r) => (
            <ReviewRow key={r.id} review={r} busy={busy} onResolve={(body) => resolveReview(r.flightKey, body)} />
          ))}
        </div>
      )}
    </div>
  );
}

// Satu catatan cek manual dan formulir hasil sebenarnya (ditulis lewat update_flight lalu settle_policy).
function ReviewRow({
  review,
  busy,
  onResolve,
}: {
  review: { flightKey: string; note: string };
  busy: boolean;
  onResolve: (body: { status: string; delayMinutes: number; cancelledAt?: string | null }) => void;
}) {
  const [status, setStatus] = useState("departed");
  const [delay, setDelay] = useState("0");
  const [announced, setAnnounced] = useState("");
  const mappable = !review.flightKey.startsWith("account:");
  return (
    <div className="space-y-2 border-t border-ink/[0.06] pt-3 text-sm">
      <p className="text-mist">
        <span className="font-mono">{review.flightKey}</span>: {review.note}
      </p>
      {mappable && (
        <div className="flex flex-wrap items-end gap-2">
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="field h-9 px-3 text-sm">
            <option value="departed">Departed</option>
            <option value="delayed">Delayed (still waiting)</option>
            <option value="cancelled">Cancelled (announced at…)</option>
            <option value="void">Cancelled, time unknown (refund)</option>
          </select>
          <label className="flex items-center gap-1.5 text-xs text-fog">
            delay min
            <input value={delay} onChange={(e) => setDelay(e.target.value)} inputMode="numeric" className="field h-9 w-20 px-2 font-mono" />
          </label>
          {status === "cancelled" && (
            <label className="flex items-center gap-1.5 text-xs text-fog">
              announced at
              <input type="datetime-local" value={announced} onChange={(e) => setAnnounced(e.target.value)} className="field h-9 px-2" />
            </label>
          )}
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              onResolve({
                status,
                delayMinutes: Math.max(0, Math.round(Number(delay) || 0)),
                cancelledAt: status === "cancelled" && announced ? new Date(announced).toISOString() : null,
              })
            }
          >
            Resolve
          </Button>
        </div>
      )}
    </div>
  );
}
