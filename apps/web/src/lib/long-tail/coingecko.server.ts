import 'server-only'
import { PublicKey } from '@solana/web3.js'

type RecordValue = Record<string, unknown>
const obj = (v: unknown): RecordValue => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as RecordValue : {}
const str = (v: unknown): string | null => typeof v === 'string' && v.length ? v : null
const num = (v: unknown): number | null => {
  if (typeof v !== 'number' && (typeof v !== 'string' || !v.trim())) return null
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : null
}

export class MarketDataError extends Error {
  constructor(public readonly status: number, message: string) { super(message) }
}
export function normalizeMint(input: string): string {
  try { return new PublicKey(input).toBase58() } catch { throw new MarketDataError(400, 'Invalid Solana mint address') }
}

const cache = new Map<string, { expires: number; value: unknown }>()
const pending = new Map<string, Promise<unknown>>()
const TTL = 60_000
const LIMIT = 128
async function request(path: string): Promise<unknown> {
  const key = process.env.COINGECKO_PRO_API_KEY
  if (!key) throw new MarketDataError(503, 'Market data provider not configured')
  const hit = cache.get(path)
  if (hit && hit.expires > Date.now()) return hit.value
  const active = pending.get(path)
  if (active) return active
  if (pending.size >= 8) throw new MarketDataError(503, 'Market data service busy')
  const task = (async () => {
    let response: Response
    try {
      response = await fetch('https://pro-api.coingecko.com/api/v3/onchain/networks/solana/' + path, {
        headers: { accept: 'application/json', 'x-cg-pro-api-key': key },
        cache: 'no-store', signal: AbortSignal.timeout(8000),
      })
    } catch { throw new MarketDataError(503, 'Market data provider unavailable') }
    if (!response.ok) throw new MarketDataError(response.status === 404 ? 404 : response.status === 429 ? 429 : 503, 'Market data request failed')
    let value: unknown
    try { value = await response.json() } catch { throw new MarketDataError(502, 'Invalid market data response') }
    if (!('data' in obj(value))) throw new MarketDataError(502, 'Missing market data')
    if (cache.size >= LIMIT) cache.delete(cache.keys().next().value!)
    cache.set(path, { expires: Date.now() + TTL, value })
    return value
  })()
  pending.set(path, task)
  try { return await task } finally { pending.delete(path) }
}

export async function discoverAsset(input: string) {
  const mint = normalizeMint(input)
  const raw = obj(await request('tokens/' + mint))
  const a = obj(obj(raw.data).attributes)
  if (a.address !== mint) throw new MarketDataError(502, 'Market data mint mismatch')
  const poolRaw = obj(await request('tokens/' + mint + '/pools'))
  if (!Array.isArray(poolRaw.data)) throw new MarketDataError(502, 'Invalid pool data')
  const pools = poolRaw.data.slice(0, 10).map(p => {
    const x = obj(obj(p).attributes)
    return { address: str(x.address), name: str(x.name), reserveUsd: num(x.reserve_in_usd), volume24hUsd: num(obj(x.volume_usd).h24) }
  }).filter(p => p.address !== null)
  return {
    source: 'coingecko-onchain' as const, network: 'solana' as const, mint,
    name: str(a.name), symbol: str(a.symbol), priceUsd: num(a.price_usd),
    marketCapUsd: num(a.market_cap_usd), volume24hUsd: num(obj(a.volume_usd).h24),
    totalReserveUsd: num(a.total_reserve_in_usd), lastTradeTimestamp: num(a.last_trade_timestamp),
    pools, servedAt: new Date().toISOString(), cacheTtlSeconds: TTL / 1000,
    protocolEligibility: 'unverified' as const, usage: 'analytics-only' as const,
  }
}
