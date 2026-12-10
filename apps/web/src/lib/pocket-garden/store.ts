'use client'

import { useCallback, useEffect, useState } from 'react'
import { sanitizeCare, type CareSettings, type Watering, type Harvest } from './model'

/**
 * Local, per-wallet garden settings: which pots are planted, nickname, care settings.
 * Money and history live on-chain; this only holds preferences. Demo plants also keep
 * their simulated waterings here (clearly marked demo, no funds move).
 */
export interface PlantPrefs {
  seedId: string
  potMint: string | null
  nickname: string
  plantedAt: number
  care: CareSettings
  /** demo only */
  demo?: { costUsd: number; waterings: Watering[]; harvests: Harvest[]; shares: number }
}

export interface GardenPrefs {
  plants: Record<string, PlantPrefs>
  /** demo only: days fast-forwarded, for showing the mechanics in a short video */
  demoOffsetDays?: number
}

const KEY = (owner: string) => `pocket-garden:v1:${owner}`

function read(owner: string): GardenPrefs {
  if (typeof window === 'undefined') return { plants: {} }
  try {
    const raw = window.localStorage.getItem(KEY(owner))
    const g = raw ? (JSON.parse(raw) as GardenPrefs) : { plants: {} }
    for (const p of Object.values(g.plants ?? {})) p.care = sanitizeCare(p.care ?? {})
    return { plants: g.plants ?? {}, demoOffsetDays: g.demoOffsetDays ?? 0 }
  } catch {
    return { plants: {} }
  }
}

export function useGardenPrefs(owner: string) {
  const [prefs, setPrefs] = useState<GardenPrefs>({ plants: {} })
  useEffect(() => setPrefs(read(owner)), [owner])
  const update = useCallback(
    (fn: (g: GardenPrefs) => GardenPrefs) => {
      setPrefs((cur) => {
        const next = fn(cur)
        try {
          window.localStorage.setItem(KEY(owner), JSON.stringify(next))
        } catch {
          /* storage full or blocked: keep in memory */
        }
        return next
      })
    },
    [owner],
  )
  return { prefs, update }
}
