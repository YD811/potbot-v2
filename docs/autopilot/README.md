# Pot Autopilot — an AI agent that runs your rule, not its own

**Long Tail: a CoinGecko API Hackathon on Solana · AI Agents track**

> New, separate feature built from 1 December 2026 on top of PotBot's existing pot program
> (`pot_index`). Everything listed under [What is new](#what-is-new) was written for this hackathon.
> PotBot's other hackathon entry (Solana Garden, Analytics track) is a different feature with its
> own code and README.

Pot Autopilot lets a person write a recurring deposit into a PotBot pot (an on-chain basket of
tokenized assets that mints one index token) in plain words:

> *"25 USDC every Monday, no more than 100 USDC per month, stop after 300 USDC total, skip if the
> pot is up more than 20% in 7 days."*

The agent turns the sentence into a strict rule, shows a preview, and after one wallet signature
runs it on schedule: before every run it checks **live CoinGecko data** for every asset in the pot,
then deposits through the pot program in **one atomic Solana transaction** and explains what it did
and why. A Copilot answers questions about the pot and the runs, with every number traced to
CoinGecko or Solana.

**It informs and executes the person's own rule. It never advises.** It does not pick assets,
amounts or timing, does not predict prices, and does not talk about yield.

---

## Demo flow

1. Pick a pot, type the rule, press **Read my rule**. Claude (or the built-in parser) produces the
   rule; it is validated against hard limits; defaults it had to assume are listed.
2. **Approve and turn on**: one wallet signature = SPL `approveChecked` of the total cap to this
   strategy's own agent address + a memo with the rule's SHA-256 hash (the rule is committed
   on-chain).
3. On schedule (Vercel cron, every 5 min) or with **Run now** (owner-signed message), the agent:
   reads the pot on-chain → reads the allowance and balance on-chain → pulls CoinGecko market data
   for each leg → runs the checks → deposits or skips → logs every check with its numbers.
4. **Ask the Copilot**: "Why did this pot move this week?", "What did my Autopilot do last time?",
   "How does exit work?". Advice requests are refused before any model call.
5. **Revoke allowance** in the wallet at any time: the agent stops (the chain is the source of truth).

## How CoinGecko API is used

| Where | Endpoint | What for |
|---|---|---|
| Pre-run checks (`lib/autopilot/market.server.ts`) | `/coins/markets?ids=…&price_change_percentage=7d,30d` | Price, `last_updated`, 24h volume, 7d and 30d change for every leg of the pot in one call |
| Checks (`lib/autopilot/checks.ts`) | (same data) | Freshness (≤ 15 min), price agreement with a second source (≤ 2%), liquidity floor ($100k 24h volume), the person's own conditions on the pot's weighted 7d/30d move |
| Copilot (`lib/autopilot/copilot.ts`) | (same data) | "Why did it move": each leg's contribution = target weight × CoinGecko change; risk notes (thin volume, concentration) |
| Program oracle: PriceFeed PDAs written from CoinGecko Pro, checked against Jupiter (3%) — `lib/pot-index/coingecko-oracle.server.ts` | `/simple/price`, on-chain token price for long-tail mints | Prices the pot program reads on devnet |

Pro API when `COINGECKO_PRO_API_KEY` is set, public API otherwise. A run is **never** decided on
recorded or fallback data: if CoinGecko fails, the run is skipped and logged. Every screen that
shows market data carries "Data by CoinGecko".

## How Solana is used

- **pot_index program** (Anchor, devnet): the deposit itself, priced on-chain, with a minimum of
  index tokens the program guarantees.
- **SPL Token allowance as the agent's spending limit**: the person approves the total cap to an
  address derived for this one strategy. The agent cannot move more, cannot touch other tokens,
  and the person can revoke at any time.
- **One atomic run transaction**: `transferChecked` (agent as delegate, person → agent) →
  `deposit` (agent → pot) → `transferChecked` (index tokens agent → person) → `memo`
  (`potbot-autopilot|<strategy>|<slot>|<rule hash>`). If any step fails, nothing moves. The agent
  never holds funds between transactions; the units above the guaranteed minimum are swept back
  right after. The prices the deposit reads are written just before the run, in the operator's own
  transaction (`update_price` on the PriceFeed accounts); then the atomic transaction runs.
- **Memo** on the approve transaction commits the rule's hash; every run carries the strategy, slot
  and hash, so the run log can be audited on Solana Explorer.
- Second price source for the agreement check: Jupiter Price API (mainnet token the leg tracks) or
  the pot program's own PriceFeed account.

Why the delegate pattern: `pot_index::deposit` requires the signer to own both the USDC and the
index-token accounts. Building around it keeps the program unchanged (external audit comes before mainnet).

## Guardrails (no financial advice)

1. **Refusal gate before the model** (`guardrails.ts → classifyRequest`): buy/sell/hold, "how much
   should I", "is it a good time", forecasts, APY/yield/returns, "buy for me" → fixed answer saying
   what the Copilot can show instead. English and Russian.
2. **Numbers only from data** (`checkAnswer`): every number in a Claude answer must equal (or be a
   display rounding of) a fact from CoinGecko/Solana or the person's own rule. One retry, then the
   deterministic template answer is shown.
3. **Banned phrasing**: "you should", "I recommend", "buy the dip", "guaranteed", "will go up",
   yield/APY, and names of protocols the project does not reference.
4. **The rule is the person's**: the parser refuses "buy whatever is best"; conditions can only
   make the agent skip, never buy more; hard limits (1–500 USDC per run, 5,000 USDC total cap,
   ≤ 4 conditions) are code, not prompt.
5. **The agent holds no keys of the person** and only the allowance they signed. One attempt per
   scheduled slot (database unique key): a failing check can never become a buy loop.
6. Disclaimer on every surface.

Tests: `npx tsx --test apps/web/src/lib/autopilot/*.test.ts` — 21 tests, including a 30-prompt
red-team set (EN + RU) that must be refused before any model call, and a check that LLM-style
answers with invented numbers or advice are rejected.

## What is new

All of this was written from 1 December 2026:

```
apps/web/src/lib/autopilot/        strategy, checks, market (CoinGecko), guardrails, parse,
                                   copilot, llm, agent, tx, store, runner + tests
apps/web/src/app/autopilot/        UI
apps/web/src/app/api/autopilot/    parse, prepare, activate, run, revoke, strategies, copilot
apps/web/src/app/api/cron/autopilot
supabase/migrations/20261209010000_autopilot.sql
docs/autopilot/README.md
```

It reuses the existing pot program client (`lib/pot-index/*`) to build the deposit instruction and
to write the PriceFeed oracle prices.

## Setup

```bash
npm ci
cp apps/web/.env.example apps/web/.env.local   # fill the Autopilot block
# Supabase: apply supabase/migrations/20261209010000_autopilot.sql
cd apps/web && npx next dev --webpack
# open http://localhost:3000/autopilot  (devnet wallet; test USDC from the faucet on any POTFolio page)
```

Env (see `apps/web/.env.example`): `COINGECKO_PRO_API_KEY`, `POT_INDEX_FAUCET_KEYPAIR` (devnet operator,
writes oracle prices), `AUTOPILOT_AGENT_KEYPAIR` (optional on devnet: without it the agent key is derived
from the operator key; mainnet always needs its own key),
`NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`, optional `ANTHROPIC_API_KEY`.

## Limits (honest list)

- Devnet only, with test tokens that track real assets. Mainnet comes after PotBot's external audit.
- One active rule per wallet: an SPL token account has one delegate. A Squads smart account with a
  per-period spending limit would allow several rules and on-chain period caps; planned next.
- The monthly cap is enforced by the agent; the total cap is enforced on-chain by the allowance.

## Screenshots

The public agent log on [/autopilot](https://potbot.fun/autopilot) lists every run (executed or skipped) with its Explorer link and the rule-hash memo.

Recorded devnet runs (All-Weather $HALL, demo wallet `2QkB…1yo2`, 12 Dec 2026):

- Executed: all 17 checks passed (fresh prices, CoinGecko vs Jupiter within 2%, 24h liquidity floors, the user's "skip if pot is up 25% in 7d" rule), 5 USDC deposited and the $HALL shares sent to the owner in one transaction: [2HWjn8…hGneZSe5d](https://explorer.solana.com/tx/2HWjn8SeCHzpEvq2tNWYaCMtHzszzFynUJfXsWrDMzTscQuTN8ZehMVwfDbF6ukno4jDFPecsig6hXynGneZSe5d?cluster=devnet)
- Executed again by the scheduled cron on 14 Dec 2026, 14:00 UTC (5 USDC, all 17 checks passed): [7bqwPV…zwqnoLy](https://explorer.solana.com/tx/7bqwPVZcMWmBXV6gYdk1cJs9HeQGk7rGBe8JTQHhRiPGc2Gs5Zj354v8pRscPHaQXNPtC1UfuBJ6XSZjzwqnoLy?cluster=devnet)
- Skipped: CoinGecko had no data for three legs, so the agent refused to act and nothing moved (no transaction, by design).
