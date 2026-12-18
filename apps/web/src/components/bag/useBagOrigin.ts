'use client'

import { useEffect, useState } from 'react'
import { APP_HOST, APP_ORIGIN, HOST_SPLIT } from '@/lib/hosts'

export const BAG_PROD_ORIGIN = HOST_SPLIT ? APP_ORIGIN : 'https://potbot.fun'

/**
 * Origin for share and invite links: the app host in production (potbot.fun before the host split), the current
 * origin on preview and staging builds (where potbot.fun has no BAG yet).
 */
export function useBagOrigin(): string {
  const [origin, setOrigin] = useState(BAG_PROD_ORIGIN)
  useEffect(() => {
    const h = window.location.hostname
    if (h !== 'potbot.fun' && h !== 'www.potbot.fun' && h !== APP_HOST) setOrigin(window.location.origin)
  }, [])
  return origin
}
