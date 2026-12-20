/**
 * Host split: potbot.fun is the site (landing, docs, careers...), the app lives on its own
 * subdomain (default app.potbot.fun). One Next project serves both; src/proxy.ts routes by host.
 *
 * The split is OFF until NEXT_PUBLIC_APP_ORIGIN is set (e.g. https://app.potbot.fun) in the
 * Vercel production env. Unset: every helper returns relative paths and nothing changes, so
 * previews, *.vercel.app, localhost and mock mode behave exactly as before.
 */

export const SITE_ORIGIN = 'https://potbot.fun'
export const SITE_HOSTS = ['potbot.fun', 'www.potbot.fun']

/** docs.potbot.fun has no site of its own: every path lands on potbot.fun/docs. Always on, split or not. */
export const DOCS_HOST = 'docs.potbot.fun'
export const DOCS_URL = `${SITE_ORIGIN}/docs`

export const APP_ORIGIN = (process.env.NEXT_PUBLIC_APP_ORIGIN ?? '').replace(/\/+$/, '')
export const HOST_SPLIT = APP_ORIGIN.startsWith('https://')
export const APP_HOST = HOST_SPLIT ? new URL(APP_ORIGIN).host : ''

/** Route prefixes that belong to the app (wallet, baskets, points). Everything else is the site. */
export const APP_PATHS = [
  '/portfolios',
  '/bag',
  '/dashboard',
  '/autopilot',
  '/grow',
  '/name',
  '/lab',
  '/admin',
  // Legacy v2 routes: next.config redirects them to /portfolios first, listed so they never stick on the site host.
  '/pots',
  '/my-pots',
  '/vaults',
  '/create',
] as const

export function isAppPath(pathname: string): boolean {
  return APP_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

/** Link to an app route. Absolute (app host) once the split is on, relative before. */
export function appUrl(path: string): string {
  return HOST_SPLIT ? `${APP_ORIGIN}${path}` : path
}

/** Absolute URL of a page for sitemaps and canonicals: app routes on the app host, the rest on the site. */
export function absoluteUrl(path: string): string {
  const pathname = path.split(/[?#]/)[0] || '/'
  return HOST_SPLIT && isAppPath(pathname) ? `${APP_ORIGIN}${path}` : `${SITE_ORIGIN}${path}`
}
