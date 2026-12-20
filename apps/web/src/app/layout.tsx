import type { Metadata, Viewport } from 'next'
// Fonts are self-hosted from npm. Loading them from Google at build time
// failed builds whenever Google's response changed shape.
import '@fontsource/instrument-sans/latin-400.css'
import '@fontsource/instrument-sans/latin-500.css'
import '@fontsource/instrument-sans/latin-600.css'
import '@fontsource/instrument-sans/latin-700.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import Link from 'next/link'
import { Analytics } from '@vercel/analytics/next'
import { AppProviders } from './providers'
import { Navbar } from '@/components/Navbar'
import { BrandWordmark } from '@/components/Brand'
import { appUrl } from '@/lib/hosts'
import { OnboardingTutorial } from '@/components/OnboardingTutorial'
import './globals.css'


export const metadata: Metadata = {
  title: { default: 'PotBot POTfolio: any basket of Solana assets as one liquid token', template: '%s · PotBot' },
  description: 'Any basket of tokenized assets as one token on Solana. Crypto, stocks and real-world assets in one Pot: hold one token, redeem for what is inside any time.',
  applicationName: 'PotBot',
  metadataBase: new URL('https://potbot.fun'),
  icons: {
    icon: [{ url: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { url: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
    apple: [{ url: '/apple-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  // No site-wide canonical: a root canonical '/' cascades and marks every page a duplicate of home.
  openGraph: {
    title: 'PotBot POTfolio: any basket of Solana assets as one liquid token',
    description: 'Any basket of tokenized assets as one token. Hold it, trade it, redeem for what is inside any time.',
    url: 'https://potbot.fun',
    siteName: 'PotBot',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    site: '@PotBot_sol',
    creator: '@CryptoYDao',
    title: 'PotBot POTfolio: any basket of Solana assets as one liquid token',
    description: 'Any basket of tokenized assets as one token. Hold it, trade it, redeem for what is inside any time.',
  },
  manifest: '/manifest.json',
  appleWebApp: { capable: true, statusBarStyle: 'black-translucent', title: 'PotBot' },
}

// Next.js 14 moved viewport + themeColor out of `metadata` into a
// dedicated `viewport` export — anything left in `metadata` triggers
// a runtime warning per route.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: dark)',  color: '#14120F' },
    { media: '(prefers-color-scheme: light)', color: '#F6F1E8' },
  ],
}

// Inline boot script — runs before React hydrates so the page never
// flashes the wrong theme. Reads the new `potbot-theme` key first, then
// falls back to the legacy `pot-theme` key (so existing users keep their
// preference), then to OS preference, then to dark.
const THEME_BOOTSTRAP = `
(function(){
  try {
    var stored = localStorage.getItem('potbot-theme') || localStorage.getItem('pot-theme');
    var theme = stored === 'light' || stored === 'dark'
      ? stored
      : (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    document.documentElement.setAttribute('data-theme', theme);
    if (localStorage.getItem('potbot-devnet-preview-v2')) document.documentElement.setAttribute('data-devnet-dismissed', '1');
    if (theme === 'light') document.documentElement.classList.add('light-theme');
  } catch (e) {
    document.documentElement.setAttribute('data-theme', 'dark');
  }
})();
`.trim()

const FOOTER_COLUMNS: { title: string; links: { label: string; href: string; external?: boolean }[] }[] = [
  {
    title: 'Product',
    links: [
      { label: 'POTfolios', href: appUrl('/portfolios') },
      { label: 'BAG', href: appUrl('/bag') },
      { label: 'How it works', href: '/docs' },
      { label: 'FAQ', href: '/faq' },
    ],
  },
  {
    title: 'Project',
    links: [
      { label: 'Roadmap', href: '/docs#roadmap' },
      { label: 'Careers', href: '/careers' },
      { label: 'Security', href: '/security' },
      { label: 'Status', href: '/status' },
      { label: 'Add to your app', href: '/integrate' },
    ],
  },
  {
    title: 'Legal',
    links: [
      { label: 'Terms of Use', href: '/terms' },
      { label: 'Privacy', href: '/privacy' },
      { label: 'Changelog', href: '/changelog' },
    ],
  },
  {
    title: 'Community',
    links: [
      { label: 'GitHub', href: 'https://github.com/YD811/potbot-v2', external: true },
      { label: 'Docs', href: '/docs' },
      { label: 'X', href: 'https://x.com/PotBot_sol', external: true },
      { label: 'Y-DAO Amsterdam', href: 'https://y-dao.com', external: true },
      { label: 'POTfolio waitlist', href: '/signup' },
    ],
  },
]

const CONTACTS: { label: string; email: string }[] = [
  { label: 'General', email: 'hello@potbot.fun' },
  { label: 'Vulnerability reports', email: 'security@potbot.fun' },
]

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
      </head>
      <body className="min-h-screen bg-pot-dark text-white antialiased flex flex-col">
        <AppProviders>
          <Navbar />

          {/* ── First-time onboarding tutorial ── */}
          <OnboardingTutorial />

          <main className="flex-1 max-w-7xl mx-auto w-full px-3 sm:px-6 lg:px-8 py-6 sm:py-8" style={{ paddingBottom: 'calc(2rem + env(safe-area-inset-bottom))' }}>
            {children}
          </main>

          {/* ── Footer ─────────────────────────────────────────── */}
          <footer className="border-t border-pot-border/40 bg-pot-dark/80 mt-16">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
              {/* Links row */}
              <div className="grid gap-8 mb-8 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_1fr]">
                <div>
                  <Link href="/" className="inline-flex items-center" aria-label="PotBot home">
                    <BrandWordmark height={22} />
                  </Link>
                  <p className="mt-3 max-w-xs text-[13px] leading-relaxed text-pot-muted">
                    Your portfolio. One token. Built in Amsterdam on Solana.
                  </p>
                  <ul className="mt-4 space-y-1 text-[13px] text-pot-muted">
                    {CONTACTS.map((c) => (
                      <li key={c.email}>
                        <a href={`mailto:${c.email}`} className="text-white hover:underline">{c.email}</a>
                        <span className="ml-2 text-[11px]">{c.label}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                {FOOTER_COLUMNS.map((col) => (
                  <nav key={col.title} aria-label={col.title}>
                    <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.14em] text-pot-muted">{col.title}</p>
                    <ul className="space-y-1.5 text-[13px] text-pot-muted">
                      {col.links.map(({ label, href, external }) => (
                        <li key={label}>
                          {external ? (
                            <a href={href} target="_blank" rel="noopener noreferrer" className="hover:text-white transition">{label}</a>
                          ) : (
                            <Link href={href} className="hover:text-white transition">{label}</Link>
                          )}
                        </li>
                      ))}
                    </ul>
                  </nav>
                ))}
              </div>

              {/* Disclaimers */}
              <div className="border-t border-pot-border/30 pt-5 space-y-1.5 text-[12px] text-pot-muted leading-relaxed">
                <p>
                  <span className="font-semibold text-white">Non-custodial:</span>{' '}
                  PotBot is non-custodial software. Assets sit in program-owned accounts with no withdraw instruction; the index token is the only claim on them.
                </p>
                <p>
                  <span className="font-semibold text-white">Risk:</span>{' '}
                  Crypto assets are volatile. You may lose some or all of the funds you deposit. Past performance does not predict future results.
                </p>
                <p>
                  <span className="font-semibold text-white">Not advice:</span>{' '}
                  PotBot is not investment advice. Holders make their own decisions; nothing here is a recommendation to buy or sell any asset.
                </p>
                <p>
                  <span className="font-semibold text-white">Jurisdictions:</span>{' '}
                  Use of PotBot is restricted in certain jurisdictions. By using this app you confirm compliance with your local laws and accept the{' '}
                  <Link href="/terms" className="underline hover:text-white">Terms of Use</Link>.
                </p>
                <p className="pt-1 text-pot-muted/70">
                  © 2026 PotBot · Amsterdam · Built on Solana · Open source ·{' '}
                  <Link href="/terms" className="underline hover:text-white">Terms</Link> ·{' '}
                  <Link href="/privacy" className="underline hover:text-white">Privacy</Link> ·{' '}
                  <a href="https://github.com/YD811/potbot-v2" target="_blank" rel="noopener noreferrer" className="underline hover:text-white">
                    View code
                  </a>
                </p>
              </div>
            </div>
          </footer>
        </AppProviders>
        <Analytics />
      </body>
    </html>
  )
}
