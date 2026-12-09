import type { AssetSnapshot, DataSource, PoolFlag, PoolInfo, TokenSafety } from './types'

/**
 * Pure mapping from CoinGecko Onchain (GeckoTerminal) JSON:API payloads to the Portfolio Lab shape.
 * Endpoints:
 *   GET /onchain/networks/solana/tokens/{address}
 *   GET /onchain/networks/solana/tokens/{address}/pools?include=dex
 * No network access here, so the same code maps live responses and the recorded snapshot.
 */

type Rec = Record<string, unknown>
export const obj = (v: unknown): Rec => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {})
export const str = (v: unknown): string | null => (typeof v === 'string' && v.length ? v : null)
/** CoinGecko sends most numbers as decimal strings; missing or negative values become null, never 0. */
export const num = (v: unknown): number | null => {
  if (typeof v !== 'number' && (typeof v !== 'string' || !v.trim())) return null
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : null
}

export class MappingError extends Error {}

export const POOL_RULES = {
  newPoolDays: 7,
  thinReserveUsd: 50_000,
  /** 24h volume below 0.2% of a reserve of $1M+ is unusual for a real market: verify before trusting it. */
  minTurnover: 0.002,
  turnoverCheckFromUsd: 1_000_000,
} as const

export function poolFlags(p: Pick<PoolInfo, 'reserveUsd' | 'volume24hUsd' | 'createdAt'>, observedAt: string): PoolFlag[] {
  const flags: PoolFlag[] = []
  const created = p.createdAt ? Date.parse(p.createdAt) : NaN
  const observed = Date.parse(observedAt)
  if (Number.isFinite(created) && Number.isFinite(observed) && observed - created < POOL_RULES.newPoolDays * 86_400_000) flags.push('new-pool')
  if (p.reserveUsd !== null && p.reserveUsd < POOL_RULES.thinReserveUsd) flags.push('thin-reserve')
  if (p.reserveUsd !== null && p.reserveUsd >= POOL_RULES.turnoverCheckFromUsd && (p.volume24hUsd ?? 0) / p.reserveUsd < POOL_RULES.minTurnover) flags.push('reserve-volume-mismatch')
  return flags
}

export function mapPools(raw: unknown, observedAt: string, limit = 10): PoolInfo[] {
  const r = obj(raw)
  if (!Array.isArray(r.data)) throw new MappingError('Invalid pool data')
  const dexNames = new Map<string, string>()
  if (Array.isArray(r.included)) {
    for (const inc of r.included) {
      const i = obj(inc)
      const id = str(i.id)
      const name = str(obj(i.attributes).name)
      if (i.type === 'dex' && id && name) dexNames.set(id, name)
    }
  }
  const pools: PoolInfo[] = []
  for (const p of r.data.slice(0, limit)) {
    const x = obj(obj(p).attributes)
    const address = str(x.address)
    if (!address) continue
    const dexId = str(obj(obj(obj(obj(p).relationships).dex).data).id)
    const base = {
      address,
      name: str(x.name),
      dex: dexId ? dexNames.get(dexId) ?? dexId : null,
      reserveUsd: num(x.reserve_in_usd),
      volume24hUsd: num(obj(x.volume_usd).h24),
      createdAt: str(x.pool_created_at),
    }
    pools.push({ ...base, flags: poolFlags(base, observedAt) })
  }
  return pools
}

const yesNo = (v: unknown): 'yes' | 'no' | null => (v === 'yes' || v === 'no' ? v : null)

/** GET /onchain/networks/solana/tokens/{address}/info. Returns null for anything that is not this mint's info. */
export function mapSafety(raw: unknown, mint: string): TokenSafety | null {
  const a = obj(obj(obj(raw).data).attributes)
  if (a.address !== mint) return null
  const holders = obj(a.holders)
  const gt = num(a.gt_score)
  return {
    gtScore: gt !== null && gt <= 100 ? gt : null,
    gtVerified: typeof a.gt_verified === 'boolean' ? a.gt_verified : null,
    mintAuthority: yesNo(a.mint_authority),
    freezeAuthority: yesNo(a.freeze_authority),
    isHoneypot: typeof a.is_honeypot === 'boolean' ? a.is_honeypot : null,
    holdersCount: num(holders.count),
    top10HoldersPct: num(obj(holders.distribution_percentage).top_10),
  }
}

export function mapAsset(
  mint: string,
  tokenRaw: unknown,
  poolsRaw: unknown,
  meta: { source: DataSource; observedAt: string; servedAt: string; cacheTtlSeconds: number },
  infoRaw: unknown = null,
): AssetSnapshot {
  const a = obj(obj(obj(tokenRaw).data).attributes)
  if (a.address !== mint) throw new MappingError('Market data mint mismatch')
  const decimals = typeof a.decimals === 'number' && Number.isInteger(a.decimals) ? a.decimals : null
  return {
    source: meta.source,
    network: 'solana',
    mint,
    name: str(a.name),
    symbol: str(a.symbol),
    decimals,
    priceUsd: num(a.price_usd),
    // null for unverified tokens per CoinGecko docs: shown as "n/a", never replaced by FDV.
    marketCapUsd: num(a.market_cap_usd),
    fdvUsd: num(a.fdv_usd),
    volume24hUsd: num(obj(a.volume_usd).h24),
    totalReserveUsd: num(a.total_reserve_in_usd),
    lastTradeTimestamp: num(a.last_trade_timestamp),
    pools: mapPools(poolsRaw, meta.observedAt),
    safety: infoRaw ? mapSafety(infoRaw, mint) : null,
    observedAt: meta.observedAt,
    servedAt: meta.servedAt,
    cacheTtlSeconds: meta.cacheTtlSeconds,
    protocolEligibility: 'unverified',
    usage: 'analytics-only',
  }
}
