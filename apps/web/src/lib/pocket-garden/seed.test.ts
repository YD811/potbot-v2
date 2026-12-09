import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { ALL_SPECIES, drawSeed, seedInput, sha256Hex, themeOf, THEME_SPECIES } from './seed'

test('sha256 matches node crypto', () => {
  for (const s of ['', 'abc', 'potbot-seed|E1|wallet|mint', 'x'.repeat(55), 'y'.repeat(56), 'z'.repeat(200)]) {
    assert.equal(sha256Hex(s), createHash('sha256').update(s).digest('hex'))
  }
})

test('draw is deterministic and verifiable', () => {
  const a = drawSeed('W1', 'POT1', 'solana')
  const b = drawSeed('W1', 'POT1', 'solana')
  assert.deepEqual(a, b)
  assert.equal(a.hash, createHash('sha256').update(seedInput('W1', 'POT1')).digest('hex'))
  assert.notEqual(drawSeed('W2', 'POT1', 'solana').hash, a.hash)
  assert.notEqual(drawSeed('W1', 'POT1', 'solana', 'E2').hash, a.hash)
})

test('odds are close to 60/25/12/3 and species mostly native', () => {
  const n = 20000
  const count: Record<string, number> = {}
  let native = 0
  for (let i = 0; i < n; i++) {
    const s = drawSeed(`wallet-${i}`, 'POT', 'stock')
    count[s.rarity] = (count[s.rarity] ?? 0) + 1
    if (s.species === THEME_SPECIES.stock) native++
    assert.ok(ALL_SPECIES.includes(s.species))
    if (s.rarity === 'common') assert.equal(s.pattern, 'plain')
    if (s.rarity === 'legendary') assert.equal(s.rim, '#E9C46A')
  }
  const pct = (k: string) => ((count[k] ?? 0) / n) * 100
  assert.ok(Math.abs(pct('common') - 60) < 1.5)
  assert.ok(Math.abs(pct('uncommon') - 25) < 1.5)
  assert.ok(Math.abs(pct('rare') - 12) < 1.2)
  assert.ok(Math.abs(pct('legendary') - 3) < 0.6)
  assert.ok(Math.abs((native / n) * 100 - 85) < 1.5)
})

test('theme from the heaviest category', () => {
  assert.equal(themeOf([{ category: 'stock', weightBps: 6000 }, { category: 'crypto', weightBps: 4000 }]), 'stock')
  assert.equal(themeOf([{ category: undefined, weightBps: 10000 }]), 'crypto')
  assert.equal(themeOf([]), 'crypto')
})
