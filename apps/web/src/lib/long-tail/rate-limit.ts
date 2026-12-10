/**
 * Best-effort per-instance limiter for the discovery route (fixed one-minute window per client key).
 * Serverless instances do not share memory, so this protects the upstream key from a single noisy
 * client, not from a distributed burst. Pair it with platform firewall rules before a public launch.
 */
export function createLimiter(limitPerMinute: number, maxKeys = 5000) {
  const hits = new Map<string, { windowStart: number; count: number }>()
  return function allow(key: string, now = Date.now()): { ok: boolean; retryAfterSeconds: number } {
    const entry = hits.get(key)
    if (!entry || now - entry.windowStart >= 60_000) {
      if (!entry && hits.size >= maxKeys) hits.delete(hits.keys().next().value!)
      hits.set(key, { windowStart: now, count: 1 })
      return { ok: true, retryAfterSeconds: 0 }
    }
    entry.count += 1
    if (entry.count > limitPerMinute) return { ok: false, retryAfterSeconds: Math.ceil((entry.windowStart + 60_000 - now) / 1000) }
    return { ok: true, retryAfterSeconds: 0 }
  }
}
