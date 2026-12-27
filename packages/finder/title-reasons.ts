// The sections "Por que você vai gostar" and "Por que você pode não gostar"
// (#3825), on a title's page and on the Cartaz of a Sessão. Apart from
// `title-page.ts`: on the site that file loads with the player, and the
// Cartaz, which every screen loads, reading it from there made a loop that
// stopped every page.

import { plural } from './words.ts'

/** One reason of "Por que você vai gostar" (#3825), a whole sentence of the
 * engine's (`evidence/reasons.ts`) with her own numbers, on 1 to 10. */
export type ReasonLine = {
  readonly text: string
  readonly source?: string
  /** The Evidências it joins: "ver de onde vem". */
  readonly details?: readonly {
    readonly text: string
    readonly source?: string
  }[]
}

/** Her reasons on one side, for the title or against it, the one that counts
 * most first. */
export type ReasonSection = {
  readonly title: string
  readonly lines: readonly ReasonLine[]
}

/** The words over her reasons. On a title she has seen, "vai gostar" would
 * say what she already knows (#930). */
export const REASONS = {
  for: { title: 'Por que você vai gostar', seen: 'O que combina com você' },
  against: {
    title: 'Por que você pode não gostar',
    seen: 'O que não combina com você',
  },
  more: (count: number) => `Mais ${plural(count, 'motivo', 'motivos')}`,
  details: 'Ver de onde vem',
  source: (source: string) => `Fonte: ${source}`,
} as const

/** The sections of `lines`, each side with something to say. */
export function reasonSections(
  lines: readonly (ReasonLine & { readonly against: boolean })[],
  seen: boolean,
): readonly ReasonSection[] {
  const side = (against: boolean): ReasonSection => ({
    title: REASONS[against ? 'against' : 'for'][seen ? 'seen' : 'title'],
    lines: lines
      .filter((line) => line.against === against)
      .map(({ text, source, details }) => ({
        text,
        ...(source && { source }),
        ...(details && { details }),
      })),
  })
  return [side(false), side(true)].filter((section) => section.lines.length > 0)
}

const REASONS_SHOWN = 3

/** The reasons in sight and the ones she opens. */
export const splitReasons = (lines: readonly ReasonLine[]) => ({
  shown: lines.slice(0, REASONS_SHOWN),
  rest: lines.slice(REASONS_SHOWN),
})
