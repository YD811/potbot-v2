import { getPlantSprite, speciesForSector } from '@/lib/garden/garden-art'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { ImageResponse } from 'next/og'
import { POTS } from '@/lib/garden/config'
import { getGarden } from '@/lib/garden/garden.server'
import type { GardenPot } from '@/lib/garden/types'

export const runtime = 'nodejs'
export const revalidate = 900
export const alt = 'A Solana narrative drawn as a plant, from CoinGecko data'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

const CONDITION: Record<GardenPot['condition'], { label: string; color: string; line: string }> = {
  rising: { label: 'Rising fast', color: '#6EE7A8', line: 'Money is flowing in.' },
  healthy: { label: 'Healthy', color: '#C9C0B0', line: 'Moving, but not dramatically.' },
  frozen: { label: 'Frozen', color: '#8DB8E8', line: 'It grew to this size and stopped.' },
  wilting: { label: 'Wilting', color: '#8EA2FF', line: 'Money is leaving.' },
}

const pct = (v: number | null) => (v === null ? 'n/a' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`)
const usd = (v: number) => (v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : `$${(v / 1e6).toFixed(1)}M`)

/** Shared-link card for one Pot: the plant, its state in words, the numbers behind it. */
export default async function OgImage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const def = POTS.find(p => p.id === id)
  let pot: GardenPot | undefined
  try {
    pot = (await getGarden()).pots.find(p => p.id === id)
  } catch {
    pot = undefined
  }
  const ok = pot && pot.status === 'ok'
  const sprite = ok ? getPlantSprite(speciesForSector(id), pot!.stage, pot!.condition) : getPlantSprite(null, 1, 'nodata')
  const plant = await readFile(path.join(process.cwd(), 'public', `${sprite}.png`))
    .then(b => `data:image/png;base64,${b.toString('base64')}`)
    .catch(() => null)
  const c = ok ? CONDITION[pot!.condition] : null
  const name = def?.name ?? 'Solana'

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: '#0C1220', fontFamily: 'Georgia, serif' }}>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '0 0 0 72px', width: 760 }}>
          <span style={{ fontSize: 20, letterSpacing: 4, color: '#8EA2FF', fontFamily: 'monospace' }}>SOLANA GARDEN</span>
          <span style={{ marginTop: 14, fontSize: 64, fontWeight: 600, color: '#EAF0FA', letterSpacing: -1 }}>{`${name} on Solana`}</span>
          {c ? (
            <div style={{ display: 'flex', flexDirection: 'column', marginTop: 18 }}>
              <span style={{ fontSize: 44, color: c.color }}>{`${c.label}. ${c.line}`}</span>
              <span style={{ marginTop: 22, fontSize: 28, color: '#C9C0B0', fontFamily: 'system-ui, sans-serif' }}>
                {`${pot!.stageName} · ${usd(pot!.marketCapUsd)} · 7d ${pct(pot!.change7d)} · 14d ${pct(pot!.change14d)}`}
              </span>
              <span style={{ marginTop: 8, fontSize: 22, color: '#8592AA', fontFamily: 'system-ui, sans-serif' }}>
                {`Top ${pot!.members.length} tokens: ${pot!.members.slice(0, 4).map(m => m.symbol).join(', ')}`}
              </span>
            </div>
          ) : (
            <span style={{ marginTop: 18, fontSize: 32, color: '#8592AA' }}>Not enough data this week.</span>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 44, fontSize: 20, color: '#8592AA', fontFamily: 'monospace' }}>
            <span>{`potbot.fun/portfolios/garden/${id}`}</span>
            <span>Data provided by CoinGecko</span>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'center', width: 440, paddingBottom: 40 }}>
          {plant ? (
            // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
            <img src={plant} width={360} height={540} style={{ objectFit: 'contain' }} />
          ) : null}
        </div>
      </div>
    ),
    { ...size },
  )
}
