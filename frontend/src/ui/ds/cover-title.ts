import type { CSSProperties } from 'react'

/** The length of a title's longest word, as `--cover-word`, so the
 * poster-less cover's type (`cover-title`, `cover-fit`) shrinks until that
 * word fits between the margins instead of running off the edge (#1462). */
export function coverWordStyle(title: string): CSSProperties {
  const longest = Math.max(1, ...title.split(/\s+/).map((word) => word.length))
  return { '--cover-word': longest } as CSSProperties
}
