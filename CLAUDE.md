# CLAUDE.md — PotBot v2 working memory

Read this first, every session. This is the operating context for Claude Code on this repo.
Source of truth is the code + `docs/`; if this file and the code disagree, trust the code and update this file.

## What this is (updated 20 Dec 2026)
PotBot — the index layer for tokenized assets on Solana. **POTfolio** (`packages/pot-index`, program
`pot_index`, Anchor 1.2) holds a basket of up to 5 assets (crypto, gold, tokenized stocks via Token-2022)
in program-owned vaults and mints one SPL index token. **BAG** (`apps/web/src/lib/bag`) is a one-click
basket bought through Jupiter into the user's wallet, in beta on mainnet. Monorepo (Turborepo + npm
workspaces). Owner: YD811 (Yehor). Site potbot.fun, app app.potbot.fun · MCP: `@potbot/mcp`.
POTfolio v2 devnet program: `GZFpJLLv16nWq6ktVDEbobABKWSxwa5hRTiH1cRWqVAK`.
The legacy group-trading vault (`packages/program`, `pot_vault`, Anchor 0.30, devnet `GJap…AmiK`) is
history: not the product, not going to mainnet. Sections below about governance/`execute_swap` describe it.

## 🔴 Right now — the one thing that matters
**POTfolio on Solana mainnet after an external audit (target March 2027).** Superteam NL grant
($1k): $500 received, $500 on mainnet-live.

Order of operations:
1. Freeze audit scope on a tagged commit (`docs/potfolio/audit-scope.md`, v2 section) once the
   mainnet price source is decided.
2. External audit, fixes, re-review. `packages/pot-index/test.sh` green in devnet and mainnet builds.
3. Fresh mainnet key (never the devnet deployer `64gam…`), Squads multisig, verified build.
4. One capped flagship basket, first deposit ours, raise caps in steps.

Open founder decisions (do not decide in code): mainnet price source, third multisig signer,
flagship basket and caps, fee model, launch date.

## ⛔ Do NOT (before mainnet is live)
- Don't add big new features unrelated to the POTfolio audit and mainnet (subscriptions, yield legs, pot_duel) — those are post-launch.
- Don't change on-chain account layouts without flagging migration impact first.
- Don't break mock mode (`apps/web/src/lib/mock-store.ts`) — judges/demos rely on it.
- Don't commit secrets/keypairs. Executor/mainnet keys stay out of git.

## How to work here
- **Plan before coding** on any program change: list file changes, new fields, account-size/migration
  impact, and error codes; wait for OK; then implement in small commits.
- Mirror any program change in `packages/sdk` (PDAs + IDL) and keep `apps/web` mock store working.
- Run `anchor build && anchor test` before declaring done. CI runs on push (`.github/workflows`).
- Branch `main`. Repo uses claude-squad (`.claude-squad-shared`).
- Use `context7` for current Anchor/Solana/Jupiter docs instead of relying on memory.

## Security model (current + planned)
Current: non-custodial PDAs, execution gated by votes + `maxSwapPct`/quorum/approval %. VaultMind 100/100.
Planned hardening (Morpho Vault V2 style) — ideally land before mainnet:
- Sentinel/guardian role: can freeze pot / cancel proposal, can NEVER withdraw.
- Timelock on risky governance param changes.
- Per-protocol / per-asset exposure caps enforced in execute_swap/execute_proposal.
See skill `solana-security-review` for the audit checklist.

## Map
```
apps/  web(Next14 DApp) · api(Hono backend) · potbot-mcp(MCP) · keeper(crank) · bot(Telegram) · landing
packages/ program(pot_vault, pot_duel) · sdk · ui
docs/ architecture/{overview,architecture,program,governance}.md · operations/{development,mock-mode,deploy}.md · integrations/mcp.md
supabase/migrations · skills/ · scripts/
```

## Key files
- `packages/program/programs/pot_vault/src/lib.rs` — program entry / instructions
- `packages/program/programs/pot_vault/src/state/{pot,proposal}.rs` — accounts
- `packages/sdk/src/{client.ts,pda.ts,idl/}` — SDK
- `apps/web/src/app/pots/[pubkey]/page.tsx` — pot detail (tabs)
- `apps/web/src/hooks/usePots.ts` — mock↔on-chain switch (`useIsProgramLive`)
- `apps/web/src/lib/{mock-store.ts,ai-agent.ts}` — demo state + AI rules
- `apps/api/*` — price oracle, PnL/APY, agent cron · `apps/keeper/*` — crank

## Commands
```
cd apps/web && npx next dev
cd packages/program && anchor build && anchor test
anchor keys list
anchor deploy --provider.cluster devnet   # mainnet: see docs/operations/deploy.md
npx @potbot/mcp
```

## Status legend (used across repo + site)
🟢 live/verifiable · 🟡 devnet · 🔵 Phase 2 Q3'26 · 🟣 Phase 3 Q4'26 · ⚪ vision

## Skills available for this project
`potbot-dev` (context) · `potbot-deploy` (mainnet) · `potbot-anchor` (program conventions) ·
`solana-security-review` (audit) · `potbot-mcp-tools` (MCP) · `potbot-content` (brand voice).
