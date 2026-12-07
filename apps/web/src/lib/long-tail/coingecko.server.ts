import 'server-only'
import { PublicKey } from '@solana/web3.js'
import { mapAsset, MappingError, obj } from './normalize'
import { SNAPSHOT_CAPTURED_AT, SNAPSHOT_DEMO_MINTS, snapshotPayload } from './fixtures'
import type { AssetSnapshot, LabStatus } from './types'

export class MarketDataError extends Error {
  constructor(public readonly status: number, message: string, public readonly retryAfterSeconds?: number) {
    super(message)
  }
}

export function normalizeMint(input: string): string {
  const trimmed = input.trim()
  if (trimmed.length < 32 || trimmed.length > 44) throw new MarketDataError(400, 'Invalid Solana mint address')
  try {
    return new PublicKey(trimmed).toBase58()
  } catch {
    throw new MarketDataError(400, 'Invalid Solana mint address')
  }
}

/**
 * Live mode needs both the switch and the server-only key. Anything else serves the recorded,
 * clearly labelled snapshot so previews keep working without exposing or requiring a key.
 */
export function labMode(): 'live' | 'snapshot' {
  return process.env.LONG_TAIL_API_ENABLED === 'true' && !!process.env.COINGECKO_PRO_API_KEY ? 'live' : 'snapshot'
}

export function labStatus(): LabStatus {
  const mode = labMode()
  return {
    mode,
    source: mode === 'live' ? 'coingecko-onchain' : 'coingecko-onchain-snapshot',
    snapshotCapturedAt: mode === 'snapshot' ? SNAPSHOT_CAPTURED_AT : null,
    demoMints: SNAPSHOT_DEMO_MINTS,
  }
}

const BASE_URL = 'https://pro-api.coingecko.com/api/v3/onchain/networks/solana/'
const TTL_MS = 60_000
const CACHE_LIMIT = 128
const MAX_IN_FLIGHT = 16
export const UPSTREAM_TIMEOUT_MS = 8_000

const cache = new Map<string, { expires: number; value: unknown; fetchedAt: string }>()
const pending = new Map<string, Promise<{ value: unknown; fetchedAt: string }>>()

/** Exposed for tests only. */
export function __resetCache() {
  cache.clear()
  pending.clear()
}

async function request(path: string, fetchImpl: typeof fetch = fetch): Promise<{ value: unknown; fetchedAt: string }> {
  const key = process.env.COINGECKO_PRO_API_KEY
  if (!key) throw new MarketDataError(503, 'Market data provider not configured')
  const hit = cache.get(path)
  if (hit && hit.expires > Date.now()) return hit
  const active = pending.get(path)
  if (active) return active
  if (pending.size >= MAX_IN_FLIGHT) throw new MarketDataError(503, 'Market data service busy, retry shortly')
  const task = (async () => {
    let response: Response
    try {
      response = await fetchImpl(BASE_URL + path, {
        headers: { accept: 'application/json', 'x-cg-pro-api-key': key },
        cache: 'no-store',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      })
    } catch (e) {
      const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')
      throw new MarketDataError(504, timedOut ? 'CoinGecko did not respond in time' : 'CoinGecko is unreachable')
    }
    if (!response.ok) {
      if (response.status === 404) throw new MarketDataError(404, 'Token not found in CoinGecko onchain data for Solana')
      if (response.status === 429) {
        const ra = Number(response.headers.get('retry-after'))
        throw new MarketDataError(429, 'CoinGecko rate limit reached, retry shortly', Number.isFinite(ra) && ra > 0 ? ra : 30)
      }
      if (response.status === 401 || response.status === 403) throw new MarketDataError(503, 'Market data provider rejected the server credentials')
      throw new MarketDataError(502, 'CoinGecko returned an error')
    }
    let value: unknown
    try {
      value = await response.json()
    } catch {
      throw new MarketDataError(502, 'Invalid market data response')
    }
    if (!('data' in obj(value))) throw new MarketDataError(502, 'Missing market data')
    const fetchedAt = new Date().toISOString()
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!)
    cache.set(path, { expires: Date.now() + TTL_MS, value, fetchedAt })
    return { value, fetchedAt }
  })()
  pending.set(path, task)
  try {
    return await task
  } finally {
    pending.delete(path)
  }
}

export async function discoverAsset(input: string, opts: { fetchImpl?: typeof fetch; mode?: 'live' | 'snapshot' } = {}): Promise<AssetSnapshot> {
  const mint = normalizeMint(input)
  const mode = opts.mode ?? labMode()
  try {
    if (mode === 'snapshot') {
      const recorded = snapshotPayload(mint)
      if (!recorded) {
        throw new MarketDataError(404, 'Live CoinGecko data is not enabled on this deployment. Snapshot mode covers the demo tokens only.')
      }
      return mapAsset(mint, recorded.token, recorded.pools, {
        source: 'coingecko-onchain-snapshot',
        observedAt: SNAPSHOT_CAPTURED_AT,
        servedAt: new Date().toISOString(),
        cacheTtlSeconds: 0,
      }, recorded.info ?? null)
    }
    // Three independent calls, fetched in parallel; each is cached for TTL_MS.
    // Token safety info is optional: if only that call fails, the lookup still returns market and pool data.
    const [token, pools, info] = await Promise.all([
      request('tokens/' + mint, opts.fetchImpl),
      request('tokens/' + mint + '/pools?include=dex', opts.fetchImpl),
      request('tokens/' + mint + '/info', opts.fetchImpl).catch(() => null),
    ])
    return mapAsset(mint, token.value, pools.value, {
      source: 'coingecko-onchain',
      observedAt: token.fetchedAt,
      servedAt: new Date().toISOString(),
      cacheTtlSeconds: TTL_MS / 1000,
    }, info?.value ?? null)
  } catch (e) {
    if (e instanceof MappingError) throw new MarketDataError(502, e.message)
    throw e
  }
}
