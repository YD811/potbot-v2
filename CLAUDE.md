# CLAUDE.md — PotBot v2 working memory

Read this first, every session. This is the operating context for Claude Code on this repo.
Source of truth is the code + `docs/`; if this file and the code disagree, trust the code and update this file.

## What this is
PotBot — any basket of tokenized assets as one token on Solana. Monorepo (Turborepo + npm workspaces).
Owner: YD811 (Yehor). Site potbot.fun, app app.potbot.fun (one Vercel project, host split in
`apps/web/src/proxy.ts`, runbook `docs/operations/app-subdomain.md`). MCP: `@potbot/mcp`.

Two products today:
- **BAG** — live on Solana mainnet, unaudited beta. One buy through Jupiter straight into the user's
  wallet; holds nothing. Code `apps/web/src/lib/bag`, `apps/web/src/app/bag`, docs `docs/bag`.
- **POTfolio** — program `pot_index` v2 (`packages/pot-index`, Anchor 1.2), devnet
  `GZFpJLLv16nWq6ktVDEbobABKWSxwa5hRTiH1cRWqVAK`. Holds the basket in PDA vaults, mints one index token,
  no withdraw instruction. Mainnet only after an external audit. Docs `docs/potfolio`.
The older governed-vault program `pot_vault` (`packages/program`, Anchor 0.30, Solana Frontier) is legacy.

## 🔴 Right now
Path to POTfolio mainnet: external audit of `pot_index` (scope `docs/potfolio/audit-scope.md`) →
fresh mainnet program address, verified build → multisig on upgrade authority, admin and asset
registration → one capped flagship POTfolio → caps lift. Public checklist: potbot.fun/security.
Site must stay honest about this: BAG = mainnet beta, POTfolio = devnet until the audit.

## ⛔ Do NOT
- Don't change on-chain account layouts without flagging migration impact first.
- Don't promise yield or returns anywhere. Don't mention Drift. No made-up numbers or partners.
- Don't commit secrets/keypairs. Mainnet keys never touch devnet machines or git.
- Code in branches; PRs merge and prod deploys only after YD says yes.

## How to work here
- **Plan before coding** on any program change: list file changes, new fields, account-size/migration
  impact, and error codes; wait for OK; then implement in small commits.
- `pot_index`: run `packages/pot-index/test.sh` (LiteSVM, mainnet + devnet builds) before declaring done.
- Web: `cd apps/web && npm run type-check && npm run build`. CI runs on push (`.github/workflows`).
- Site copy must match `/status`, `/security` and `docs/product/FEATURE_STATUS.md`.
- Use `context7` for current Anchor/Solana/Jupiter docs instead of relying on memory.

## Security model
`pot_index`: assets in program-owned accounts, no withdraw instruction; exit in kind needs no oracle,
no keeper and cannot be paused; keepers trade only toward target weights, capped per trade, priced
against the oracle; a leg paused or frozen by its issuer becomes a claim (`claim_leg`) instead of blocking
exit. Every finding and
its status: `docs/potfolio/security.md`. See skill `solana-security-review` for the audit checklist.

## Map
```
apps/  web (Next, site + app) · potbot-mcp (MCP) · keeper · bot (Telegram) · api (legacy) · landing (stale, not deployed)
packages/ pot-index (POTfolio program) · program (legacy pot_vault, pot_duel) · sdk · ui
docs/ potfolio/ · bag/ · long-tail/ · autopilot/ · pocket-garden/ · operations/ · product/FEATURE_STATUS.md
supabase/migrations · skills/ · scripts/
```

## Key files
- `packages/pot-index/programs/pot_index/src/{lib.rs,instructions/,state.rs,oracle.rs}` — POTfolio program
- `apps/web/src/lib/pot-index/` — web client, registry (`POT_INDEX_SETTINGS`), transactions
- `apps/web/src/components/v3/LandingV3.tsx` — home page · `apps/web/src/app/layout.tsx` — nav + footer
- `apps/web/src/app/{status,security,terms,privacy,docs,faq}/page.tsx` — public facts and legal pages
- `apps/web/src/lib/hosts.ts` + `src/proxy.ts` — site/app host split
- `apps/web/src/lib/bag/` — BAG (Jupiter Swap V2, points)

## Commands
```
cd apps/web && npx next dev
cd apps/web && npm run type-check && npm run build
cd packages/pot-index && ./test.sh
npx @potbot/mcp
```

## Status legend (used across repo + site)
🟢 live/verifiable · 🟡 devnet · 🔵 after audit · ⚪ vision

## Skills available for this project
`potbot-dev` (context) · `potbot-deploy` (mainnet) · `potbot-anchor` (program conventions) ·
`solana-security-review` (audit) · `potbot-mcp-tools` (MCP) · `potbot-content` (brand voice).
