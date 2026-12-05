# PotBot Long Tail Engine

Baseline: 1d091d29d3146a9b125dd626d830ffcd5085398c (2026-11-19). New hackathon work begins on this branch on December 5, 2026.

## Existing versus new
Existing: display quotes from Pyth/CoinGecko, token information, BAG execution and POTFolio devnet.
New: read-only Solana mint discovery adapter and API route using CoinGecko Onchain token and pool data.

## Controlled preview
Set COINGECKO_PRO_API_KEY in the server environment and LONG_TAIL_API_ENABLED=true only in a controlled preview with upstream access controls and rate limiting. Never commit credentials. By default the endpoint is disabled.
GET /api/long-tail/asset?mint=So11111111111111111111111111111111111111112

The response is analytics-only. Protocol eligibility is explicitly unverified. servedAt is response creation time, not the source price timestamp. Pool reserves must not be interpreted as executable liquidity. No changes to custody, oracle trust, or transaction execution.

## Verification pending
- Run repository build, lint and type-check.
- Validate API response schemas and plan entitlements against live CoinGecko.
- Test invalid mint, missing API key, 429, upstream timeout, malformed response, null fields and cache behavior.
- Add gateway rate limiting and review caching before enabling public access.

## Hackathon backlog
P0: discovery UI, 2–5 asset portfolio builder, weight validation, liquidity indicators, reproducible demo.
P1: historical simulation, risk factors, Jupiter read-only quote previews.
P2: further analytics and reviewed protocol integration.

## Mainnet gates
Shadow CTO and engineer review of account constraints, oracle freshness and confidence, mint/redeem invariants, keeper and CPI security, upgrade authority, monitoring and incident response. External audit and remediation before production custody changes. No mainnet deployment authorized by this branch.
