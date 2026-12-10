"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { useAppConfig } from "@/components/Providers";
import { PolicyCard } from "@/components/PolicyCard";
import { ResalePanel } from "@/components/ResalePanel";
import { Button, ErrorText, SimNotice } from "@/components/ui";
import { useWalletAction } from "@/components/useWalletAction";
import { api, shortAddr, type PolicyDetail } from "@/lib/client";
import { isSamplePolicy, samplePolicy } from "@/lib/marketSample";

type LogLine = { flightKey: string; action: string; detail?: string };

const SCENARIOS = [
  { id: "delay30", label: "Delay 30 min", hint: "below threshold", variant: "secondary" },
  { id: "delay65", label: "Delay 65 min", hint: "triggers payout", variant: "primary" },
  { id: "cancel", label: "Cancel flight", hint: "triggers payout", variant: "danger" },
  { id: "depart", label: "Depart on time", hint: "closes, no payout", variant: "secondary" },
] as const;

// Kunci demo per polis untuk sesi ini (tetap ada walaupun localStorage diblokir dan hash sudah dihapus).
const demoKeys = new Map<string, string>();
const demoKeyStorage = (id: string) => `dc:demo-key:${id}`;
const noSubscribe = () => () => {};
function readDemoKey(id: string): string | null {
  const fromHash = new URLSearchParams(window.location.hash.slice(1)).get("k");
  if (fromHash) demoKeys.set(id, fromHash);
  if (demoKeys.has(id)) return demoKeys.get(id)!;
  try {
    const k = localStorage.getItem(demoKeyStorage(id));
    if (k) demoKeys.set(id, k);
    return k;
  } catch {
    return null;
  }
}

export function PolicyView() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const cfg = useAppConfig();
  const [data, setData] = useState<PolicyDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState<LogLine[]>([]);
  const { publicKey } = useWallet();
  const action = useWalletAction();
  // Kunci tombol demo: datang lewat #k=… sesaat setelah membeli, lalu disimpan di browser ini dan
  // dihapus dari alamat (supaya tautan yang dibagikan tidak ikut membawa kendali demo).
  // Kunci terikat ke pemilik saat ini: pembeli di pasar sekunder membukanya dengan tanda tangan wallet.
  const storedKey = useSyncExternalStore(noSubscribe, () => readDemoKey(id), () => null);
  const [keyOverride, setKeyOverride] = useState<string | null | undefined>(undefined);
  const demoKey = keyOverride === undefined ? storedKey : keyOverride;
  useEffect(() => {
    if (!storedKey) return;
    try {
      localStorage.setItem(demoKeyStorage(id), storedKey);
    } catch {}
    if (window.location.hash.includes("k=")) history.replaceState(history.state, "", window.location.pathname + window.location.search);
  }, [id, storedKey]);

  function rememberKey(k: string | null) {
    if (k) demoKeys.set(id, k);
    else demoKeys.delete(id);
    try {
      if (k) localStorage.setItem(demoKeyStorage(id), k);
      else localStorage.removeItem(demoKeyStorage(id));
    } catch {}
    setKeyOverride(k);
  }

  async function unlockDemo() {
    if (!publicKey) return;
    setBusy("unlock");
    setError(null);
    try {
      const wallet = publicKey.toBase58();
      const req = await api<{ message: string; issuedAt: number }>("/api/demo/key", { method: "POST", json: { policyId: id, wallet } });
      const signature = await action({ mode: "sim", message: req.message });
      const r = await api<{ key: string }>("/api/demo/key", {
        method: "POST",
        json: { policyId: id, wallet, issuedAt: req.issuedAt, signature },
      });
      rememberKey(r.key);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const fetchDetail = useCallback(() => api<PolicyDetail>(`/api/policies/${id}`), [id]);

  // Status polis hanya bergerak maju (active → paid/closed). Respons polling yang datang terlambat
  // (dikirim sebelum simulasi selesai) tidak boleh mengembalikan kartu ke "active".
  const apply = useCallback((d: PolicyDetail) => {
    setData((prev) => (prev && prev.policy.status !== "active" && d.policy.status === "active" ? prev : d));
  }, []);

  // Pantau terus selama polis aktif: santunan bisa cair kapan saja. Gagal sekali (mis. RPC 429)
  // tidak menghentikan pemantauan: coba lagi dengan jeda yang makin panjang, data terakhir tetap tampil.
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    // Listing contoh dari /market (mode simulasi): datanya lokal, tidak ada yang perlu dipantau.
    if (isSamplePolicy(id)) {
      const d = samplePolicy(id);
      Promise.resolve().then(() => (d ? setData(d) : setError("This sample listing does not exist.")));
      return;
    }
    const load = async () => {
      try {
        const d = await fetchDetail();
        if (stop) return;
        failures = 0;
        apply(d);
        setError(null);
        if (d.policy.status === "active") timer = setTimeout(load, 5000);
      } catch (e) {
        if (stop) return;
        failures++;
        setError(`${(e as Error).message} Retrying…`);
        timer = setTimeout(load, Math.min(60_000, 5000 * 2 ** failures));
      }
    };
    load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [id, fetchDetail, apply]);

  async function simulate(scenario: string) {
    setBusy(scenario);
    setError(null);
    try {
      const r = await api<{ log: LogLine[]; detail: PolicyDetail | null }>("/api/demo/simulate", {
        method: "POST",
        json: { policyId: id, scenario, key: demoKey },
      });
      setLog(r.log);
      if (r.detail) apply(r.detail);
    } catch (e) {
      // Kunci lama (mis. cover ini sudah dijual): lupakan, supaya tombol buka-dengan-wallet muncul.
      if (/current owner/i.test((e as Error).message)) rememberKey(null);
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const sample = isSamplePolicy(id);
  const refresh = useCallback(() => {
    if (isSamplePolicy(id)) return;
    fetchDetail().then(apply).catch(() => {});
  }, [id, fetchDetail, apply]);

  const canSimulate = !sample && cfg?.demoMode && data?.flight?.isDemo && data.policy.status === "active";
  const isOwner = !!publicKey && publicKey.toBase58() === data?.policy.owner;

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-4 sm:pt-8">
      {params.get("new") && data?.policy.status === "active" && (
        <div className="animate-rise flex items-center gap-4 rounded-3xl bg-mint/20 p-4">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-cash text-white">✓</span>
          <div>
            <p className="font-medium text-ink">You&apos;re covered.</p>
            <p className="text-sm text-fog">Keep this page open, or come back later. If the flight runs late, you get paid automatically.</p>
          </div>
        </div>
      )}

      {/* HP: tombol sebaris dengan label kecil di atas judul, supaya judul tetap satu baris. sm+: tombol sejajar dasar judul. */}
      <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 sm:items-end">
        <p className="col-start-1 row-start-1 text-[13px] text-fog">{sample ? "Policy for sale" : !data || isOwner ? "Your policy" : "Policy"}</p>
        <h1 className="display col-span-2 row-start-2 mt-2 text-4xl sm:col-span-1 sm:text-5xl">Boarding pass</h1>
        <Link
          href="/policies"
          className="btn-soft col-start-2 row-start-1 inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-sm transition-all duration-300 sm:row-start-2"
        >
          My covers <span aria-hidden>→</span>
        </Link>
      </div>

      {sample && (
        <p className="rounded-2xl bg-flap/10 px-4 py-3 text-sm text-ink">
          <span className="font-medium">Sample listing.</span>{" "}
          <span className="text-mist">Example data from the market page. Buying here is simulated and charges nothing.</span>
        </p>
      )}

      <ErrorText error={error} />
      {data ? <PolicyCard d={data} /> : !error && <div className="card h-80 animate-pulse rounded-[32px]" />}

      {data && <ResalePanel d={data} onChanged={refresh} sample={sample} />}

      {canSimulate && (
        <div className="card animate-rise rounded-[28px] p-6 sm:p-7">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="micro">Demo controls</p>
              <h2 className="display mt-2 text-2xl">Simulate what happens to this flight</h2>
            </div>
            <p className="text-xs text-fog">Demo flights only. Runs the real keeper → update_flight → settle_policy path.</p>
          </div>
          {!demoKey &&
            (isOwner ? (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-canvas px-4 py-3">
                <p className="text-sm text-fog">You own this cover. Sign a message with your wallet to unlock its demo controls.</p>
                <Button size="sm" onClick={unlockDemo} disabled={!!busy}>
                  {busy === "unlock" ? "Waiting for wallet…" : "Unlock with wallet"}
                </Button>
              </div>
            ) : (
              <p className="mt-4 rounded-2xl bg-canvas px-4 py-3 text-sm text-fog">
                Demo controls belong to the current owner of this cover ({shortAddr(data?.policy.owner ?? "")}). Connect that wallet to unlock
                them, or buy a demo policy here to try them.
              </p>
            ))}
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {SCENARIOS.map((s) => (
              <Button key={s.id} variant={s.variant} onClick={() => simulate(s.id)} disabled={!!busy || !demoKey} className="h-auto! flex-col items-start! gap-0.5! rounded-2xl! py-3.5 text-left">
                <span>{busy === s.id ? "Running keeper…" : s.label}</span>
                <span className="text-[11px] font-normal opacity-70">{s.hint}</span>
              </Button>
            ))}
          </div>
        </div>
      )}

      {log.length > 0 && (
        <div className="animate-rise rounded-[28px] bg-ink p-5 font-mono text-xs text-white/80 sm:p-6">
          <p className="mb-3 text-[11px] uppercase tracking-[0.2em] text-white/45">Keeper log</p>
          {log.map((l, i) => (
            <p key={i} className="leading-relaxed">
              <span className="text-white/35">›</span> <span className={l.action.startsWith("settle_paid") ? "text-[#7ef0bb]" : "text-[#aab0ff]"}>{l.action}</span>{" "}
              {l.detail}
            </p>
          ))}
        </div>
      )}

      <SimNotice />
    </div>
  );
}
