import { NextResponse } from 'next/server'
import { GARDEN_DEVNET_ASSETS } from '@/lib/garden/devnet-pots'
import { HYBRID_DEVNET_ASSETS } from '@/lib/garden/hybrid-devnet'
import { TOKEN_ABOUT } from '@/lib/pot-index/token-about'

/**
 * GET /api/pot-index/token-info?symbols=SOL,BTC
 * Market data for every asset a POTfolio can hold (price, 24h and 7d change, market cap, volume,
 * rank, logo) plus a one-line description. CoinGecko Pro when COINGECKO_PRO_API_KEY is set, the
 * public API otherwise; cached for 60 s. Devnet legs are test mints, so the card describes the real
 * asset the feed tracks.
 */
export const runtime = 'nodejs'
export const revalidate = 60

const BASE_IDS: Record<string, string> = {
  SOL: 'solana',
  BTC: 'bitcoin',
  ETH: 'ethereum',
  BNB: 'binancecoin',
  XRP: 'ripple',
  JITOSOL: 'jito-staked-sol',
  PYTH: 'pyth-network',
  DOGE: 'dogecoin',
  TSLAX: 'tesla-xstock',
  QQQX: 'nasdaq-xstock',
  JUP: 'jupiter-exchange-solana',
  BONK: 'bonk',
  WIF: 'dogwifcoin',
}

const IDS: Record<string, string> = { ...BASE_IDS }
for (const a of [...GARDEN_DEVNET_ASSETS, ...HYBRID_DEVNET_ASSETS]) IDS[a.symbol.toUpperCase()] = a.coingeckoId

export interface TokenInfo {
  symbol: string
  name: string
  image: string
  price: number
  change24h: number | null
  change7d: number | null
  marketCap: number | null
  volume24h: number | null
  rank: number | null
  url: string
  about: string | null
}

let cache: { at: number; data: Record<string, TokenInfo> } | null = null

type Row = { id: string; name: string; image: string; current_price: number; price_change_percentage_24h: number | null; price_change_percentage_7d_in_currency?: number | null; market_cap: number | null; total_volume: number | null; market_cap_rank: number | null }

async function load(): Promise<Record<string, TokenInfo>> {
  const key = process.env.COINGECKO_PRO_API_KEY
  const base = key ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3'
  const headers: Record<string, string> = { accept: 'application/json' }
  if (key) headers['x-cg-pro-api-key'] = key
  const ids = Array.from(new Set(Object.values(IDS))).join(',')
  const r = await fetch(`${base}/coins/markets?vs_currency=usd&ids=${ids}&per_page=250&price_change_percentage=24h,7d`, { headers, cache: 'no-store', signal: AbortSignal.timeout(8_000) })
  if (!r.ok) throw new Error(`coingecko ${r.status}`)
  const rows = (await r.json()) as Row[]
  const data: Record<string, TokenInfo> = {}
  for (const [sym, id] of Object.entries(IDS)) {
    const row = rows.find((x) => x.id === id)
    if (!row) continue
    data[sym] = {
      symbol: sym,
      name: row.name,
      image: row.image,
      price: row.current_price,
      change24h: row.price_change_percentage_24h,
      change7d: row.price_change_percentage_7d_in_currency ?? null,
      marketCap: row.market_cap,
      volume24h: row.total_volume,
      rank: row.market_cap_rank,
      url: `https://www.coingecko.com/en/coins/${id}`,
      about: TOKEN_ABOUT[sym] ?? null,
    }
  }
  return data
}

export async function GET(req: Request) {
  const want = (new URL(req.url).searchParams.get('symbols') ?? '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean)
  try {
    if (!cache || Date.now() - cache.at > 60_000) cache = { at: Date.now(), data: await load() }
  } catch (e) {
    // Keep serving the last good answer when CoinGecko hiccups.
    if (!cache) return NextResponse.json({ ok: false, tokens: {}, error: e instanceof Error ? e.message : String(e) }, { status: 200 })
  }
  const out: Record<string, TokenInfo> = {}
  for (const s of want.length ? want : Object.keys(cache!.data)) if (cache!.data[s]) out[s] = cache!.data[s]
  return NextResponse.json({ ok: true, tokens: out }, { headers: { 'cache-control': 'public, s-maxage=60, stale-while-revalidate=300' } })
}
