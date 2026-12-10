import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { capWeights, conditionFor, dailyPotSeries, rawStage, stageProgress, stageWithHysteresis, weightedChange, memberWeights, weightSlices } from './state'
import { buildPots, buildTreasury, gardenNote, solanaNativeIds, type MarketRow } from './build'
import { EXCLUDED_TOKENS, POTS, RULES } from './config'
import { GARDEN_DEVNET_ASSETS, GARDEN_DEVNET_POTS, gardenIdForSymbol } from './devnet-pots'
import { buildLiveGarden } from './garden.server'
import { shareCardFiles, allArtFiles, ART_CONDITIONS, ART_SPECIES, ART_STAGES, getPlantSprite, HERO_ART, heroForSeason, heroLoader, MOOD_ART, moodFor, SEASON_SIGNAL, SECTOR_SPECIES, SIGNAL_ART, speciesForSector, SPRITE, spriteLoader, STATE_ART, TREASURY_ART, type Mood, type Signal } from './garden-art'
import { makePotfolioHref, sectorLegs } from './potfolio-link'
import { parsePrefill } from '../pot-index/prefill'
import { breadth, buildClimate, classifySeason, relativeStrength, seriesChange, weightedChange as seasonChange } from './season'
import { SEASON_COPY, SEASON_RULES } from './config'

test('raw stage thresholds', () => {
  assert.equal(rawStage(10e6), 1)
  assert.equal(rawStage(50e6), 2)
  assert.equal(rawStage(300e6), 3)
  assert.equal(rawStage(1e9), 4)
  assert.equal(rawStage(6e9), 5)
  assert.equal(rawStage(30e9), 6)
})

test('stage goes up only after 3 days above the next floor', () => {
  assert.equal(stageWithHysteresis([900e6, 1.1e9, 1.1e9]), 3)
  assert.equal(stageWithHysteresis([900e6, 1.1e9, 1.1e9, 1.1e9]), 4)
  assert.equal(stageWithHysteresis([900e6, 1.1e9, 0.95e9, 1.1e9, 1.1e9]), 3)
})

test('stage drops only after 3 days 10% below its floor', () => {
  assert.equal(stageWithHysteresis([1.2e9, 0.95e9, 0.95e9, 0.95e9]), 4)
  assert.equal(stageWithHysteresis([1.2e9, 0.85e9, 0.85e9, 0.85e9]), 3)
})

test('conditions: wilting first, then rising, frozen, healthy', () => {
  assert.equal(conditionFor(-0.12, 0.01).condition, 'wilting')
  assert.equal(conditionFor(0.2, 0.0).condition, 'rising')
  assert.equal(conditionFor(0.03, 0.02).condition, 'frozen')
  assert.equal(conditionFor(0.06, 0.09).condition, 'healthy')
  assert.equal(conditionFor(-0.05, -0.08).condition, 'healthy')
  assert.equal(conditionFor(null, null).condition, 'healthy')
})

test('weights are capped at 40% and sum to 1', () => {
  const w = capWeights([900, 50, 30, 20])
  assert.ok(Math.abs(w.reduce((a, b) => a + b, 0) - 1) < 1e-9)
  assert.ok(w[0] <= 0.4 + 1e-9)
  assert.ok(w[1] > w[2] && w[2] > w[3])
})

test('weighted change ignores tokens without data', () => {
  assert.equal(weightedChange([100, 100], [0.1, null]), 0.1)
  assert.equal(weightedChange([100], [null]), null)
})

test('daily series rescales market cap with the price sparkline', () => {
  const spark = Array.from({ length: 169 }, (_, i) => 1 + i / 168) // price 1 -> 2 over 7 days
  const d = dailyPotSeries([{ marketCapUsd: 200, sparkline: spark }])
  assert.equal(d.length, 8)
  assert.ok(Math.abs(d[0] - 100) < 1e-9)
  assert.equal(d[7], 200)
})

test('stage progress', () => {
  assert.equal(stageProgress(6, 99e9), 1)
  assert.ok(Math.abs(stageProgress(4, 3e9) - 0.5) < 1e-9)
})

const row = (id: string, mcap: number, p7: number, p14: number): MarketRow => ({
  id, symbol: id, name: id, market_cap: mcap, total_volume: 1e6,
  price_change_percentage_7d_in_currency: p7, price_change_percentage_14d_in_currency: p14,
})

test('one primary bed per token, stablecoins excluded, too few tokens = nodata', () => {
  const memesCat = POTS[0].categories[0]
  const aiCat = POTS[1].categories[0]
  const rows = [row('bonk', 2e9, 20, 30), row('wif', 1e9, 20, 30), row('popcat', 3e8, 20, 30), row('aiboth', 5e8, 0, 0), row('usdc', 9e9, 0, 0)]
  const cats = new Map([[memesCat, new Set(['bonk', 'wif', 'popcat', 'aiboth', 'usdc'])], [aiCat, new Set(['aiboth'])]])
  const resolved = new Map<string, string | null>(POTS.map(p => [p.id, p.id === 'memes' ? memesCat : p.id === 'ai' ? aiCat : null]))
  const pots = buildPots(rows, cats, resolved, new Set(['usdc']))
  const memes = pots.find(p => p.id === 'memes')!
  const ai = pots.find(p => p.id === 'ai')!
  assert.equal(memes.status, 'ok')
  assert.deepEqual(memes.members.map(m => m.id), ['bonk', 'wif', 'aiboth', 'popcat'])
  assert.equal(memes.condition, 'rising')
  assert.equal(ai.status, 'nodata')
  assert.equal(ai.members.length, 0)
  assert.ok(gardenNote(pots)[0].startsWith('Memes leads'))
})

test('treasury uses holdings value and SOL momentum', () => {
  const t = buildTreasury({ total_holdings: 1e7, total_value_usd: 2e9, companies: [{ name: 'A', total_holdings: 5e6 }] }, row('solana', 1e11, -15, -20))!
  assert.equal(t.stage, 4)
  assert.equal(t.condition, 'wilting')
  assert.equal(t.top[0].name, 'A')
  assert.equal(buildTreasury({}, undefined), null)
})

test('live builder: resolves categories, makes the expected calls, keeps the key in a header', async () => {
  process.env.COINGECKO_PRO_API_KEY = 'test-key'
  const calls: string[] = []
  const fake = (async (url: string, init: RequestInit) => {
    calls.push(url)
    assert.equal((init.headers as Record<string, string>)['x-cg-pro-api-key'], 'test-key')
    assert.ok(!url.includes('test-key'))
    const u = new URL(url)
    const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 })
    if (u.pathname.endsWith('/coins/categories/list')) return json([{ category_id: 'solana-ecosystem' }, { category_id: 'solana-meme-coins' }, { category_id: 'stablecoins' }])
    if (u.pathname.endsWith('/coins/list')) return json([{ id: 'bonk', platforms: { solana: 'x', ethereum: 'y' } }, { id: 'wif', platforms: { solana: 'x' } }, { id: 'popcat', platforms: { solana: 'x' } }, { id: 'link', platforms: { ethereum: 'y', solana: 'x' } }])
    if (u.pathname.endsWith('/public_treasury/solana')) return json({ total_holdings: 1e6, total_value_usd: 2e8, companies: [] })
    const cat = u.searchParams.get('category')
    if (cat === 'solana-ecosystem') return json(u.searchParams.get('page') === '1' ? [row('solana', 1e11, 1, 2), row('bonk', 2e9, 1, 2), row('wif', 1e9, 1, 2), row('popcat', 3e8, 1, 2), row('link', 5e9, 1, 2)] : [])
    if (cat === 'solana-meme-coins') return json([row('bonk', 0, 0, 0), row('wif', 0, 0, 0), row('popcat', 0, 0, 0), row('link', 0, 0, 0)])
    if (cat === 'stablecoins') return json([row('usdc', 1, 0, 0)])
    return json([])
  }) as unknown as typeof fetch
  const g = await buildLiveGarden(fake)
  assert.equal(g.mode, 'live')
  assert.equal(g.pots.find(p => p.id === 'memes')!.status, 'ok')
  assert.equal(g.pots.find(p => p.id === 'memes')!.condition, 'frozen')
  assert.deepEqual(g.pots.find(p => p.id === 'memes')!.members.map(m => m.id), ['bonk', 'wif', 'popcat'])
  assert.ok(g.warnings.some(w => w.includes('AI')))
  assert.ok(g.treasury)
  assert.ok(calls.length <= 20)
})

test('Solana-native = Solana is the first listed platform', () => {
  const ids = solanaNativeIds([{ id: 'a', platforms: { solana: 'x', ethereum: 'y' } }, { id: 'b', platforms: { ethereum: 'y', solana: 'x' } }, { id: 'c', platforms: {} }, { id: 'd' }])
  assert.deepEqual([...ids], ['a'])
})

test('donut slices: capped weights, largest first, small tokens grouped as Other', () => {
  const members = [['a', 60], ['b', 20], ['c', 12], ['d', 6], ['e', 1], ['f', 1]].map(([id, m]) => ({ id: String(id), symbol: String(id).toUpperCase(), marketCapUsd: Number(m) }))
  const slices = weightSlices(members)
  assert.ok(Math.abs(slices.reduce((a, s) => a + s.weight, 0) - 1) < 1e-9)
  assert.equal(slices[0].label, 'A')
  assert.ok(Math.abs(slices[0].weight - RULES.tokenWeightCap) < 1e-9, 'no token above the cap')
  for (let i = 1; i < slices.length - 1; i++) assert.ok(slices[i - 1].weight >= slices[i].weight)
  const other = slices[slices.length - 1]
  assert.equal(other.key, 'other')
  assert.equal(other.tokens, 1 + 1)
  assert.ok(slices.filter(s => s.key !== 'other').every(s => s.weight >= 0.03))
  // Same numbers as the table column.
  assert.ok(Math.abs(memberWeights(members)[0] - slices[0].weight) < 1e-12)
})

test('donut slices: one small token keeps its name, an empty Pot has no slices', () => {
  const slices = weightSlices([{ id: 'a', symbol: 'A', marketCapUsd: 50 }, { id: 'b', symbol: 'B', marketCapUsd: 49 }, { id: 'c', symbol: 'C', marketCapUsd: 1 }])
  assert.deepEqual(slices.map(s => s.label), ['A', 'B', 'C'])
  assert.deepEqual(weightSlices([]), [])
})

test('art: the resolver picks the species, generic, dormant and no-data sprites', () => {
  assert.equal(getPlantSprite('hibiscus', 4, 'wilting'), '/garden-v2/Solana-Garden-Species/hibiscus/stage-4-wilting')
  assert.equal(getPlantSprite('azalea', 1, 'healthy'), '/garden-v2/Solana-Garden-Species/azalea/stage-1-healthy')
  assert.equal(getPlantSprite(null, 5, 'healthy'), '/garden-v2/Solana-Garden/stage-5-fullbloom')
  assert.equal(getPlantSprite(null, 5, 'frozen'), '/garden-v2/Solana-Garden-Conditions/stage-5-frozen')
  assert.equal(getPlantSprite('plumbago', 3, 'dormant'), '/garden-v2/Solana-Garden/state-dormant')
  assert.equal(getPlantSprite(null, 1, 'nodata'), '/garden-v2/Solana-Garden/state-nodata')
  assert.equal(spriteLoader({ src: '/x/y', width: 384 }), '/x/y.webp')
  assert.equal(spriteLoader({ src: '/x/y', width: 640 }), '/x/y@2x.webp')
  assert.equal(heroLoader({ src: '/x/hero', width: 1080 }), '/x/hero-1280.webp')
  assert.equal(heroLoader({ src: '/x/hero', width: 1920 }), '/x/hero-1920.webp')
})

test('art: every file of the typed manifest exists, in both sizes', () => {
  const files = allArtFiles()
  assert.equal(new Set(files).size, files.length)
  for (const f of files) assert.ok(fs.existsSync(path.join(process.cwd(), 'public', f)), f)
  for (const f of shareCardFiles()) assert.ok(fs.existsSync(path.join(process.cwd(), 'public', f)), f)
  assert.equal(shareCardFiles().length, 97)
  // Nothing on disk that the manifest does not know about.
  const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
  const onDisk = walk(path.join(process.cwd(), 'public/garden-v2')).filter(f => f.endsWith('.webp')).map(f => '/' + path.relative(path.join(process.cwd(), 'public'), f))
  assert.deepEqual(onDisk.filter(f => !files.includes(f)), [])
})

test('art: walking the handoff manifest.json, every entry resolves to the same sprite', () => {
  const m = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public/garden-v2/manifest.json'), 'utf8'))
  const key = (p: string) => `/garden-v2/${p.replace(/\.png$/, '')}`
  const exists = (k: string) => ['.webp', '@2x.webp'].every(ext => fs.existsSync(path.join(process.cwd(), 'public', k + ext)))
  let n = 0
  for (const stage of ART_STAGES) for (const c of ART_CONDITIONS) {
    assert.equal(getPlantSprite(null, stage, c), key(m.generic[String(stage)][c]))
    for (const sp of ART_SPECIES) assert.equal(getPlantSprite(sp, stage, c), key(m.species[sp].stages[String(stage)][c]))
    n += 1 + ART_SPECIES.length
  }
  assert.equal(n, 96)
  assert.deepEqual(Object.keys(m.species).sort(), [...ART_SPECIES].sort())
  for (const [mood, p] of Object.entries(m.moods)) assert.equal(MOOD_ART[mood as Mood], key(p as string))
  for (const [sig, p] of Object.entries(m.signals)) assert.equal(SIGNAL_ART[sig as Signal], key(p as string))
  assert.equal(STATE_ART.dormant, key(m.states.dormant))
  assert.equal(STATE_ART.nodata, key(m.states.noData))
  assert.equal(TREASURY_ART, key(m.treasury))
  assert.equal(HERO_ART.base, key(m.hero.base))
  assert.equal(HERO_ART.conditions, key(m.hero.conditions))
  for (const k of [...Object.values(MOOD_ART), ...Object.values(SIGNAL_ART), STATE_ART.dormant, STATE_ART.nodata, TREASURY_ART]) assert.ok(exists(k), k)
  assert.deepEqual(m.spriteDimensions, [SPRITE.width * 2, SPRITE.height * 2])
})

test('art: every sector has a species, and neighbouring beds never share one', () => {
  const ids = POTS.map(p => p.id)
  assert.deepEqual(Object.keys(SECTOR_SPECIES).sort(), [...ids].sort())
  const sp = ids.map(speciesForSector)
  assert.deepEqual([speciesForSector('memes'), speciesForSector('ai'), speciesForSector('depin'), speciesForSector('rwa')], ['hibiscus', 'plumbago', 'azalea', null])
  // In a row, and one above the other in the one, two and three column grids.
  for (const step of [1, 2, 3]) for (let i = 0; i + step < sp.length; i++) assert.notEqual(sp[i], sp[i + step], `${ids[i]} and ${ids[i + step]}`)
})

test('art: mood and season art', () => {
  assert.equal(moodFor('rising', 0.2), 'thriving')
  assert.equal(moodFor('healthy', 0.03), 'growing')
  assert.equal(moodFor('healthy', -0.03), 'steady')
  assert.equal(moodFor('healthy', null), 'steady')
  assert.equal(moodFor('frozen', 0.01), 'thirsty')
  assert.equal(moodFor('wilting', -0.2), 'wilting')
  assert.equal(heroForSeason('winter'), HERO_ART.conditions)
  assert.equal(heroForSeason('autumn'), HERO_ART.conditions)
  assert.equal(heroForSeason('summer'), HERO_ART.base)
  assert.equal(heroForSeason('spring'), HERO_ART.base)
  assert.equal(heroForSeason(null), HERO_ART.base)
  assert.deepEqual(SEASON_SIGNAL, { summer: 'sun', autumn: 'rain', winter: 'frost', spring: 'sprouts' })
})

test('devnet Garden Pots: legs are known assets, weights sum to 100% with none above the cap', () => {
  const known = new Set([...GARDEN_DEVNET_ASSETS.map(a => a.symbol), 'JITOSOL', 'JUP', 'BONK', 'WIF'])
  for (const p of GARDEN_DEVNET_POTS) {
    assert.ok(POTS.some(d => d.id === p.gardenId), p.gardenId)
    assert.equal(p.legs.reduce((a, [, w]) => a + w, 0), 10_000, p.symbol)
    assert.ok(p.legs.length >= 2 && p.legs.length <= 5, p.symbol)
    for (const [sym, w] of p.legs) {
      assert.ok(known.has(sym), `${p.symbol}: ${sym}`)
      assert.ok(w <= RULES.tokenWeightCap * 10_000, `${p.symbol}: ${sym}`)
    }
    assert.equal(gardenIdForSymbol(p.symbol), p.gardenId)
  }
})

test('excluded tokens are in no devnet Pot and in no recorded Pot', () => {
  const ids = new Set(EXCLUDED_TOKENS.map(t => t.id))
  assert.ok(ids.has('stepn'))
  assert.ok(GARDEN_DEVNET_ASSETS.every(a => !ids.has(a.coingeckoId)))
  const snap = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'src/lib/garden/fixtures/garden-snapshot.json'), 'utf8')) as { pots: { members: { id: string }[] }[] }
  assert.ok(snap.pots.every(p => p.members.every(m => !ids.has(m.id))))
})

test('season: four quadrants', () => {
  assert.equal(classifySeason(0.12, 0.05), 'summer')
  assert.equal(classifySeason(0.12, -0.05), 'autumn')
  assert.equal(classifySeason(-0.12, -0.05), 'winter')
  assert.equal(classifySeason(-0.12, 0.05), 'spring')
  assert.deepEqual(Object.keys(SEASON_COPY).sort(), ['autumn', 'spring', 'summer', 'winter'])
})

test('season: dead band edges at exactly the turn threshold, and a flat month', () => {
  const t = SEASON_RULES.momentumTurn
  assert.equal(t, 0.02)
  // Up month: exactly -2% turns to autumn, just inside the band stays summer.
  assert.equal(classifySeason(0.1, -t), 'autumn')
  assert.equal(classifySeason(0.1, -t + 1e-9), 'summer')
  // Down month: exactly +2% turns to spring, just inside the band stays winter.
  assert.equal(classifySeason(-0.1, t), 'spring')
  assert.equal(classifySeason(-0.1, t - 1e-9), 'winter')
  // A month at exactly 0 counts as up.
  assert.equal(classifySeason(0, 0), 'summer')
  assert.equal(classifySeason(0, -t), 'autumn')
})

test('season: weighted change caps one token at 40% and returns null without data', () => {
  const rows = [
    { marketCapUsd: 900, change7d: 1, change30d: 0.5 },
    { marketCapUsd: 50, change7d: 0, change30d: null },
    { marketCapUsd: 50, change7d: 0, change30d: 0 },
  ]
  assert.equal(SEASON_RULES.tokenWeightCap, RULES.tokenWeightCap)
  // The giant is 90% of the market cap but weighs 40%.
  assert.ok(Math.abs((seasonChange(rows, 'change7d') as number) - 0.4) < 1e-9)
  assert.equal(seasonChange([], 'change7d'), null)
  assert.equal(seasonChange([{ marketCapUsd: 10, change7d: null }], 'change7d'), null)
  assert.equal(seasonChange([{ marketCapUsd: 10, change7d: 0.1 }], 'change30d'), null)
  assert.ok(seasonChange(rows, 'change30d') !== null)
})

test('season: relative strength band and breadth', () => {
  const b = SEASON_RULES.relStrengthBand
  assert.equal(relativeStrength(0.1, 0.1 - b - 0.001), 'ahead')
  assert.equal(relativeStrength(0.1, 0.1 + b + 0.001), 'behind')
  assert.equal(relativeStrength(0.1, 0.1), 'with')
  assert.equal(relativeStrength(0.03, 0), 'with')
  assert.deepEqual(breadth([{ change7d: 0.1 }, { change7d: -0.1 }, { change7d: 0 }, { change7d: null }]), { up: 1, total: 3 })
  assert.deepEqual(breadth([]), { up: 0, total: 0 })
})

test('season: change over a daily series, and null when the series is too short', () => {
  const day = 86_400_000
  const series = Array.from({ length: 32 }, (_, i) => [i * day, 100 + i] as [number, number])
  assert.ok(Math.abs((seriesChange(series, 30) as number) - (131 / 101 - 1)) < 1e-9)
  assert.ok(Math.abs((seriesChange(series, 7) as number) - (131 / 124 - 1)) < 1e-9)
  assert.ok(Math.abs((seriesChange(series, 7, 248) as number) - 1) < 1e-9, 'a current value replaces the last point')
  assert.equal(seriesChange(series.slice(-10), 30), null)
  assert.equal(seriesChange([], 30), null)
})

test('climate: Solana counts each token once, nodata Pots have no season, market without history is null', () => {
  const tok = (id: string, m: number, c7: number, c30: number) => ({ id, symbol: id, name: id, image: null, priceUsd: 1, marketCapUsd: m, volume24hUsd: 1, change7d: c7, change14d: 0, change30d: c30 })
  const pots = [
    { id: 'a', status: 'ok' as const, members: [tok('x', 100, 0.1, 0.2), tok('y', 100, 0.1, 0.2), tok('z', 100, 0.1, 0.2)] },
    { id: 'b', status: 'ok' as const, members: [tok('x', 100, 0.1, 0.2), tok('u', 100, -0.2, -0.3), tok('v', 100, -0.2, -0.3)] },
    { id: 'c', status: 'nodata' as const, members: [tok('w', 100, 0.5, 0.5)] },
  ]
  const c = buildClimate(pots, { trend30d: null, momentum7d: null, fearGreed: { value: 14, sentiment: 'extreme_fear' } })!
  assert.equal(c.solana.breadth.total, 6)
  assert.equal(c.solana.breadth.up, 4)
  assert.equal(c.sectors.a.season, 'summer')
  assert.equal(c.sectors.a.vsSolana, 'ahead')
  assert.equal(c.sectors.b.season, 'winter')
  assert.equal(c.sectors.b.vsSolana, 'behind')
  assert.deepEqual(c.sectors.c, { season: null, trend30d: null, momentum7d: null, vsSolana: null })
  assert.equal(c.market.season, null)
  assert.equal(c.market.fearGreed?.value, 14)
  assert.equal(buildClimate([{ id: 'a', status: 'ok', members: [] }], { trend30d: 0.1, momentum7d: 0.1, fearGreed: null }), null)
})

test('recorded snapshot carries climate with a season for Solana and for every Pot with data', async () => {
  const snap = (await import('./fixtures/garden-snapshot.json')).default as unknown as import('./types').GardenSnapshot
  assert.ok(snap.climate, 'fixture has climate')
  assert.ok(['summer', 'autumn', 'winter', 'spring'].includes(snap.climate!.solana.season))
  for (const p of snap.pots) {
    const sector: { season: string | null } | undefined = snap.climate!.sectors[p.id]
    assert.ok(sector, `sector ${p.id}`)
    assert.equal(sector!.season === null, p.status !== 'ok', `season presence for ${p.id}`)
  }
})

test('sector to legs: mapped by CoinGecko id, largest first, max 5, whole percents summing to 100', () => {
  const ids = new Map([['a', 'AAA'], ['b', 'BBB'], ['c', 'CCC'], ['d', 'DDD'], ['e', 'EEE'], ['f', 'FFF']])
  const m = (id: string, marketCapUsd: number) => ({ id, marketCapUsd })
  assert.deepEqual(sectorLegs([m('b', 300), m('x', 9999), m('a', 600), m('c', 100)], ids), [{ symbol: 'AAA', weight: 60 }, { symbol: 'BBB', weight: 30 }, { symbol: 'CCC', weight: 10 }])
  const six = sectorLegs([m('a', 6), m('b', 5), m('c', 4), m('d', 3), m('e', 2), m('f', 1)], ids)!
  assert.deepEqual(six.map(l => l.symbol), ['AAA', 'BBB', 'CCC', 'DDD', 'EEE'])
  assert.equal(six.reduce((s, l) => s + l.weight, 0), 100)
  const skewed = sectorLegs([m('a', 1e9), m('b', 1), m('c', 1)], ids)!
  assert.equal(skewed.reduce((s, l) => s + l.weight, 0), 100)
  assert.ok(skewed.every(l => Number.isInteger(l.weight) && l.weight >= 1))
})

test('sector to legs: fewer than 2 mapped assets gives no link', () => {
  const ids = new Map([['a', 'AAA']])
  assert.equal(sectorLegs([{ id: 'a', marketCapUsd: 5 }, { id: 'zz', marketCapUsd: 9 }], ids), null)
  assert.equal(sectorLegs([], ids), null)
  assert.equal(makePotfolioHref({ name: 'AI', members: [] }, ids), null)
  // Two ids that map to one registered asset count once.
  assert.equal(sectorLegs([{ id: 'a', marketCapUsd: 5 }, { id: 'a2', marketCapUsd: 4 }], new Map([['a', 'AAA'], ['a2', 'AAA']])), null)
})

test('sector to legs: the link opens the create form with the same legs', () => {
  const ids = new Map([['jup', 'JUP'], ['pyth', 'PYTH']])
  const href = makePotfolioHref({ name: 'DeFi', members: [{ id: 'jup', marketCapUsd: 3 }, { id: 'pyth', marketCapUsd: 1 }] as never }, ids)!
  const p = parsePrefill(href.split('?')[1], ['JUP', 'PYTH'])!
  assert.equal(p.name, 'DeFi Garden')
  assert.deepEqual(p.legs, [{ symbol: 'JUP', weight: 75 }, { symbol: 'PYTH', weight: 25 }])
  assert.equal(p.total, 100)
})

test('potInsight: names the token that moved the Pot most, in the direction of the move', async () => {
  const { potInsight } = await import('./insight')
  const t = (symbol: string, mcap: number, c7: number | null) => ({ id: symbol.toLowerCase(), symbol, name: symbol, image: null, priceUsd: 1, marketCapUsd: mcap, volume24hUsd: mcap / 20, change7d: c7, change14d: null })
  const down = potInsight({ status: 'ok', change7d: -0.12, members: [t('AAA', 400, -0.2), t('BBB', 300, -0.1), t('CCC', 300, 0.05)] })
  assert.equal(down.driver?.symbol, 'AAA')
  assert.deepEqual(down.breadth, { up: 1, total: 3 })
  assert.equal(down.best?.symbol, 'CCC')
  assert.match(down.text, /AAA -20\.0% moved it most/)
  assert.match(down.text, /best CCC \+5\.0%/)
  assert.ok(down.turnover24h !== null && Math.abs(down.turnover24h - 0.05) < 1e-9)
  const up = potInsight({ status: 'ok', change7d: 0.1, members: [t('AAA', 500, 0.2), t('BBB', 500, -0.05)] })
  assert.equal(up.driver?.symbol, 'AAA')
  assert.match(up.text, /worst BBB -5\.0%/)
  const empty = potInsight({ status: 'nodata', change7d: null, members: [] })
  assert.equal(empty.driver, null)
  assert.match(empty.text, /Not enough/)
})
