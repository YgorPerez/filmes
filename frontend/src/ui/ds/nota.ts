import type { CSSProperties } from 'react'

/** A Nota on the 1 to 10 scale, as Brazil writes it ("8,3"). */
export function formatNota(n: number): string {
  return n.toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
}

/** A Nota as every screen writes it (#1367): "6 de 10", "8,5 de 10". A string is a
 * Nota the engine already wrote ("8,5"). The one format, so the Perfil, the Feed, the Diário and the name page agree. */
export function ratingText(n: number | string): string {
  return `${typeof n === 'number' ? n.toLocaleString('pt-BR') : n} de 10`
}

/** A Nota or a mean the engine keeps from 0,5 to 5, on the scale of 1 to
 * 10 with one decimal at most: 4.25 is "8,5 de 10". */
export function ratingFromFive(rating: number): string {
  return ratingText(Math.round(rating * 20) / 10)
}

/** How sure a Nota prevista is (#1702), 0 to 1, as a percentage: "80%". */
export function formatConfidence(confidence: number): string {
  return `${Math.round(confidence * 100)}%`
}

/** The Nota prevista with how sure it is (#1702): "previsto 8,5 · 80%",
 * and for a screen reader "previsto 8,5 para você, 80% de confiança". */
export function predictedText(value: number, confidence?: number | null) {
  const rating = formatNota(value)
  const sure = confidence == null ? null : formatConfidence(confidence)
  return {
    shown:
      sure === null ? `previsto ${rating}` : `previsto ${rating} · ${sure}`,
    heard:
      sure === null
        ? `previsto ${rating} para você`
        : `previsto ${rating} para você, ${sure} de confiança`,
  }
}

/** A Presente's Nota prevista on a line of several (#1702): "8,3 (84%)",
 * or the bare "8,3" when the version did not keep how sure it is. */
export function noteWithConfidence(text: string, confidence?: number): string {
  return confidence === undefined
    ? text
    : `${text} (${formatConfidence(confidence)})`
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
