/**
 * Records the Hybrid Pots fixture for snapshot mode:
 *
 *   npx tsx scripts/garden-hybrid-record.ts
 *
 * Writes src/lib/garden/fixtures/hybrid-raw.json (what CoinGecko returned, trimmed) and puts the
 * Pots built from it into fixtures/garden-snapshot.json under `hybrid`.
 * With COINGECKO_PRO_API_KEY it reads the Pro API, as the site does. Without it, it reads the same
 * endpoints on CoinGecko's public API (onchain data from its public GeckoTerminal host), slowly.
 */
import fs from 'node:fs'
import path from 'node:path'
import { buildHybridPots } from '../src/lib/garden/hybrid'
import { loadHybridRaw } from '../src/lib/garden/hybrid-load'

const KEY = process.env.COINGECKO_PRO_API_KEY
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

async function get(p: string): Promise<unknown> {
  const url = KEY
    ? `https://pro-api.coingecko.com/api/v3/${p}`
    : p.startsWith('onchain/') ? `https://api.geckoterminal.com/api/v2/${p.slice('onchain/'.length)}` : `https://api.coingecko.com/api/v3/${p}`
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(url, { headers: { accept: 'application/json', ...(KEY ? { 'x-cg-pro-api-key': KEY } : {}) } })
    if (res.ok) {
      if (!KEY) await sleep(4000)
      return res.json()
    }
    if (res.status !== 429) throw new Error(`HTTP ${res.status} for ${p.split('?')[0]}`)
    await sleep(20_000 * (attempt + 1))
  }
  throw new Error(`rate limited: ${p.split('?')[0]}`)
}

async function main() {
  const raw = await loadHybridRaw(get)
  const dir = path.join(__dirname, '../src/lib/garden/fixtures')
  fs.writeFileSync(path.join(dir, 'hybrid-raw.json'), JSON.stringify(raw))
  const pots = buildHybridPots(raw)
  const file = path.join(dir, 'garden-snapshot.json')
  const snap = JSON.parse(fs.readFileSync(file, 'utf8'))
  snap.hybrid = pots
  fs.writeFileSync(file, JSON.stringify(snap))
  for (const p of pots) console.log(p.id, p.status, p.legs.map(l => `${l.symbol} ${l.weightBps}`).join(', '), 'gap', p.narrativeGap, 'history', p.history.stock.length)
}

main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
