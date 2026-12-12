# mora.fly

**Onchain flight delay protection on Solana.** Cover your flight before you fly. If it lands in the "60+ minutes late or cancelled" bucket, the full payout goes to your wallet automatically, in the token you picked. Pay with any token you hold; the shared pool only keeps USDC.

*Mora* is Latin for "delay".

Built for the **Superteam × CoinGecko Long Tail hackathon**, Consumer Apps track.

| | |
|---|---|
| Live app | [morafly.vercel.app](https://morafly.vercel.app) (Solana devnet) |
| Demo video (2:19) | [x.com/langlangsatrio/status/2131781338357436588](https://x.com/langlangsatrio/status/2131781338357436588) |
| Solana program (devnet) | [`AniwQTYNkp4Y3QmWattzLTX4KhwG3HHgS6dePv8L8utn`](https://explorer.solana.com/address/AniwQTYNkp4Y3QmWattzLTX4KhwG3HHgS6dePv8L8utn?cluster=devnet) |

## Screenshots

| | |
|---|---|
| ![Home: a delayed flight paid out in WIF](docs/screenshots/1-home.png) | ![Pay step: pay with any token, choose the payout token, live CoinGecko prices](docs/screenshots/2-buy-pay-any-token.png) |
| **Home.** The hero cycles through example flights and payouts in different tokens. | **Pay step.** Pick the token you pay with and the token you are paid in. Prices come from the CoinGecko API. |
| ![Policy page: boarding pass with live delay meter](docs/screenshots/3-policy.png) | ![Resale market with price history per flight](docs/screenshots/4-market.png) |
| **Policy page.** A boarding pass with a live delay meter. The 60-minute mark triggers the payout. | **Cover market.** Travelers whose plans changed resell their cover. Listings are grouped per flight with price history. |

The policy and market screenshots use the sample listings that the app shows in simulation mode (labelled "Sample" in the UI).

## The problem

Flight delays are common and annoying, and claiming compensation is slow: forms, receipts, weeks of waiting, often a rejection. mora.fly makes it one rule anyone can understand:

> **60+ minutes late or cancelled → full payout, automatically.** Under 60 minutes → no payout.

There is no claim form. A keeper watches the flight, writes its status to the Solana program, and the program pays the policy owner.

## How it works

1. **Find your flight.** Enter a flight number and date. Real schedules come from AirLabs (aviationstack as backup).
2. **Prove you have a ticket.** Upload the airline or travel-agency e-ticket email (`.eml`). Its DKIM signature is verified, so only real tickets can be covered, and one ticket buys at most one policy.
3. **Pick a premium.** The price comes from route delay history and the weather forecast (Open-Meteo). A bigger premium gives a bigger payout. The multiplier is set per route so that about 70% of premiums return as payouts on average.
4. **Pay with any token, get paid in any token.** Pay in SOL, BONK, WIF, JUP and other liquid Solana tokens. The payment is swapped to USDC. The payout is fixed in USDC and converted to your chosen token at the price on payout day.
5. **Wait.** If the flight is 60+ minutes late or cancelled, the payout is sent automatically. If it departs on time, the policy closes.
6. **Changed your plans? Sell your cover.** Active policies can be listed on the resale market and bought by anyone, until 24 hours before departure.

Liquidity providers fund the shared USDC pool on the **Pool** page and earn the premiums that are not paid out.

## Built during the hackathon

This is a new project. All code in this repository was written during the hackathon, starting 4 December 2026: the Anchor program, the web app, the keeper, the e-ticket verifier and the resale market.

## How CoinGecko API is used

CoinGecko is the price layer of the product. Without it, "pay with any token, get paid in any token" would not work.

| Where | What CoinGecko data does |
|---|---|
| **Pay and payout token picker** (`/buy`, `CoverWidget`) | Shows each token's live USD price, so the traveler sees what they pay and what the payout is worth in their token today. |
| **Signed quotes** (`/api/quote`) | Converts the USDC premium into the amount of the pay token, plus a slippage buffer. Money paths only accept a price that is at most 60 seconds old. If no fresh price is available, the quote is refused. |
| **Token eligibility filter** | Only tokens with at least $100k 24h volume and $250k liquidity can be used to pay or be paid. This protects travelers from thin memecoin markets. |
| **Payout in your token** | At payout time the keeper reads the current CoinGecko price and calls `settle_policy_in_token`: in one transaction the vault releases the USDC payout and the policy owner receives payout ÷ price in their chosen token. The policy page shows "Delivered as N tWIF at $x". |
| **Devnet swap desk** | Devnet has no market for BONK or WIF, so a swap desk stands in for Jupiter. It exchanges test tokens (tBONK, tWIF, …) at the live CoinGecko price of the real token: the buyer pays exactly premium ÷ price, and the payout is payout ÷ price. |
| **Landing page** | Live prices in the hero payout card and the token swap example. |

**Endpoint:** onchain DEX data, `GET /onchain/networks/solana/tokens/multi/{addresses}`. One call returns every candidate token at once (`price_usd`, `volume_usd.h24`, `total_reserve_in_usd`, `image_url`). The client is in [`src/lib/coingecko.ts`](src/lib/coingecko.ts).

**Using the quota carefully:** results are cached in memory and in Postgres (`ApiCache`), so all server instances share one snapshot (10 minutes for display, 60 seconds for money). Concurrent requests share one in-flight call. A daily call cap applies (`COINGECKO_MAX_PER_DAY`). Without an API key, the app shows clearly labelled offline example prices.

**Attribution:** every screen that shows CoinGecko prices carries "Data powered by CoinGecko" with the official logo and a link to the CoinGecko API, following the attribution guide.

## How Solana is used

mora.fly is a Solana program plus a web app that talks to it. Deployed on devnet.

**Anchor program** ([`program/programs/mora`](program/programs/mora), Anchor 0.32.1):

- **Accounts:** `Pool`, `LpPosition`, `Flight`, `Policy`, `Listing` (all PDAs).
- **12 instructions:** `initialize_pool`, `update_config`, `deposit_lp`, `request_withdraw`, `withdraw_lp`, `create_policy`, `update_flight`, `settle_policy`, `settle_policy_in_token`, `list_policy`, `cancel_listing`, `buy_listing`.
- **Signed quotes:** the server signs a 169-byte quote (flight, departure time, premium, payout, multiplier, ticket hash, buyer, payout token, expiry). The program checks it through the Ed25519 instruction placed right before `create_policy`, so the price cannot be edited client-side.
- **Automatic settlement:** the keeper can only call `update_flight`. `settle_policy` can be called by anyone, and the USDC always goes to the current policy owner. A 10% protocol fee goes to the treasury.
- **Payout in the chosen token:** `settle_policy_in_token(amount_out)` is keeper-only. In one instruction the vault pays the USDC payout to the keeper and the keeper sends `amount_out` of the policy's payout token to the current owner. The pool's books change exactly as in a USDC payout. For one hour after the last flight update, only the keeper can settle such a policy in USDC instead; after that anyone can, so the owner is still paid if the keeper is down.
- **USDC vault:** premiums go into a pool vault. Payouts are reserved ("locked") when a policy is sold, so the pool can always pay what it owes.
- **Resale market:** `list_policy` / `buy_listing(expected_price)` transfer only `policy.owner`. The vault and the pool's risk are unchanged. 1% fee. Trading stops once any delay is recorded, and 24 hours before departure.
- **Market page:** search by flight number or airport (debounced), filters (good deals priced under fair value, has sales), five sort orders and pagination, all computed on the server (`/api/market?q=&filter=&sort=&page=`) and kept in the URL. Reading every listing takes several RPC calls, so the result is cached for 10 seconds and shared across serverless instances through Redis (Upstash REST, optional; without it the cache is per instance).
- **Liquidity providers:** share-based deposits, with a withdrawal cooldown executed by the keeper so LPs cannot exit right before a known loss.
- **29 tests** on a local validator ([`program/tests/mora.test.ts`](program/tests/mora.test.ts)).

**Web app:** Solana wallet adapter for connecting and signing. In chain mode every action (buy, list, buy a listing, deposit, withdraw) is a transaction signed by the user's wallet. Transactions are relayed through `/api/tx/send`, which only accepts transactions for this program, so the RPC URL never reaches the browser. Token swaps go through Jupiter on mainnet (`SWAP_MODE=jupiter`). On devnet (`SWAP_MODE=desk`) the swap desk does it inside the same transaction: the buyer's test tokens go to the desk, the desk mints the premium in test USDC, and `create_policy` takes it. The wallet signs first; `/api/tx/send` adds the desk's signature only for the exact instructions the server built for that quote.

**Devnet addresses**

| | Address |
|---|---|
| Program | `AniwQTYNkp4Y3QmWattzLTX4KhwG3HHgS6dePv8L8utn` |
| Pool | `w3vN7p4KjaxxaSW5iMcV7DYKBABndEf2EUQxLA4Jp4b` |
| Test USDC mint | `Db9pvhRanxJd1ghcNXuLNp2Uj3uXD7CcbAfSCPPzFNKY` |
| tBONK (test BONK) | `EHV3MjmLo3amr4UBLw2x6nX9zSik2yL7tZK2uWMGXk5u` |
| tWIF (test WIF) | `ktgLHJCUCNsbBuEfAn3pHRCiM6PvTB9vkfMZTB7AmWZ` |
| tJUP (test JUP) | `F8LUE6a8tUsTQsGxdAqGdPk7qUHiFxTDcwLTZzbftDCB` |
| tPOPCAT (test POPCAT) | `GGM1oR4ZayzVxEnoKmYFP2QnjRh1KuQnFApmcLVvCQHz` |
| tTRUMP (test TRUMP) | `7cnLreT6t8qxqjiwUf3EtMaJvNZtTcDyznFrmnUiehNG` |
| tMEW (test MEW) | `DSuDKqBwxr1etsnVK6oMkxSk5cZTojUd8yAnpQXvSTSF` |
| tFARTCOIN (test FARTCOIN) | `7c3gJmr1nWazjgeP5VM5nCLEcUWxWqz6xWYtECFSEmFU` |
| tJTO (test JTO) | `wSXZfJ5Zh4XkAuFVetJaYcwi5JuFKjP5YykjZ3VV47S` |

## Run it locally

Requirements: Node.js 22+ and PostgreSQL 15+.

```bash
git clone https://github.com/langlangsatrio/morafly.git
cd morafly
npm install
cp .env.example .env.local
```

Create a database. Any Postgres works: point `DATABASE_URL` in `.env.local` at it. To match the default URL (`postgresql://mora@localhost:5544/mora`) with a throwaway local cluster:

```bash
initdb -D .data/pg -U mora --auth=trust
pg_ctl -D .data/pg -l .data/pg.log -o "-p 5544 -k /tmp" start
createdb -h /tmp -p 5544 -U mora mora
```

Then:

```bash
npm run keys          # fills ADMIN_TOKEN, quote signer, keeper key and demo DKIM key in .env.local
npm run db:migrate    # creates the tables
npm run db:seed       # route delay statistics used for pricing
npm run dev           # http://localhost:3000
```

Optional keys in `.env.local` (the app runs without them):

- `COINGECKO_API_KEY` (+ `COINGECKO_PLAN=pro` or `demo`): live token prices. Without it, labelled example prices are used.
- `AIRLABS_API_KEY`, `AVIATIONSTACK_API_KEY`: real flight search and status. The demo flight below needs neither.

`.env.example` documents every variable. It contains no real keys.

### Try it as a judge (about 2 minutes)

With `DEMO_MODE=true` (the default):

1. Open `/buy` and click **Try a demo flight**. A test flight (`ZZ…`) leaving in 3 hours is created.
2. At the e-ticket step click **Use a demo e-ticket**. It is a DKIM-signed demo email, checked by the same verifier as real airline emails.
3. Pick a premium and connect a Solana wallet (set to devnet). Press **Get test tokens**: it sends 200 test USDC, about $50 each of tBONK, tWIF and tJUP, and a little SOL for fees. Choose the token you pay with and the token you want to be paid in, then pay.
4. On the policy page use **Demo controls** (for example "Delay 65 min" or "Cancel flight"). They go through the same path as real data: keeper → `update_flight` → `settle_policy_in_token` (or `settle_policy` for USDC). The payout arrives in your wallet in the token you chose.
5. Open **Market** to list the policy for resale, and **Pool** to add liquidity.
6. Open **Activity** to see every amount that left or reached the wallet: premiums paid (in the token you paid with), resale sales and purchases, payouts in your token, refunds and pool deposits. Each row links to its transaction. `/activity?wallet=<address>` shows any address without connecting a wallet.

Run the background keeper with `npm run keeper`, or press **Run keeper now** in `/admin` (uses `ADMIN_TOKEN` from `.env.local`).

### Ledger modes

| `LEDGER_MODE` | What runs |
|---|---|
| `sim` (default) | Accounts are stored in Postgres using the same rules as the program (`src/lib/ledger/rules.ts`). The wallet signs messages. Fastest way to try the app. |
| `chain` | Uses the Anchor program. The web app reads accounts onchain and builds transactions (`src/lib/ledger/chain.ts`). |

### Against devnet

```bash
npm run build && npm run start:devnet   # web app on :3300 against the devnet program
npm run keeper:devnet                   # keeper for devnet (separate process)
```

`start:devnet` reads `.env.chain.devnet.local` (written by `npm run chain:setup:devnet`). In chain + demo mode, **Get test tokens** gives a wallet 200 test USDC, about $50 each of tBONK, tWIF and tJUP, and 0.02 SOL. The test tokens are created by `npm run tokens:setup:devnet` (addresses in `src/lib/testTokens.devnet.json`). `PAY=BONK PAYOUT=WIF npm run demo:devnet` runs the whole flow from the command line. The Activity page is filled as transactions go through the server and the keeper; `npm run activity:backfill:devnet` fills it from older on-chain history. The public devnet RPC often returns 429; set `SOLANA_RPC_URL` to a private devnet RPC for smoother demos.

### Deploy on Vercel

1. Import the GitHub repo in Vercel. The Next.js preset works as is (`npm run build`; `postinstall` runs `prisma generate`).
2. Add the environment variables: the same keys as `.env.example`, with the values from `.env.local` and, for devnet, the overrides from `.env.chain.devnet.local` (`LEDGER_MODE=chain`, `SOLANA_RPC_URL`, `PROGRAM_ID`, `USDC_MINT`, `DEMO_USDC_MINT_AUTHORITY`). Use the pooled Neon URL for `DATABASE_URL`.
3. Optional: `SITE_URL=https://your-domain` once a custom domain is attached. Without it, canonical URLs, the sitemap and share images use Vercel's production domain.
4. Apply migrations from your machine whenever the schema changes: `npx prisma migrate deploy` (uses `DATABASE_URL_UNPOOLED`).
5. The keeper is a long-running loop, so it does not run on Vercel. Either run `npm run keeper:devnet` on any machine, or point a cron service at `POST /api/admin/keeper` with the `x-admin-token` header. The demo buttons settle test flights directly, so judging does not depend on it.

### Program build and tests

```bash
npm run program:build   # build .so + IDL and copy the IDL to src/idl (needs anchor 0.32.1)
npm run program:test    # 29 tests on a local validator
npm run smoke           # end-to-end API test in sim mode (server must be running)
```

Build note: recent Solana crates use Rust edition 2024, so `program/build.sh` uses platform-tools `v1.53` and targets **SBPF v3**. Devnet has SIMD-0500 active and only accepts SBPF v3 deploys, so deploys and the local validator use Agave 4.4.2 in `.data/agave-v4.4.2/`.

## Project structure

```
src/app/            pages (/ /buy /policy/[id] /policies /activity /market /pool /admin) and API routes
src/components/     CoverWidget (buy flow), PolicyCard, market and pool UI, wallet provider
src/lib/coingecko.ts  CoinGecko client: prices, eligibility filter, shared cache
src/lib/desk.ts     devnet swap desk: pay and payout in test tokens at CoinGecko prices
src/lib/ledger/     rules (same as the program), sim (Postgres), chain (Anchor client)
src/lib/ticket/     e-ticket DKIM verification and parsers
src/lib/flights/    flight data sources: demo, AirLabs, aviationstack
src/lib/keeper.ts   one keeper round: fetch flight status, update_flight, settle
src/idl/mora.json   program IDL used by the web app
program/            Anchor program and tests
scripts/            key generation, seeding, keeper, devnet setup, smoke tests
```

## Security

- No keys in the repo. All keys (CoinGecko, flight APIs, quote signer, keeper, RPC) live in server env only, never with a `NEXT_PUBLIC_` prefix.
- The relay `/api/tx/send` only forwards transactions that call this program. The browser checks every server-built transaction (fee payer = own wallet, known programs) before asking for a signature.
- Public endpoints are rate-limited per IP, and expensive ones also have daily global caps. E-ticket emails are not stored, only their hash.
- Every external call (CoinGecko, AirLabs, aviationstack, Jupiter) has a 10-second timeout.

## Known limitations

- On devnet the swap desk stands in for a market. It trusts the server's CoinGecko price and mints test tokens, so it shows the flow, not real liquidity. On mainnet, buying the payout token through Jupiter at settle time is not built yet, so mainnet payouts would be in USDC.
- Paying in SOL is not offered on devnet (there is no test version of it); USDC and the eight test tokens are.
- A dedicated e-ticket parser exists for Traveloka emails. Other issuers use a generic parser that requires the flight number and date in the signed email body. PDF tickets are refused because a PDF carries no issuer signature.
- Route delay statistics are seeded estimates (`scripts/seed.ts`).
