// The text of a drawn card (#1994, map #1993): the link previews and the Retrospectiva's image are SVGs the server
// turns into pictures (`platform/card-image.ts`), and an SVG never wraps or cuts a line. So each line is cut, or a
// paragraph broken into lines, by an estimate of Archivo's letters: enough to keep a title inside the card, never
// exact. The families are the two TTFs the server hands to resvg.

/** A link preview's size, the one WhatsApp shows large. */
export const CARD_WIDTH = 1200
export const CARD_HEIGHT = 630

/** Archivo at the display's width (titles, numbers) and at the reading
 * one (words). */
export const CONDENSED = 'Archivo Condensed'
export const ARCHIVO = 'Archivo'

/** Archivo's mean letter width, in ems, by family. */
const EM = { [CONDENSED]: 0.41, [ARCHIVO]: 0.52 } as const
export type CardFamily = keyof typeof EM

/** The SVG's font of a family. resvg has the condensed TTF by its name; a
 * browser (Storybook) has only the variable Archivo, condensed by its
 * stretch. */
export const fontOf = (family: CardFamily) =>
  family === CONDENSED
    ? { fontFamily: `${CONDENSED}, ${ARCHIVO}`, fontStretch: 'condensed' }
    : { fontFamily: ARCHIVO }

const GRAPHEMES = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' })

/** The letters of `text` as a reader sees them (an accent with its
 * letter). */
export const lettersOf = (text: string) =>
  Array.from(GRAPHEMES.segment(text), (part) => part.segment)

/** How many letters fit `width` pixels at `size`. */
const room = (width: number, size: number, family: CardFamily) =>
  Math.max(1, Math.floor(width / (size * EM[family])))

/** `text` cut with "…" to fit `width` pixels at `size`. */
export const fitText = (
  text: string,
  width: number,
  size: number,
  family: CardFamily = ARCHIVO,
): string => {
  const letters = room(width, size, family)
  const chars = lettersOf(text)
  return chars.length <= letters
    ? text
    : `${chars
        .slice(0, Math.max(1, letters - 1))
        .join('')
        .trimEnd()}…`
}

/** `text` broken into at most `lines` lines of `width` pixels, between
 * words; the last line is cut with "…" when the text goes on. */
export const wrapText = (
  text: string,
  width: number,
  size: number,
  lines: number,
  family: CardFamily = ARCHIVO,
): string[] => {
  const letters = room(width, size, family)
  const out: string[] = []
  let line = ''
  const words = text.split(/\s+/).filter(Boolean)
  for (const [i, word] of words.entries()) {
    const next = line ? `${line} ${word}` : word
    if (lettersOf(next).length <= letters || !line) {
      line = next
      continue
    }
    if (out.length === lines - 1)
      return [
        ...out,
        fitText(`${line} ${words.slice(i).join(' ')}`, width, size, family),
      ]
    out.push(line)
    line = word
  }
  return line ? [...out, fitText(line, width, size, family)] : out
}
