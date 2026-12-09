/**
 * Remounts on every navigation (unlike layout.tsx). The page starts visible: an enter animation
 * from opacity 0 delayed the first paint of the main content, so there is none here.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
