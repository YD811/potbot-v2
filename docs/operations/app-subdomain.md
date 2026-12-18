# app.potbot.fun: site and app on separate hosts

One Vercel project (`potbot-v2`), one Next app (`apps/web`). `src/proxy.ts` routes by host:

| Request | Result |
|---|---|
| `potbot.fun/<app route>` | 307 → `app.potbot.fun/<same path>?<same query>` |
| `app.potbot.fun/` | 307 → `app.potbot.fun/portfolios` |
| `app.potbot.fun/<site route>` | 307 → `potbot.fun/<same path>` |
| `/api/*`, `/actions.json`, `/_next/*`, files, OG images | served on every host, never redirected |
| previews, `*.vercel.app`, localhost | never redirected |

App routes are listed in `src/lib/hosts.ts` (`APP_PATHS`): `/portfolios`, `/bag`, `/dashboard`, `/autopilot`, `/grow`, `/name`, `/lab`, `/admin` and the legacy v2 paths. Everything else is the site.

The split is **off** until `NEXT_PUBLIC_APP_ORIGIN` is set, so merging the code changes nothing.

## Turning it on
1. Vercel → project `potbot-v2` → Domains → add `app.potbot.fun` (CNAME `cname.vercel-dns.com` at the DNS host). Wait for it to verify.
2. Privy dashboard → allowed origins: add `https://app.potbot.fun`. Same for any RPC provider with a domain allowlist.
3. Vercel → Environment Variables → Production: `NEXT_PUBLIC_APP_ORIGIN=https://app.potbot.fun`. Redeploy (it is inlined at build time).
4. Check: `curl -sI https://potbot.fun/portfolios` → 307 to app; `curl -sI https://potbot.fun/api/health` → 200; `https://potbot.fun/actions.json` → 200; open a BAG invite link and a POTfolio share link.
5. After a week without issues, change `STATUS` in `src/proxy.ts` to 308.

## Rollback
Remove `NEXT_PUBLIC_APP_ORIGIN` and redeploy. Redirects are 307, so browsers don't cache them.

## Known side effects
- Wallet connections and localStorage are per origin: users reconnect the wallet once on app.potbot.fun, and mock-mode demo state from potbot.fun does not carry over.
- Old share links (`potbot.fun/portfolios/...`, `potbot.fun/bag/...`, X posts, submissions) keep working through the redirect.
