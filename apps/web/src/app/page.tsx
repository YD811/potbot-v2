import type { Metadata } from 'next'
import { LandingV3 } from '@/components/v3/LandingV3'

export const metadata: Metadata = { alternates: { canonical: '/' } }

/** Home is the v3 landing (design system v3, Oct 2026). The previous landing stays in components/LandingPage.tsx. */
export default function HomePage() {
  return <LandingV3 />
}
