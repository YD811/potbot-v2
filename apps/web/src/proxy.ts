import { NextResponse, type NextRequest } from 'next/server'
import { APP_HOST, APP_ORIGIN, HOST_SPLIT, SITE_HOSTS, SITE_ORIGIN, isAppPath } from '@/lib/hosts'

/**
 * Host split (see lib/hosts.ts). Off unless NEXT_PUBLIC_APP_ORIGIN is set.
 *  - potbot.fun/<app route>   → app host, same path and query
 *  - app host /               → /portfolios (the app's home)
 *  - app host /<site route>   → potbot.fun, same path and query
 * /api, /actions.json, Next assets, files and OG images are served on every host untouched,
 * so Blinks, crons, the MCP and old share links keep working on potbot.fun.
 * Other hosts (previews, *.vercel.app, localhost) are never redirected.
 *
 * 307 while the split beds in, so a rollback isn't stuck in browser caches. Flip to 308 once stable.
 */
const STATUS = 307

export function proxy(req: NextRequest) {
  if (!HOST_SPLIT) return NextResponse.next()

  const host = (req.headers.get('host') ?? '').toLowerCase()
  const { pathname, search } = req.nextUrl

  if (SITE_HOSTS.includes(host)) {
    if (isAppPath(pathname)) return NextResponse.redirect(`${APP_ORIGIN}${pathname}${search}`, STATUS)
    return NextResponse.next()
  }

  if (host === APP_HOST) {
    if (pathname === '/') return NextResponse.redirect(`${APP_ORIGIN}/portfolios${search}`, STATUS)
    if (!isAppPath(pathname)) return NextResponse.redirect(`${SITE_ORIGIN}${pathname}${search}`, STATUS)
  }

  return NextResponse.next()
}

export const config = {
  // Skip API routes, the Blinks registry, Next internals, metadata images and anything with a file extension.
  matcher: ['/((?!api/|_next/|actions\\.json|.*opengraph-image|.*twitter-image|.*\\..*).*)'],
}
