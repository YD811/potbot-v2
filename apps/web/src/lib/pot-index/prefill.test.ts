import test from 'node:test'
import assert from 'node:assert/strict'
import { isPersonalPot } from './garden'
import { parsePrefill, prefillHref, suggestSymbol, wholePercents } from './prefill'

const REG = ['SOL', 'BTC', 'ETH', 'JUP', 'PYTH', 'BONK', 'WIF']

test('prefill: name, ticker suggestion and legs from the link', () => {
  const p = parsePrefill('?name=Solana%20Blue%20Chips&legs=SOL:50,BTC:30,ETH:20', REG)!
  assert.equal(p.name, 'Solana Blue Chips')
  assert.equal(p.symbol, 'SBC')
  assert.deepEqual(p.legs, [{ symbol: 'SOL', weight: 50 }, { symbol: 'BTC', weight: 30 }, { symbol: 'ETH', weight: 20 }])
  assert.deepEqual(p.skipped, [])
  assert.equal(p.total, 100)
})

test('prefill: unknown symbols are skipped and named; nothing is rescaled', () => {
  const p = parsePrefill('name=X&legs=sol:50,NOPE:30,ETH:20', REG)!
  assert.deepEqual(p.legs.map((l) => l.symbol), ['SOL', 'ETH'])
  assert.deepEqual(p.skipped, [{ symbol: 'NOPE', reason: 'not registered' }])
  assert.equal(p.total, 70)
})

test('prefill: repeated symbols, bad weights and legs past the limit are skipped', () => {
  const p = parsePrefill('legs=SOL:20,SOL:10,BTC:abc,ETH:0,JUP:-5,PYTH:1.5,BONK:101,ETH:20,BTC:20,JUP:20,PYTH:10,BONK:10,WIF:5', REG)!
  assert.deepEqual(p.legs, [{ symbol: 'SOL', weight: 20 }, { symbol: 'ETH', weight: 20 }, { symbol: 'BTC', weight: 20 }, { symbol: 'JUP', weight: 20 }, { symbol: 'PYTH', weight: 10 }])
  assert.deepEqual(p.skipped.map((x) => x.reason), ['repeated', 'bad weight', 'bad weight', 'bad weight', 'bad weight', 'bad weight', 'over the limit', 'over the limit'])
  assert.equal(p.name, '')
})

test('prefill: nothing to prefill returns null; long names are cut to 32', () => {
  assert.equal(parsePrefill('', REG), null)
  assert.equal(parsePrefill('?ref=abc', REG), null)
  assert.equal(parsePrefill(`name=${'a'.repeat(60)}`, REG)!.name.length, 32)
  assert.equal(parsePrefill('name=%3Cscript%3E', REG)!.symbol, 'SCR')
})

test('prefill: href round trip', () => {
  const legs = [{ symbol: 'JUP', weight: 60 }, { symbol: 'PYTH', weight: 40 }]
  const href = prefillHref('DeFi Garden', legs)
  assert.ok(href.startsWith('/portfolios/new?'))
  const p = parsePrefill(href.split('?')[1], REG)!
  assert.equal(p.name, 'DeFi Garden')
  assert.equal(p.symbol, 'DG')
  assert.deepEqual(p.legs, legs)
})

test('ticker suggestion and whole percents', () => {
  assert.equal(suggestSymbol('AI Garden'), 'AG')
  assert.equal(suggestSymbol('memes'), 'MEME')
  assert.deepEqual(wholePercents([1, 1, 1]), [34, 33, 33])
  assert.deepEqual(wholePercents([50, 30, 20]), [50, 30, 20])
  const tiny = wholePercents([1000, 1, 1, 1, 1])
  assert.equal(tiny.reduce((a, b) => a + b, 0), 100)
  assert.ok(tiny.every((w) => w >= 1))
  assert.deepEqual(wholePercents([]), [])
  assert.deepEqual(wholePercents([0, 0]), [])
})

test('personal Pots: the "Garden · " prefix is hidden unless it is a registry Garden Pot', () => {
  const pot = (name: string, mint: string) => ({ name, indexMint: { toBase58: () => mint } })
  const publicMints = ['PotAI', 'PotMemes']
  assert.equal(isPersonalPot(pot('Garden · My basket', 'Xyz'), publicMints), true)
  assert.equal(isPersonalPot(pot('Garden · AI', 'PotAI'), publicMints), false)
  assert.equal(isPersonalPot(pot('Garden · AI', 'Copycat'), publicMints), true)
  assert.equal(isPersonalPot(pot('AI Garden', 'Xyz'), publicMints), false)
  assert.equal(isPersonalPot(pot('Garden Party', 'Xyz'), publicMints), false)
})
