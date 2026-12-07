import snapshot from './fixtures/snapshot.json'

type Recorded = { token: unknown; pools: unknown; info?: unknown }
const tokens = snapshot.tokens as Record<string, Recorded>

/** UTC capture time of the recorded CoinGecko Onchain responses. */
export const SNAPSHOT_CAPTURED_AT: string = snapshot.capturedAt

export const SNAPSHOT_DEMO_MINTS: { mint: string; symbol: string }[] = Object.entries(tokens).map(([mint, r]) => {
  const symbol = (r.token as { data?: { attributes?: { symbol?: string } } }).data?.attributes?.symbol
  return { mint, symbol: symbol ?? mint.slice(0, 4) }
})

export function snapshotPayload(mint: string): Recorded | null {
  return Object.prototype.hasOwnProperty.call(tokens, mint) ? tokens[mint] : null
}
