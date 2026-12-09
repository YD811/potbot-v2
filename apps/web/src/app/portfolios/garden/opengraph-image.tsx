import { getPlantSprite, speciesForSector } from '@/lib/garden/garden-art'
import { SEASON_NAME } from '@/lib/garden/config'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { ImageResponse } from 'next/og'
import { getGarden } from '@/lib/garden/garden.server'
import type { GardenPot } from '@/lib/garden/types'

export const runtime = 'nodejs'
export const revalidate = 900
export const alt = 'Solana Garden: which Solana narratives are blooming, from CoinGecko data'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

const CONDITION: Record<GardenPot['condition'], { label: string; color: string }> = {
  rising: { label: 'Rising', color: '#9CCB6E' },
  healthy: { label: 'Healthy', color: '#C9C0B0' },
  frozen: { label: 'Frozen', color: '#8DB8E8' },
  wilting: { label: 'Wilting', color: '#E07A4F' },
}

const pct = (v: number | null) => (v === null ? 'n/a' : `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`)

/** Shared-link card for /portfolios/garden: the whole garden this week, one plant per narrative. */
export default async function OgImage() {
  const art = (sprite: string) =>
    readFile(path.join(process.cwd(), 'public', `${sprite}.png`))
      .then(b => `data:image/png;base64,${b.toString('base64')}`)
      .catch(() => null)

  let pots: GardenPot[] = []
  let season: string | null = null
  try {
    const garden = await getGarden()
    pots = garden.pots
    season = garden.climate ? SEASON_NAME[garden.climate.solana.season] : null
  } catch {
    pots = []
  }
  const plants = await Promise.all(
    pots.map(p => art(p.status === 'nodata' ? getPlantSprite(null, 1, 'nodata') : getPlantSprite(speciesForSector(p.id), p.stage, p.condition))),
  )
  const leader = pots.filter(p => p.status === 'ok' && p.change7d !== null).sort((a, b) => (b.change7d ?? 0) - (a.change7d ?? 0))[0]

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: '#14120F', padding: '48px 56px', fontFamily: 'Georgia, serif' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontSize: 20, letterSpacing: 4, color: '#E07A4F', fontFamily: 'monospace' }}>{season ? `SOLANA GARDEN · SOLANA SEASON: ${season.toUpperCase()}` : 'SOLANA GARDEN · THIS WEEK'}</span>
            <span style={{ marginTop: 10, fontSize: 56, fontWeight: 600, color: '#F2ECE0', letterSpacing: -1 }}>Which Solana narratives are blooming?</span>
          </div>
        </div>
        {leader ? (
          <span style={{ marginTop: 8, fontSize: 26, color: '#C9C0B0', fontFamily: 'system-ui, sans-serif' }}>
            {`${leader.name} leads at ${pct(leader.change7d)} in 7 days.`}
          </span>
        ) : null}
        <div style={{ display: 'flex', flex: 1, alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 12 }}>
          {pots.map((p, i) => {
            const w = 150
            const c = CONDITION[p.condition]
            return (
              <div key={p.id} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 136 }}>
                {plants[i] ? (
                  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
                  <img src={plants[i] as string} width={w} height={w * 1.5} style={{ objectFit: 'contain', marginBottom: -w * 0.04 }} />
                ) : null}
                <span style={{ marginTop: 6, fontSize: 20, fontWeight: 600, color: '#F2ECE0', fontFamily: 'system-ui, sans-serif' }}>{p.label}</span>
                <span style={{ marginTop: 2, fontSize: 18, color: p.status === 'nodata' ? '#8A8276' : c.color, fontFamily: 'system-ui, sans-serif' }}>
                  {p.status === 'nodata' ? 'no data' : `${c.label} ${pct(p.condition === 'frozen' ? p.change14d : p.change7d)}`}
                </span>
              </div>
            )
          })}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 18, fontSize: 18, color: '#8A8276', fontFamily: 'monospace' }}>
          <span>potbot.fun/portfolios/garden</span>
          <span>Data provided by CoinGecko</span>
        </div>
      </div>
    ),
    { ...size },
  )
}
