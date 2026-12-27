import type { EvidenceJson } from '../evidence/ruler.ts'

// The Motivo [reason] of a recommended film (#183): what its strongest Evidence for it says, in a word the Cartaz
// can put a title on.
//
// The Evidence lines are read back from their wording, which lives with each path: the content path
// (`signals/content.ts`: "dirigido por X, como 3 filmes a que deu nota alta" and "deu 10 de 10 a F, também de X";
// "com fotografia de X" goes before "com X" and its "também com X"), Declarados and Relatos about an entity
// (`signals/stated.ts`: `disse "..."; dirigido por X`), the MovieLens neighbours (`signals/neighbors.ts`: "deu 10
// de 10 a F; das 1.000 pessoas...", and an Escolha de grupo's "escolheu o grupo de ...; das 1.000 pessoas que deram
// 8 ou mais a F...") and the taste neighbours (`wording.ts`). Any other line (Já visto, a film line, a guess) is no
// Motivo.
//
// Only Evidence for the film counts: its contribution is positive. The strongest wins, a Wikidata genre's high
// Notas only with no other line (#1088); on a tie, the first Presente's, then her first line. The Presentes who
// share a Motivo are every one with a line for the film that reads as the same Motivo.

/** What a film's Motivo is about: an entity she likes ("Christopher
 * Nolan", "faroeste"), a film she liked ("Fronteira (2008)") or her taste
 * neighbours. */
export type ReasonKind = 'entity' | 'film' | 'taste'

export interface FilmReason {
  readonly kind: ReasonKind
  /** The entity or the film; none for the taste neighbours. */
  readonly name?: string
  /** The Presentes (slugs) with the Motivo, in the Presentes' order. */
  readonly people: ReadonlyArray<string>
}

type Line = Pick<EvidenceJson, 'text' | 'kind' | 'contribution'>

// A line of a Session from before #272 says "deu 5 a" and "deram 4 ou mais"; the Motivo reads both.
const SEED = String.raw`(?:deu [\d,]+(?: de 10)? a|disse que ama|segundo o Dono, ama)`
const HIGH = String.raw`como \d+ (?:filmes?|séries?|títulos?) a que deu nota alta`
// A Nota under 8 of 10 that her percentile reads for her says so after the film (`OWN_SCALE_TEXT`, #272), and its
// share says it whole.
const OWN = String.raw`(?:, uma das notas mais altas que dá)?`
// What links a seed to the film, by the words before the entity. A longer wording comes before the shorter one it
// starts with ("também com fotografia de" before "também com"): the alternation tries them in order.
const SEED_LINK: Readonly<Record<string, ReasonLink>> = {
  'também de': 'director',
  'também escrito por': 'writer',
  'também com fotografia de': 'cinematography',
  'também produzido por': 'producer',
  'também criada por': 'creator',
  'também com': 'cast',
  'também da série': 'series',
  'da mesma coleção': 'tmdbCollection',
}

const NODE_LINK: Readonly<Record<string, ReasonLink>> = {
  'dirigido por': 'director',
  'escrito por': 'writer',
  'da série': 'series',
  'da coleção': 'tmdbCollection',
  'do gênero': 'genre',
  'com fotografia de': 'cinematography',
  'produzido por': 'producer',
  'criada por': 'creator',
}

const SEED_LINK_WORDS = Object.keys(SEED_LINK).join('|')
const NODE_LINK_WORDS = Object.keys(NODE_LINK).join('|')

/** Each wording and what it is about, the more specific first. */
const READINGS: ReadonlyArray<readonly [RegExp, ReasonKind]> = [
  [
    new RegExp(
      String.raw`^${SEED} (.+?)${OWN}; das [\d.]+ pessoas que deram [48] ou mais a ele, \d+% (?:fizeram o mesmo com este|deram 8 ou mais a este)$`,
      'u',
    ),
    'film',
  ],
  [
    /^escolheu o grupo de .+?; das [\d.]+ pessoas que deram 8 ou mais a (.+), \d+% fizeram o mesmo com este$/u,
    'film',
  ],
  [/^[\d.]+ pessoas de gosto parecido deram /u, 'taste'],
  [
    new RegExp(String.raw`^${SEED} .+, (?:${SEED_LINK_WORDS}) (.+)$`, 'u'),
    'entity',
  ],
  [
    new RegExp(String.raw`^(?:${NODE_LINK_WORDS}) (.+?), ${HIGH}`, 'u'),
    'entity',
  ],
  [new RegExp(String.raw`^com (.+?) no elenco, ${HIGH}`, 'u'), 'entity'],
  [
    /^(?:disse|segundo o Dono,) ".*"; (?:dirigido por (.+)|com (.+) no elenco|do gênero (.+)|[^:]+: (.+))$/u,
    'entity',
  ],
]

/** The Motivo a line reads as, without who: `kind` and `name`. */
export const readLine = (text: string): Omit<FilmReason, 'people'> | null => {
  for (const [pattern, kind] of READINGS) {
    const match = pattern.exec(text)
    if (match === null) continue
    const name = match.slice(1).find((group) => group !== undefined)
    return name === undefined ? { kind } : { kind, name }
  }
  return null
}

/** What links the film to an entity Motivo (#1088): a Declarado about
 * the entity, or the content path's link. The section's title says "gosta
 * de" only for a Declarado or a link capped at strong (Teto do elo); a
 * weaker one names the link alone ("Com Stephen Root, de Corra!"). */
export type ReasonLink =
  | 'stated'
  | 'director'
  | 'series'
  | 'tmdbCollection'
  | 'creator'
  | 'writer'
  | 'cast'
  | 'cinematography'
  | 'producer'
  | 'genre'

const SEED_LINE = new RegExp(
  String.raw`^${SEED} (.+?)${OWN}, (${SEED_LINK_WORDS}) .+$`,
  'u',
)
const NODE_LINE = new RegExp(
  String.raw`^(${NODE_LINK_WORDS}) .+?, ${HIGH}`,
  'u',
)
const CAST_LINE = new RegExp(String.raw`^com .+? no elenco, ${HIGH}`, 'u')
const STATED_LINE = /^(?:disse|segundo o Dono,) "/u

/** The link of an entity Motivo's line and, for a seed line, the film it
 * starts from ("Corra! (2017)"); null for any other line. */
export const readLink = (
  text: string,
): { readonly link: ReasonLink; readonly seed?: string } | null => {
  if (STATED_LINE.test(text)) return { link: 'stated' }
  const seed = SEED_LINE.exec(text)
  if (seed !== null) {
    const link = SEED_LINK[seed[2] ?? '']
    return link === undefined ? null : { link, seed: seed[1] ?? '' }
  }
  const node = NODE_LINE.exec(text)
  if (node !== null) {
    const link = NODE_LINK[node[1] ?? '']
    return link === undefined ? null : { link }
  }
  return CAST_LINE.test(text) ? { link: 'cast' } : null
}

export const sameReason = (
  a: Omit<FilmReason, 'people'>,
  b: Omit<FilmReason, 'people'>,
) => a.kind === b.kind && a.name === b.name

const genreAggregate = (text: string) => readLink(text)?.link === 'genre'

/** The Evidência behind each Presente's reasons for the film, each line
 * counting what its reason does: the Motivo is then the reason that counts
 * most, and none that nobody reads (#3826). */
export const linesBehind = (film: {
  readonly evidence: Readonly<Record<string, ReadonlyArray<EvidenceJson>>>
  readonly reasons: Readonly<
    Record<
      string,
      ReadonlyArray<{
        readonly against: boolean
        readonly weight: number
        readonly evidence: ReadonlyArray<number>
      }>
    >
  >
}): Readonly<Record<string, ReadonlyArray<Line>>> =>
  Object.fromEntries(
    Object.entries(film.reasons).map(([person, reasons]) => [
      person,
      reasons
        .filter((reason) => !reason.against)
        .flatMap((reason) =>
          reason.evidence.flatMap((at) => {
            const line = film.evidence[person]?.[at]
            return line === undefined || line.contribution <= 0
              ? []
              : [{ ...line, contribution: reason.weight }]
          }),
        ),
    ]),
  )

/** The film's Motivo from each Presente's Evidence (by slug, in the
 * Presentes' order, the strongest first), or null when no line for the
 * film reads as one. */
export const filmReason = (
  evidence: Readonly<Record<string, ReadonlyArray<Line>>>,
): FilmReason | null => {
  const read = Object.entries(evidence).flatMap(([person, lines]) =>
    lines.flatMap((line) => {
      if (line.kind === 'guess' || line.contribution <= 0) return []
      const reason = readLine(line.text)
      return reason === null
        ? []
        : [
            {
              person,
              reason,
              contribution: line.contribution,
              text: line.text,
            },
          ]
    }),
  )
  // A Wikidata genre held up by her high Notas ("do gênero filme sobre
  // crimes, como 3 filmes...") is the Motivo only when no other line is
  // (#1088): a person or a film she liked says more.
  const telling = read.filter((r) => !genreAggregate(r.text))
  let strongest: (typeof read)[number] | undefined
  for (const candidate of telling.length > 0 ? telling : read)
    if (
      strongest === undefined ||
      candidate.contribution > strongest.contribution
    )
      strongest = candidate
  if (strongest === undefined) return null
  const { reason } = strongest
  const people = Object.keys(evidence).filter((person) =>
    read.some((r) => r.person === person && sameReason(r.reason, reason)),
  )
  return { ...reason, people }
}
