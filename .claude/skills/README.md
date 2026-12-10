# Agent skills and MCP servers for this repo

Picked up automatically by Claude Code (and other agents that read `.claude/skills`).

| Skill | Source | Pinned |
|---|---|---|
| `coingecko` | `npx skills add coingecko/skills` | installed 2026-12-08 |
| `solana-dev` | github.com/solana-foundation/solana-dev-skill | commit a21c280 |

Update: `npx skills add coingecko/skills` / re-copy `skills/solana-dev` from the Solana repo.

MCP servers are in `/.mcp.json`:
- `coingecko-docs`: CoinGecko API docs search, no key.
- `coingecko`: CoinGecko Pro MCP. On first use run `/mcp` in Claude Code and authenticate in the browser. The key never goes into this repo.
- `solana-mcp`: Solana Developer MCP (docs and Anchor help), no key.

Claude Code asks once to approve project MCP servers from `.mcp.json`.
