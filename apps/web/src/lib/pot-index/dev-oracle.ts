/**
 * Devnet price oracle (decision 23). Since the Pyth Core upgrade, Hermes only answers with a paid
 * key, so on devnet the operator writes prices from public market data into the program's own
 * `DevPrice` accounts (PDA ["devprice", feed_id]) right before each transaction. The program reads
 * them with the same feed, age, posting-slot and confidence checks as a Pyth update; the mainnet
 * build never accepts them.
 *
 * Source order: CoinGecko (Pro key when COINGECKO_PRO_API_KEY is set, else the public API), then
 * Jupiter Price API for the Solana tokens it knows. The confidence band is a fixed 0.1% of the
 * price: these sources publish none.
 */
import { BN, type Program } from '@coral-xyz/anchor'
import { PublicKey, type TransactionInstruction } from '@solana/web3.js'
import registry from './assets.devnet.json'
import { feedIdToBytes, POT_INDEX_PROGRAM_ID } from './client'

/** `dev` (default): our DevPrice accounts. `pyth`: Pyth Hermes, needs an entitled PYTH_API_KEY. */
export const PRICE_SOURCE: 'dev' | 'pyth' = (process.env.POT_INDEX_PRICE_SOURCE ?? 'dev') === 'pyth' ? 'pyth' : 'dev'

export const DEV_EXPO = -8
const CONF_BPS = 10n // 0.1%

export function devPricePda(feedId: string): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from('devprice'), Buffer.from(feedIdToBytes(feedId))], POT_INDEX_PROGRAM_ID)[0]
}

// CoinGecko ids of the devnet test assets (they track the real asset).
const COINGECKO_IDS: Record<string, string> = {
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

// Mainnet mints for the Jupiter fallback.
const JUPITER_MINTS: Record<string, string> = {
  SOL: 'So11111111111111111111111111111111111111112',
  JITOSOL: 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn',
  PYTH: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3',
}

const FEED_TO_SYMBOL: Record<string, string> = Object.fromEntries(
  Object.values(registry.assets as Record<string, { symbol: string; feedId: string }>).map((a) => [a.feedId.toLowerCase(), a.symbol]),
)

/** Symbol of a feed id, from the registry or an explicit map (the init script passes its own). */
export function symbolForFeed(feedId: string, extra: Record<string, string> = {}): string | undefined {
  const f = feedId.toLowerCase()
  return extra[f] ?? FEED_TO_SYMBOL[f]
}

async function coingeckoUsd(symbols: string[]): Promise<Record<string, number>> {
  const ids = Array.from(new Set(symbols.map((s) => COINGECKO_IDS[s]).filter(Boolean)))
  if (!ids.length) return {}
  const key = process.env.COINGECKO_PRO_API_KEY
  const base = key ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3'
  const r = await fetch(`${base}/simple/price?ids=${ids.join(',')}&vs_currencies=usd`, {
    headers: { accept: 'application/json', ...(key ? { 'x-cg-pro-api-key': key } : {}) },
    cache: 'no-store',
  })
  if (!r.ok) throw new Error(`coingecko ${r.status}`)
  const j = (await r.json()) as Record<string, { usd?: number }>
  const out: Record<string, number> = {}
  for (const s of symbols) {
    const v = j[COINGECKO_IDS[s]]?.usd
    if (typeof v === 'number' && v > 0) out[s] = v
  }
  return out
}

async function jupiterUsd(symbols: string[]): Promise<Record<string, number>> {
  const want = symbols.filter((s) => JUPITER_MINTS[s])
  if (!want.length) return {}
  const r = await fetch(`https://lite-api.jup.ag/price/v3?ids=${want.map((s) => JUPITER_MINTS[s]).join(',')}`, { cache: 'no-store' })
  if (!r.ok) throw new Error(`jupiter ${r.status}`)
  const j = (await r.json()) as Record<string, { usdPrice?: number }>
  const out: Record<string, number> = {}
  for (const s of want) {
    const v = j[JUPITER_MINTS[s]]?.usdPrice
    if (typeof v === 'number' && v > 0) out[s] = v
  }
  return out
}

/** USD prices by symbol: CoinGecko first, Jupiter for what is missing. Throws if any is missing. */
export async function marketPricesUsd(symbols: string[]): Promise<Record<string, number>> {
  const uniq = Array.from(new Set(symbols))
  let got: Record<string, number> = {}
  try {
    got = await coingeckoUsd(uniq)
  } catch {
    got = {}
  }
  const missing = uniq.filter((s) => !got[s])
  if (missing.length) {
    try {
      got = { ...got, ...(await jupiterUsd(missing)) }
    } catch {
      /* reported below */
    }
  }
  const still = uniq.filter((s) => !got[s])
  if (still.length) throw new Error(`no market price for ${still.join(', ')}`)
  return got
}

/** Pyth-style integers for a USD price: mantissa at expo -8 and a 0.1% confidence band. */
export function toOracleInts(usd: number): { price: BN; conf: BN } {
  const price = BigInt(Math.round(usd * 1e8))
  if (price <= 0n) throw new Error('price must be positive')
  const conf = (price * CONF_BPS) / 10_000n
  return { price: new BN(price.toString()), conf: new BN(conf.toString()) }
}

/** `dev_post_price` instructions for `feedIds`, signed by `authority` (the price writer). */
export async function devPostPriceIxs(
  program: Program,
  authority: PublicKey,
  feedIds: string[],
  extraSymbols: Record<string, string> = {},
): Promise<TransactionInstruction[]> {
  const ids = Array.from(new Set(feedIds.map((f) => f.toLowerCase())))
  const syms = ids.map((f) => {
    const s = symbolForFeed(f, extraSymbols)
    if (!s) throw new Error(`unknown feed ${f}`)
    return s
  })
  const usd = await marketPricesUsd(syms)
  return Promise.all(
    ids.map((f, i) => {
      const { price, conf } = toOracleInts(usd[syms[i]])
      return program.methods
        .devPostPrice(price, conf, DEV_EXPO)
        .accounts({ authority, devPrice: devPricePda(f) })
        .instruction()
    }),
  )
}
