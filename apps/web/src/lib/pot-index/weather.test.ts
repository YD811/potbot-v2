import { test } from 'node:test'
import assert from 'node:assert/strict'
import { potWeather } from './weather'
test('rising', () => { const w = potWeather([{ weight: 0.5, change7d: 20, change30d: 30 }, { weight: 0.5, change7d: 12, change30d: 10 }])!; assert.equal(w.condition, 'rising'); assert.equal(w.season, 'summer'); assert.ok(Math.abs(w.change7d - 0.16) < 1e-9) })
test('wilting + winter', () => { const w = potWeather([{ weight: 1, change7d: -12, change30d: -20 }])!; assert.equal(w.condition, 'wilting'); assert.equal(w.season, 'winter') })
test('frozen', () => { const w = potWeather([{ weight: 1, change7d: 1, change30d: -2 }])!; assert.equal(w.condition, 'frozen'); assert.equal(w.season, 'winter') })
test('spring', () => { const w = potWeather([{ weight: 1, change7d: 4, change30d: -8 }])!; assert.equal(w.condition, 'healthy'); assert.equal(w.season, 'spring') })
test('autumn', () => { assert.equal(potWeather([{ weight: 1, change7d: -3, change30d: 8 }])!.season, 'autumn') })
test('too little coverage', () => { assert.equal(potWeather([{ weight: 0.3, change7d: 5, change30d: 1 }, { weight: 0.7, change7d: null, change30d: null }]), null) })
