import type { CSSProperties } from 'react'

/** The IMDb's note, which stays out of 10 ("8,3"). A Pessoa's Nota is `Stars`. */
export function formatNota(n: number): string {
  return n.toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
}

/** A number as the page writes it: pt-BR, "1.234" and "0,5". */
export const formatNumber = (value: number) => value.toLocaleString('pt-BR')

/** Whether every value is the same, one row included. */
export const ties = (items: readonly { value: number }[]) =>
  items.length > 0 && items.every((item) => item.value === items[0]?.value)

/** The length of a title's longest word, as `--cover-word`, so the
 * poster-less cover's type (`cover-title`, `cover-fit`) shrinks until that
 * word fits between the margins instead of running off the edge (#1462). */
export function coverWordStyle(title: string): CSSProperties {
  const longest = Math.max(1, ...title.split(/\s+/).map((word) => word.length))
  return { '--cover-word': longest } as CSSProperties
}

/** How sure a Nota prevista is, " (84%)", or nothing when the version did not keep how sure it is. */
export const sureness = (confidence?: number) =>
  confidence === undefined ? '' : ` (${Math.round(confidence * 100)}%)`

/** The IMDb's note with its votes: "7,4 IMDb · 28 mil votos". */
export const imdbLine = (rating: string | null, votes: string) =>
  rating === null ? `IMDb · ${votes} votos` : `${rating} IMDb · ${votes} votos`
