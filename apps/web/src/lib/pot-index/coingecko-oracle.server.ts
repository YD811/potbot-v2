/**
 * CoinGecko as the price layer of pot_index. Server only (web routes and Node scripts): it reads
 * COINGECKO_PRO_API_KEY and the oracle authority key, neither of which may reach a browser.
 *
 * Fresh Pyth updates come from Hermes, which needs a paid key. Instead, the oracle authority
 * (`Config.oracle_authority`) writes CoinGecko prices into the program's own `PriceFeed` accounts
 * (PDA ["price", feed_id]) with `update_price`, and every pricing instruction reads them with the
 * same feed, age, posting-slot and confidence checks as a Pyth update. The mainnet build of the
 * program accepts none of this.
 *
 * What this file owns:
 * - the one map from feed id to its CoinGecko source (a coin id for majors, a Solana mint for
 *   long-tail tokens priced from DEX pools);
 * - fetching: every feed of a transaction in one request per endpoint, cached 15 s;
 * - a sanity check against Jupiter before anything is signed: more than 3% apart is refused;
 * - building the `update_price` instructions.
 */
import crypto from 'node:crypto'
import { BN, type Program } from '@coral-xyz/anchor'
import { type Connection, Keypair, PACKET_DATA_SIZE, PublicKey, SYSVAR_CLOCK_PUBKEY, SystemProgram, TransactionMessage, type TransactionInstruction } from '@solana/web3.js'
import { GARDEN_DEVNET_ASSETS } from '../garden/devnet-pots'
import { HYBRID_DEVNET_ASSETS } from '../garden/hybrid-devnet'
import registry from './assets.devnet.json'
import { configPda, feedIdToBytes, POT_INDEX_PROGRAM_ID } from './client'

/** `coingecko` (default): our PriceFeed accounts. `pyth`: Pyth Hermes, needs an entitled PYTH_API_KEY. */
export type PriceOracle = 'coingecko' | 'pyth'
export const PRICE_ORACLE: PriceOracle = (process.env.PRICE_ORACLE ?? 'coingecko').toLowerCase() === 'pyth' ? 'pyth' : 'coingecko'

const CACHE_MS = 15_000
/** CoinGecko against Jupiter: further apart than this and nothing is signed. */
export const MAX_SOURCE_DEVIATION = 0.03
/** `Config.oracle_conf_bps` default; display quotes show the same band. */
export const ORACLE_CONF_BPS = 50

export interface FeedSource {
  symbol: string
  /** CoinGecko coin id, priced by /simple/price. */
  coingeckoId?: string
  /** Solana mainnet mint, priced by CoinGecko's on-chain endpoint (DEX pools). Long-tail tokens. */
  onchainMint?: string
  /** Solana mainnet mint Jupiter prices, for the sanity check. Absent: no second source exists. */
  jupiterMint?: string
  /** Price exponent written on-chain. -8 like Pyth; smaller for sub-cent tokens. */
  expo: number
}

/** Feed id of an asset with no Pyth feed: sha256("coingecko:" + CoinGecko id or Solana mint). */
export function coingeckoFeedId(idOrMint: string): string {
  return '0x' + crypto.createHash('sha256').update('coingecko:' + idOrMint).digest('hex')
}

// Majors: the devnet test assets track the real asset. Keyed by registry symbol; their feed ids are
// the Pyth ids the assets were registered with, so nothing on-chain had to migrate.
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

// Mainnet mints Jupiter prices (the wrapped form where the asset is not native to Solana).
const JUPITER_MINTS: Record<string, string> = {
  SOL: 'So11111111111111111111111111111111111111112',
  BTC: 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij',
  ETH: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs',
  BNB: '9gP2kCy3wA1ctvYWQk75guqXuHfrEomqydHLtcTCqiLa',
  JITOSOL: 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn',
  PYTH: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3',
  TSLAX: 'XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB',
  QQQX: 'Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ',
}

/**
 * Long-tail tokens: no Pyth feed on the free tier. Their feed id is `coingeckoFeedId(mint)`.
 * With the Pro key they are priced from Solana DEX pools by mint (the on-chain endpoint needs the
 * key); without it, by their CoinGecko coin id from /simple/price.
 */
export interface LongTailAsset {
  symbol: string
  name: string
  mint: string
  decimals: number
  expo: number
  coingeckoId: string
}
export const LONG_TAIL: LongTailAsset[] = [
  { symbol: 'JUP', name: 'Jupiter', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', decimals: 6, expo: -8, coingeckoId: 'jupiter-exchange-solana' },
  { symbol: 'BONK', name: 'Bonk', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YrR2pB263', decimals: 5, expo: -12, coingeckoId: 'bonk' },
  { symbol: 'WIF', name: 'dogwifhat', mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', decimals: 6, expo: -8, coingeckoId: 'dogwifcoin' },
]
/** Every asset priced the long-tail way: the three above and the Solana Garden and Hybrid Pot legs. */
export const MINT_PRICED: LongTailAsset[] = [...LONG_TAIL, ...GARDEN_DEVNET_ASSETS, ...HYBRID_DEVNET_ASSETS]
const ONCHAIN_PRICES = Boolean(process.env.COINGECKO_PRO_API_KEY)

const SOURCES = new Map<string, FeedSource>()
for (const a of Object.values(registry.assets as Record<string, { symbol: string; feedId: string }>)) {
  if (COINGECKO_IDS[a.symbol]) SOURCES.set(a.feedId.toLowerCase(), { symbol: a.symbol, coingeckoId: COINGECKO_IDS[a.symbol], jupiterMint: JUPITER_MINTS[a.symbol], expo: -8 })
}
for (const t of MINT_PRICED) {
  SOURCES.set(coingeckoFeedId(t.mint), ONCHAIN_PRICES ? { symbol: t.symbol, onchainMint: t.mint, jupiterMint: t.mint, expo: t.expo } : { symbol: t.symbol, coingeckoId: t.coingeckoId, jupiterMint: t.mint, expo: t.expo })
}

/** Add a feed the registry file does not list yet (the init script registers assets before it writes the file). */
export function registerFeedSource(feedId: string, symbol: string) {
  const f = feedId.toLowerCase()
  if (SOURCES.has(f)) return
  if (!COINGECKO_IDS[symbol]) throw new Error(`no CoinGecko source for ${symbol}`)
  SOURCES.set(f, { symbol, coingeckoId: COINGECKO_IDS[symbol], jupiterMint: JUPITER_MINTS[symbol], expo: -8 })
}

export function feedSource(feedId: string): FeedSource | undefined {
  return SOURCES.get(feedId.toLowerCase())
}

export function priceFeedPda(feedId: string): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from('price'), Buffer.from(feedIdToBytes(feedId))], POT_INDEX_PROGRAM_ID)[0]
}

/**
 * The key `update_price` accepts: ORACLE_AUTHORITY_SECRET (a JSON byte array), else the web
 * operator's key (POT_INDEX_FAUCET_KEYPAIR), which is fine on devnet. It pays the rent of a
 * PriceFeed on first write, so it needs a little SOL. Never logged, never sent to a client.
 */
export function oracleAuthorityKeypair(): Keypair {
  const secret = process.env.ORACLE_AUTHORITY_SECRET ?? process.env.POT_INDEX_FAUCET_KEYPAIR
  if (!secret) throw new Error('oracle authority not configured')
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(secret)))
}

// ---------------------------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------------------------

type Cached = { usd: number; at: number }
const cgCache = new Map<string, Cached>() // key: "id:<coin id>" or "mint:<address>"
const jupCache = new Map<string, Cached>()

function fresh(c: Cached | undefined): c is Cached {
  return !!c && Date.now() - c.at < CACHE_MS
}

function coingeckoBase(): { base: string; headers: Record<string, string> } {
  const key = process.env.COINGECKO_PRO_API_KEY
  return key
    ? { base: 'https://pro-api.coingecko.com/api/v3', headers: { accept: 'application/json', 'x-cg-pro-api-key': key } }
    : { base: 'https://api.coingecko.com/api/v3', headers: { accept: 'application/json' } }
}

async function getJson(url: string, headers: Record<string, string>): Promise<unknown> {
  let r = await fetch(url, { headers, cache: 'no-store', signal: AbortSignal.timeout(8_000) })
  if (r.status === 429) {
    // Rate limit (the keyless public API mostly): one retry after a short pause.
    await new Promise((done) => setTimeout(done, 2_500))
    r = await fetch(url, { headers, cache: 'no-store', signal: AbortSignal.timeout(8_000) })
  }
  // The status only: an error body or URL never carries the key, but nothing here should echo either.
  if (!r.ok) throw new Error(`${new URL(url).hostname} answered ${r.status}`)
  return r.json()
}

/**
 * One /simple/price request when any wanted coin id is not in the cache. It asks for every listed
 * coin at once: the call costs the same, and the next transaction's feeds are then cached too.
 */
async function loadCoinIds(ids: string[]) {
  if (!ids.some((id) => !fresh(cgCache.get('id:' + id)))) return
  const need = Array.from(new Set([...ids, ...Array.from(SOURCES.values()).map((s) => s.coingeckoId).filter((x): x is string => !!x)]))
  const { base, headers } = coingeckoBase()
  const j = (await getJson(`${base}/simple/price?ids=${need.join(',')}&vs_currencies=usd&precision=full`, headers)) as Record<string, { usd?: number }>
  const at = Date.now()
  for (const id of need) {
    const v = j[id]?.usd
    if (typeof v === 'number' && v > 0) cgCache.set('id:' + id, { usd: v, at })
  }
}

/** One on-chain token price request (Solana DEX pools) for every mint not in the cache. Pro key only. */
async function loadOnchainMints(mints: string[]) {
  if (!mints.some((m) => !fresh(cgCache.get('mint:' + m)))) return
  const need = Array.from(new Set([...mints, ...Array.from(SOURCES.values()).filter((s) => !s.coingeckoId).map((s) => s.onchainMint).filter((x): x is string => !!x)]))
  const { base, headers } = coingeckoBase()
  const j = (await getJson(`${base}/onchain/simple/networks/solana/token_price/${need.join(',')}`, headers)) as {
    data?: { attributes?: { token_prices?: Record<string, string | null> } }
  }
  const prices = j.data?.attributes?.token_prices ?? {}
  const at = Date.now()
  for (const m of need) {
    const v = Number(prices[m])
    if (v > 0 && Number.isFinite(v)) cgCache.set('mint:' + m, { usd: v, at })
  }
}

async function loadJupiter(mints: string[]) {
  if (!mints.some((m) => !fresh(jupCache.get(m)))) return
  const need = Array.from(new Set([...mints, ...Array.from(SOURCES.values()).map((s) => s.jupiterMint).filter((x): x is string => !!x)]))
  const j = (await getJson(`https://lite-api.jup.ag/price/v3?ids=${need.join(',')}`, { accept: 'application/json' })) as Record<string, { usdPrice?: number }>
  const at = Date.now()
  for (const m of need) {
    const v = j[m]?.usdPrice
    if (typeof v === 'number' && v > 0) jupCache.set(m, { usd: v, at })
  }
}

function cgKey(s: FeedSource): string {
  return s.coingeckoId ? 'id:' + s.coingeckoId : 'mint:' + s.onchainMint
}

export interface OracleQuote {
  feedId: string
  symbol: string
  usd: number
  /** When this server read the price from CoinGecko (ms). */
  at: number
  expo: number
}

/**
 * CoinGecko prices for `feedIds`, batched and cached. Feeds with no source or no price are left
 * out: callers that sign check for them (`signableQuotes`), display takes what there is.
 */
export async function coingeckoQuotes(feedIds: string[]): Promise<Record<string, OracleQuote>> {
  const ids = Array.from(new Set(feedIds.map((f) => f.toLowerCase())))
  const known = ids.map((f) => [f, SOURCES.get(f)] as const).filter((e): e is readonly [string, FeedSource] => !!e[1])
  await Promise.all([
    loadCoinIds(known.map(([, s]) => s.coingeckoId).filter((x): x is string => !!x)),
    loadOnchainMints(known.filter(([, s]) => !s.coingeckoId).map(([, s]) => s.onchainMint).filter((x): x is string => !!x)),
  ])
  const out: Record<string, OracleQuote> = {}
  for (const [f, s] of known) {
    const c = cgCache.get(cgKey(s))
    if (fresh(c)) out[f] = { feedId: f, symbol: s.symbol, usd: c.usd, at: c.at, expo: s.expo }
  }
  return out
}

/** Same shape as the Hermes helper, for display, quotes and trade planning. */
export async function fetchOraclePrices(feedIds: string[]): Promise<Record<string, { price: number; conf: number; publishTime: number }>> {
  const q = await coingeckoQuotes(feedIds)
  const out: Record<string, { price: number; conf: number; publishTime: number }> = {}
  for (const f of feedIds) {
    const x = q[f.toLowerCase()]
    if (x) out[f] = { price: x.usd, conf: (x.usd * ORACLE_CONF_BPS) / 10_000, publishTime: Math.floor(x.at / 1000) }
  }
  return out
}

/**
 * Quotes good enough to sign: every feed has a CoinGecko price, and wherever Jupiter prices the
 * same asset the two agree within 3%. A larger gap is refused and logged, never averaged away.
 * A feed Jupiter does not price, or Jupiter being unreachable, is logged and let through: the
 * program's own bounds (15% per update, confidence band, slippage) still apply.
 */
export async function signableQuotes(feedIds: string[]): Promise<OracleQuote[]> {
  const ids = Array.from(new Set(feedIds.map((f) => f.toLowerCase())))
  const quotes = await coingeckoQuotes(ids)
  const missing = ids.filter((f) => !quotes[f])
  if (missing.length) throw new Error(`no CoinGecko price for ${missing.map((f) => SOURCES.get(f)?.symbol ?? f.slice(0, 10)).join(', ')}`)
  const refs = ids.map((f) => SOURCES.get(f)!.jupiterMint).filter((m): m is string => !!m)
  try {
    await loadJupiter(refs)
  } catch (e) {
    console.warn('[oracle] Jupiter unreachable, sanity check skipped:', e instanceof Error ? e.message : String(e))
    return ids.map((f) => quotes[f])
  }
  for (const f of ids) {
    const s = SOURCES.get(f)!
    const ref = s.jupiterMint ? jupCache.get(s.jupiterMint) : undefined
    if (!fresh(ref)) continue
    const gap = Math.abs(quotes[f].usd - ref.usd) / ref.usd
    if (gap > MAX_SOURCE_DEVIATION) {
      console.error(`[oracle] refused ${s.symbol}: CoinGecko ${quotes[f].usd} vs Jupiter ${ref.usd} (${(gap * 100).toFixed(2)}% apart)`)
      throw new Error(`price sources disagree on ${s.symbol} by ${(gap * 100).toFixed(1)}%, nothing was signed`)
    }
  }
  return ids.map((f) => quotes[f])
}

// ---------------------------------------------------------------------------------------------
// update_price
// ---------------------------------------------------------------------------------------------

/** The cluster's own clock: `update_price` refuses a publish time ahead of it, and a server clock can be. */
async function chainUnixTime(connection: Connection): Promise<number> {
  const acc = await connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY, 'confirmed')
  if (!acc) throw new Error('clock sysvar unavailable')
  return Number(acc.data.readBigInt64LE(32))
}

/** Integer mantissa of a USD price at `expo`. */
export function toMantissa(usd: number, expo: number): BN {
  const m = BigInt(Math.round(usd * 10 ** -expo))
  if (m <= 0n) throw new Error('price must be positive')
  return new BN(m.toString())
}

/** PriceFeed layout: discriminator 8, feed_id 32, price 8, conf 8, expo 4, then publish_time. */
const PUBLISH_TIME_OFFSET = 60

/**
 * `update_price` instructions for `feedIds`, to be signed by `authority` (the oracle authority,
 * which also pays the rent of a PriceFeed on first write). Publish time is the moment this server
 * read CoinGecko, on the chain's clock. Throws when a price is missing or fails the sanity check.
 */
export async function updatePriceIxs(program: Program, connection: Connection, authority: PublicKey, feedIds: string[]): Promise<TransactionInstruction[]> {
  const quotes = await signableQuotes(feedIds)
  const [now, stored] = await Promise.all([chainUnixTime(connection), connection.getMultipleAccountsInfo(quotes.map((q) => priceFeedPda(q.feedId)))])
  return Promise.all(
    quotes.map((q, i) => {
      const age = Math.max(0, Math.ceil((Date.now() - q.at) / 1000))
      // The program refuses a publish time before the stored one. A cached observation written
      // twice can land a second earlier (rounding, chain clock against ours): keep the stored time.
      const data = stored[i]?.data
      const previous = data && data.length >= PUBLISH_TIME_OFFSET + 8 ? Number(data.readBigInt64LE(PUBLISH_TIME_OFFSET)) : 0
      const publishTime = Math.min(now, Math.max(now - age, previous))
      return program.methods
        .updatePrice(feedIdToBytes(q.feedId), toMantissa(q.usd, q.expo), q.expo, new BN(publishTime))
        .accounts({ authority, config: configPda(), priceFeed: priceFeedPda(q.feedId), systemProgram: SystemProgram.programId })
        .instruction()
    }),
  )
}

/**
 * `ixs` with the prices they read written first, in the SAME transaction when that fits one
 * packet, otherwise as two instruction lists to send in order (prices, then `ixs`).
 * `signers` is how many keys sign the combined transaction.
 */
export async function withPriceWrites(
  program: Program,
  connection: Connection,
  payer: PublicKey,
  authority: PublicKey,
  feedIds: string[],
  ixs: TransactionInstruction[],
  signers = payer.equals(authority) ? 1 : 2,
): Promise<TransactionInstruction[][]> {
  const priceIxs = await updatePriceIxs(program, connection, authority, feedIds)
  const all = [...priceIxs, ...ixs]
  let fits = false
  try {
    const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: PublicKey.default.toBase58(), instructions: all }).compileToV0Message()
    // Signatures are not in the message: 64 bytes each, plus the count byte.
    fits = msg.serialize().length + 1 + 64 * signers <= PACKET_DATA_SIZE
  } catch {
    fits = false
  }
  return fits ? [all] : [priceIxs, ixs]
}

/** For Node scripts: the oracle authority from ORACLE_AUTHORITY_SECRET, else the script's own keypair. */
export function scriptOracleSigner(fallback: Keypair): Keypair {
  const secret = process.env.ORACLE_AUTHORITY_SECRET
  return secret ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(secret))) : fallback
}
