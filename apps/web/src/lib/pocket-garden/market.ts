/** Market data shapes and plain-English insight for Pocket Garden. Pure, shared by server and client. */

export interface CoinMarket {
  id: string
  symbol: string
  name: string
  image?: string
  current_price: number
  price_change_percentage_24h_in_currency: number | null
  price_change_percentage_7d_in_currency: number | null
  price_change_percentage_30d_in_currency: number | null
  last_updated: string
  sparkline: number[]
}

export interface MarketPayload {
  mode: 'live' | 'snapshot'
  capturedAt: string
  /** keyed by pot-index asset symbol (SOL, BTC, TSLAX ...) */
  bySymbol: Record<string, CoinMarket>
}

/** CoinGecko ids of the pot-index assets (devnet test assets track the real asset). */
export const COINGECKO_IDS: Record<string, string> = {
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
}

export interface LegWeight {
  symbol: string
  weightBps: number
}

export interface PotMove {
  /** weighted change of the basket, percent */
  change24h: number | null
  change7d: number | null
  /** the leg that moved the basket most over 7 days (by weight × move) */
  topMover: { symbol: string; name: string; change7d: number } | null
  /** weighted 7d sparkline of the basket, normalised to 100 at the start */
  sparkline: number[]
  line: string
}

function weighted(legs: LegWeight[], m: Record<string, CoinMarket>, pick: (c: CoinMarket) => number | null): number | null {
  let sum = 0
  let w = 0
  for (const l of legs) {
    const c = m[l.symbol]
    const v = c ? pick(c) : null
    if (v == null || !Number.isFinite(v)) continue
    sum += v * l.weightBps
    w += l.weightBps
  }
  return w > 0 ? sum / w : null
}

const fmt = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`

/** How the pot's basket moved, and one sentence a newcomer can read. */
export function potMove(legs: LegWeight[], m: Record<string, CoinMarket>): PotMove {
  const change24h = weighted(legs, m, (c) => c.price_change_percentage_24h_in_currency)
  const change7d = weighted(legs, m, (c) => c.price_change_percentage_7d_in_currency)
  let topMover: PotMove['topMover'] = null
  let best = 0
  for (const l of legs) {
    const c = m[l.symbol]
    const v = c?.price_change_percentage_7d_in_currency
    if (c && v != null && Math.abs(v * l.weightBps) > best) {
      best = Math.abs(v * l.weightBps)
      topMover = { symbol: l.symbol, name: c.name, change7d: v }
    }
  }
  const n = Math.min(...legs.map((l) => m[l.symbol]?.sparkline.length ?? Infinity))
  const sparkline: number[] = []
  if (Number.isFinite(n) && n > 1) {
    for (let i = 0; i < n; i++) {
      let s = 0
      let w = 0
      for (const l of legs) {
        const sp = m[l.symbol]!.sparkline
        if (!(sp[0] > 0)) continue
        s += (sp[i] / sp[0]) * 100 * l.weightBps
        w += l.weightBps
      }
      sparkline.push(w > 0 ? s / w : 100)
    }
  }
  let line = 'No market data for this pot yet.'
  if (change7d != null) {
    const dir = change7d > 1 ? 'up' : change7d < -1 ? 'down' : 'about flat'
    line = `This week the assets in this pot are ${dir} (${fmt(change7d)})`
    line += topMover ? `, mostly because of ${topMover.name} (${fmt(topMover.change7d)}).` : '.'
  }
  return { change24h, change7d, topMover, sparkline, line }
}
