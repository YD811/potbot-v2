import type { Config } from 'tailwindcss'

// PotBot design system v3 (Oct 2026). Dark is the default palette; the
// light ("Normie") theme is applied through the overrides in globals.css.
// Night garden palette (Dec 2026): ink-navy base, one periwinkle accent. Mint is reserved for growth, positive
// change, live status and the plant. No neon, no glow.
const config: Config = {
  content: [
    './src/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        'pot-dark': '#0C1220',
        'pot-card': '#131B2C',
        'pot-border': '#233049',
        'pot-green': '#6EE7A8',   // mint: growth, positive change, live
        'pot-accent': '#8EA2FF',  // periwinkle: the only accent
        'pot-amber': '#7DD3FC',   // second chart series
        'pot-muted': '#C5CFE0',
        'pot-ink': '#EAF0FA',
        bg: '#0C1220',
        surface: '#131B2C',
        border: '#233049',
        purple: '#8EA2FF',
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'Instrument Sans', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'Instrument Sans', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'IBM Plex Mono', 'Menlo', 'monospace'],
      },
      transitionTimingFunction: {
        pot: 'cubic-bezier(.2,.8,.2,1)',
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        float: 'breathe 6s ease-in-out infinite',
        breathe: 'breathe 6s ease-in-out infinite',
      },
      keyframes: {
        breathe: {
          '0%, 100%': { transform: 'scale(1)' },
          '50%': { transform: 'scale(1.015)' },
        },
      },
    },
  },
  plugins: [],
}

export default config
