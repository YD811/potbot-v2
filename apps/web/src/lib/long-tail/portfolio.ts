export type BasketLeg = { mint: string; weightBps: number }
export type Allocation = BasketLeg & { amountMinor: bigint }

/** Pure simulation only. Values are not on-chain share quotes. */
export function allocateBasket(amountMinor: bigint, legs: readonly BasketLeg[]): Allocation[] {
  if (amountMinor <= 0n) throw new Error('Amount must be positive')
  if (legs.length < 2 || legs.length > 5) throw new Error('Select two to five assets')
  if (new Set(legs.map(l => l.mint)).size !== legs.length) throw new Error('Duplicate asset')
  if (legs.some(l => !l.mint || !Number.isInteger(l.weightBps) || l.weightBps <= 0 || l.weightBps > 10000)) throw new Error('Invalid weight')
  if (legs.reduce((s, l) => s + l.weightBps, 0) !== 10000) throw new Error('Weights must total 100%')
  const rows = legs.map(l => {
    const product = amountMinor * BigInt(l.weightBps)
    return { ...l, amountMinor: product / 10000n, remainder: product % 10000n }
  })
  let remaining = amountMinor - rows.reduce((s, r) => s + r.amountMinor, 0n)
  const order = rows.map((r, i) => ({ i, remainder: r.remainder })).sort((a, b) => a.remainder === b.remainder ? a.i - b.i : a.remainder > b.remainder ? -1 : 1)
  for (const { i } of order) {
    if (remaining === 0n) break
    rows[i].amountMinor += 1n
    remaining -= 1n
  }
  return rows.map(({ mint, weightBps, amountMinor: allocated }) => ({ mint, weightBps, amountMinor: allocated }))
}

export function concentration(legs: readonly BasketLeg[]) {
  allocateBasket(10000n, legs)
  return {
    largestWeightBps: Math.max(...legs.map(l => l.weightBps)),
    hhi: legs.reduce((s, l) => s + (l.weightBps / 10000) ** 2, 0),
  }
}
