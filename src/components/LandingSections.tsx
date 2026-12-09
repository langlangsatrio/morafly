import Link from "next/link";
// import { FlowMap } from "./FlowMap";
import { AnyTokenCard, HowItWorks, PoolInvite, ResaleSection, TokenMarquee } from "./landing";
import { Reveal } from "./ui";

// Isi landing di bawah hero, dipakai bersama oleh homepage (/) dan varian /lp2 supaya keduanya selalu sama.
// Dirender sebagai fragmen: jarak antar section datang dari space-y pembungkus di halaman.

const ABOUT = [
  ["Parametric", "The payout is decided by flight data from two independent sources, not by paperwork or a claims desk."],
  ["Settled on Solana", "Policies, the pool and every payout run through a Solana program, so each one leaves a public record."],
  ["Yours to trade", "Every cover is a position. If your plans change, sell it to someone else before takeoff."],
];

export function LandingSections() {
  return (
    <>
      {/* Apa itu mora.fly: pernyataan besar, lalu tiga ciri dengan garis tipis di atasnya (tanpa kotak). */}
      <section className="-mt-8 sm:-mt-12">
        <Reveal>
          <p className="text-[13px] text-fog">What is mora.fly</p>
          <p className="display mt-4 max-w-4xl text-[28px] leading-[1.15] sm:text-[40px]">
            Flight delay cover that settles itself.{" "}
            <span className="text-ink/35">
              Cover your flight in about a minute. If it departs 60+ minutes late or gets cancelled, a Solana program pays you from a shared USDC
              pool. No claims, no adjusters, no waiting.
            </span>
          </p>
        </Reveal>
        <Reveal delay={120} className="mt-12 grid gap-8 sm:grid-cols-3 sm:gap-10">
          {ABOUT.map(([title, body]) => (
            <div key={title} className="border-t border-ink/[0.1] pt-5">
              <p className="font-medium">{title}</p>
              <p className="mt-2 text-sm leading-relaxed text-fog">{body}</p>
            </div>
          ))}
        </Reveal>
      </section>

      {/* Peta alur (pola harmonic.gg) disembunyikan dulu atas permintaan user (2026-12-09). Tampilkan lagi: buka komentar di bawah. */}
      {/* <FlowMap /> */}

      {/* Tiga angka. id="rules": tautan footer "Rules" mengarah ke sini. */}
      <section id="rules" className="grid scroll-mt-28 items-end gap-10 md:grid-cols-[1fr_1.2fr]">
        <Reveal>
          <p className="text-[13px] text-fog">Only one rule</p>
          <h2 className="display mt-3 text-4xl leading-[1.05] sm:text-5xl">
            60 minutes late?
            <br />
            <span className="text-jet-deep">The payout is automatic.</span>
          </h2>
        </Reveal>
        {/* Angka tanpa kotak, dipisah garis tipis. */}
        <Reveal delay={120} className="grid grid-cols-3 divide-x divide-ink/[0.08]">
          {[
            ["60 min", "trigger"],
            ["0", "claim forms"],
            ["~1 sec", "settlement"],
          ].map(([a, b]) => (
            <div key={b} className="px-4 first:pl-0 sm:px-8">
              <p className="display whitespace-nowrap text-3xl sm:text-5xl">{a}</p>
              <p className="mt-2 text-xs text-fog sm:text-sm">{b}</p>
            </div>
          ))}
        </Reveal>
      </section>

      <Reveal>
        <HowItWorks />
      </Reveal>

      {/* Token apa saja */}
      <section className="space-y-10">
        {/* Teks di kiri di dalam kartu, figur tukar token di kanan. */}
        <Reveal>
          <AnyTokenCard>
            <h2 className="display max-w-md text-[34px] leading-[1.05] sm:text-[42px]">Pay in anything. Get paid in anything.</h2>
            <p className="mt-4 max-w-sm text-[15px] leading-relaxed text-fog">
              Premiums are swapped to USDC on purchase. Payouts arrive in the token you pick, priced at the moment you get paid. The pool only
              ever holds USDC.
            </p>
          </AnyTokenCard>
        </Reveal>
        <Reveal>
          <TokenMarquee />
        </Reveal>
      </section>

      {/* Pasar sekunder: pita putih selebar layar (satu-satunya), listing di kiri dan teks di kanan. */}
      <div className="relative left-1/2 w-screen -translate-x-1/2 border-y border-ink/[0.06] bg-white py-20 sm:py-28">
        <Reveal className="mx-auto max-w-6xl px-4 sm:px-6">
          <ResaleSection flip />
        </Reveal>
      </div>

      {/* Ajakan untuk penyedia likuiditas */}
      <Reveal>
        <PoolInvite />
      </Reveal>

      {/* Penutup: kotak dengan latar lembut (seperti versi awal). */}
      <Reveal>
        <section className="relative overflow-hidden rounded-[32px] px-6 py-20 text-center sm:py-28">
          <div className="blob -left-10 top-0 h-80 w-80 bg-[#f8cf94]/80" />
          <div className="blob right-0 top-10 h-80 w-96 bg-[#ecc6b5]/80 [animation-delay:-6s]" />
          <div className="relative">
            <h2 className="display mx-auto max-w-2xl text-4xl leading-[1.05] sm:text-6xl">Make your next delay pay you.</h2>
            <p className="mx-auto mt-5 max-w-md text-fog">Cover takes about a minute.</p>
            <Link href="/buy" className="btn-ink mt-9 inline-flex h-12 items-center gap-2 rounded-full px-7 text-[15px] font-medium transition-all duration-300">
              Get covered <span aria-hidden>→</span>
            </Link>
          </div>
        </section>
      </Reveal>
    </>
  );
}
