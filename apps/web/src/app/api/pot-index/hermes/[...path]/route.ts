import { NextResponse } from 'next/server'
import { PRICE_ORACLE } from '@/lib/pot-index/coingecko-oracle.server'

/**
 * Same-origin proxy for Pyth Hermes. The public Hermes endpoint does not send CORS headers
 * for browser callers, so the web client talks to /api/pot-index/hermes/... instead and the
 * server forwards to Hermes with the Pyth API key (PYTH_API_KEY env). Read-only GET passthrough.
 * Only for PRICE_ORACLE=pyth: with the CoinGecko oracle (the default) it answers 410 and never
 * reaches Hermes.
 */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UPSTREAM = process.env.PYTH_HERMES_UPSTREAM ?? 'https://hermes.pyth.network'
// Hermes requires a Pyth API key since the Core upgrade (Aug 2026). Server-only; never shipped to the browser.
const API_KEY = process.env.PYTH_API_KEY

export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  if (PRICE_ORACLE === 'coingecko') return NextResponse.json({ error: 'Hermes is not used with PRICE_ORACLE=coingecko' }, { status: 410 })
  const { path } = await ctx.params
  const url = new URL(req.url)
  const target = `${UPSTREAM}/${path.join('/')}${url.search}`
  try {
    const headers: Record<string, string> = { accept: 'application/json' }
    if (API_KEY) headers.authorization = `Bearer ${API_KEY}`
    const res = await fetch(target, { headers, cache: 'no-store' })
    const body = await res.text()
    return new NextResponse(body, {
      status: res.status,
      headers: { 'content-type': res.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store' },
    })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 })
  }
}
