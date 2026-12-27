// The sections "Por que você vai gostar" and "Por que você pode não gostar"
// (#3825), on a title's page and on the Cartaz of a Sessão. Apart from
// `title-page.ts`: on the site that file loads with the player, and the
// Cartaz, which every screen loads, reading it from there made a loop that
// stopped every page.

import { listed, plural } from './words.ts'

type NamedTitle = {
  readonly id: string
  /** "Cais (2010)". */
  readonly title: string
}

/** What the card of a reason shows (#4527): the face of the person it goes
 * through, up to three titles she rated that support it, or that it comes from
 * people of similar taste. The titles of a person take the place of a face
 * that does not come. */
export type ReasonPicture =
  | {
      readonly kind: 'person'
      readonly person: string
      readonly titles: readonly NamedTitle[]
    }
  | { readonly kind: 'titles'; readonly titles: readonly NamedTitle[] }
  | { readonly kind: 'people' }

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
  /** None from a server before #4527, and for a reason about neither a person
   * nor a title she rated. */
  readonly picture?: ReasonPicture
}

/** What of `picture` the card draws once the images of the `broken` ids
 * failed: a face, else the posters that are left, else the icon of what the
 * reason comes from. */
export const drawnPicture = (
  picture: ReasonPicture | undefined,
  broken: readonly string[],
) => {
  const works = (id: string) => !broken.includes(id)
  const face =
    picture?.kind === 'person' && works(picture.person) ? picture.person : null
  const titles = picture && 'titles' in picture ? picture.titles : []
  return {
    face,
    titles: face === null ? titles.filter(({ id }) => works(id)) : [],
    icon: ({ person: 'you', people: 'people', titles: 'film' } as const)[
      picture?.kind ?? 'titles'
    ],
  }
}

export type DrawnPicture = ReturnType<typeof drawnPicture>

/** The titles whose posters the card draws and its sentence does not name, in
 * words. The sentence always names a person. */
export const pictureWords = (
  { text }: ReasonLine,
  { titles }: Pick<DrawnPicture, 'titles'>,
) => {
  const unnamed = titles
    .map(({ title }) => title)
    .filter((title) => !text.includes(title))
  return unnamed.length > 0 ? `Entre eles, ${listed(unnamed)}.` : null
}

/** What the card says to a screen reader: the sentence, then what its picture
 * adds to it. */
export const reasonLabel = (
  line: ReasonLine,
  drawn: Pick<DrawnPicture, 'titles'>,
) => [line.text, pictureWords(line, drawn)].filter(Boolean).join(' ')

/** Her reasons on one side, for the title or against it, the one that counts
 * most first. */
export type ReasonSection = {
  readonly title: string
  /** Its cards have the mark of what weighs against. */
  readonly against?: true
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
  from: 'De onde vem',
  whole: 'O motivo inteiro',
  close: 'Fechar',
  source: (source: string) => `Fonte: ${source}`,
} as const

/** The line at the card's foot: its Fonte, or that it joins others. */
export const reasonFoot = ({ source, details }: ReasonLine) =>
  source ? REASONS.source(source) : details && REASONS.details

/** The sections of `lines`, each side with something to say. */
export function reasonSections(
  lines: readonly (ReasonLine & { readonly against: boolean })[],
  seen: boolean,
): readonly ReasonSection[] {
  const side = (against: boolean): ReasonSection => ({
    title: REASONS[against ? 'against' : 'for'][seen ? 'seen' : 'title'],
    ...(against && { against: true as const }),
    lines: lines
      .filter((line) => line.against === against)
      .map(({ text, source, details, picture }) => ({
        text,
        ...(source && { source }),
        ...(details && { details }),
        ...(picture && { picture }),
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
