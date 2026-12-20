import type { MetadataRoute } from 'next'
import { HYBRID_POTS, POTS } from '@/lib/garden/config'
import { absoluteUrl } from '@/lib/hosts'

const PAGES: [string, number, 'daily' | 'weekly' | 'monthly'][] = [
  ['', 1, 'daily'],
  ['/portfolios', 0.9, 'daily'],
  ['/portfolios/new', 0.7, 'weekly'],
  ['/portfolios/garden', 0.8, 'daily'],
  ...POTS.map((p): [string, number, 'daily'] => [`/portfolios/garden/${p.id}`, 0.6, 'daily']),
  ...HYBRID_POTS.map((p): [string, number, 'daily'] => [`/portfolios/garden/hybrid/${p.id}`, 0.5, 'daily']),
  ['/long-tail', 0.7, 'weekly'],
  ['/changelog', 0.6, 'weekly'],
  ['/careers', 0.7, 'weekly'],
  ['/integrate', 0.7, 'weekly'],
  ['/status', 0.6, 'weekly'],
  ['/security', 0.7, 'weekly'],
  ['/terms', 0.3, 'monthly'],
  ['/privacy', 0.3, 'monthly'],
  ['/faq', 0.6, 'monthly'],
  ['/docs', 0.8, 'weekly'],
  ['/signup', 0.7, 'monthly'],
  ['/worldsfair', 0.5, 'monthly'],
]

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date()
  return PAGES.map(([path, priority, changeFrequency]) => ({ url: absoluteUrl(path || '/'), lastModified, changeFrequency, priority }))
}
