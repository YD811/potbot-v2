const compact = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 2 })
const full = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })

export const NA = 'n/a'

export function usdCompact(v: number | null): string {
  if (v === null) return NA
  return v >= 10_000 ? compact.format(v) : full.format(v)
}

export function price(v: number | null): string {
  if (v === null) return NA
  if (v >= 1) return full.format(v)
  if (v === 0) return '$0'
  return '$' + v.toPrecision(4).replace(/0+$/, '').replace(/\.$/, '')
}

export function pct(v: number | null, digits = 2): string {
  if (v === null || !Number.isFinite(v)) return NA
  return (v * 100).toFixed(digits) + '%'
}

export function age(iso: string | null, at: string): string {
  if (!iso) return NA
  const ms = Date.parse(at) - Date.parse(iso)
  if (!Number.isFinite(ms)) return NA
  const h = ms / 3_600_000
  if (h < 48) return `${Math.max(0, Math.round(h))}h`
  const d = h / 24
  if (d < 60) return `${Math.round(d)}d`
  if (d < 730) return `${Math.round(d / 30)}mo`
  return `${(d / 365).toFixed(1)}y`
}

export function utc(iso: string | null): string {
  if (!iso) return NA
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return NA
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
}

export const shortMint = (m: string) => `${m.slice(0, 4)}…${m.slice(-4)}`
