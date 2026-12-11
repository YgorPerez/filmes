// Age ratings on the scale L, 6, 10, 12, 14, 16, 18
// (`catalogo/classificacao.py`).
//
// The table comes from the age-rating research, with the 6 decided in #15:
// take the minimum age to watch without a guardian and round up to the next
// step, so a conversion never lets a younger child in. Exceptions from the
// research and #15:
//
// - MPA R is 16, not 18 (it agrees with ClassInd in 41% of films, against
//   25%).
// - FSK 6, Kijkwijzer 6 and Medierådet 7 fall on 6.
// - The "all ages" of EIRIN (G) and of the French CNC (tous publics) counts
//   as no information: both come out milder than ClassInd in over 80% of
//   films. So EIRIN and CNC count only when they restrict.
//
// A label outside the table also counts as no information.
//
// A Série de TV [show] (#510) takes TMDB's content rating: BR on the
// ClassInd row, else US on the TV Parental Guidelines', by the same rule
// (TV-Y7 and TV-PG are 10, TV-14 is 14 and TV-MA, 17 and up, is 18).
//
// TMDB's BR certification (#568) is ClassInd's own scale, loaded only for a
// film with no Wikidata ClassInd. Like EIRIN and CNC, its "livre" counts as
// no information: TMDB's L is often a blank the distributor left.

import { casefold, pyStrip } from '../compat/index.ts'
import { PY_WHITESPACE_CLASS } from '../compat/whitespace.ts'

export const AGE_SCALE = ['L', '6', '10', '12', '14', '16', '18'] as const
export type AgeRating = (typeof AGE_SCALE)[number]

/** Wikidata's ClassInd property. */
export const CLASSIND = 'P3216'
/** The `propriedade` of TMDB's BR certification in `classificacoes`. */
export const TMDB_CLASSIND = 'TMDB-BR'
/** The properties on ClassInd's own scale, which beat any other system. */
export const CLASSIND_PROPERTIES: ReadonlySet<string> = new Set([
  CLASSIND,
  TMDB_CLASSIND,
])
/** Wikidata's MPA property; OMDb's `Rated` is read with its row. */
export const MPA = 'P1657'

/** Wikidata property → [system, {normalized label: rating}], in Python's
 * order (it breaks ties between systems). */
const AGE_SYSTEMS: ReadonlyArray<
  readonly [string, string, Readonly<Record<string, AgeRating>>]
> = [
  [
    CLASSIND,
    'ClassInd',
    {
      l: 'L',
      al: 'L',
      livre: 'L',
      '6': '6',
      '10': '10',
      '12': '12',
      '14': '14',
      '16': '16',
      '18': '18',
    },
  ],
  [
    TMDB_CLASSIND,
    'ClassInd',
    {
      '6': '6',
      '10': '10',
      '12': '12',
      '14': '14',
      '16': '16',
      '18': '18',
    },
  ],
  [
    MPA,
    'MPA',
    {
      g: 'L',
      pg: '10',
      m: '10',
      gp: '10',
      'pg-13': '14',
      r: '16',
      'nc-17': '18',
      x: '18',
    },
  ],
  [
    'P2629',
    'BBFC',
    {
      u: 'L',
      pg: '10',
      '12': '12',
      '12a': '12',
      '15': '16',
      '18': '18',
      x: '18',
    },
  ],
  ['P1981', 'FSK', { '0': 'L', '6': '6', '12': '12', '16': '16', '18': '18' }],
  [
    'P2684',
    'Kijkwijzer',
    {
      al: 'L',
      '6': '6',
      '9': '10',
      '12': '12',
      '14': '14',
      '16': '16',
      '18': '18',
    },
  ],
  [
    'P5970',
    'Medierådet',
    {
      a: 'L',
      'tilladt for alle': 'L',
      'suitable for a general audience': 'L',
      '7': '6',
      'suitable for a general audience, but not recommended for children under 7':
        '6',
      '11': '12',
      'for ages 11 and up': '12',
      '12': '12',
      'for ages 12 and up': '12',
      '15': '16',
      'for ages 15 and up': '16',
      '16': '16',
      'prohibited for children under 16': '16',
    },
  ],
  ['P2756', 'EIRIN', { pg12: '12', 'r15+': '16', 'r18+': '18' }],
  [
    'P2758',
    'CNC',
    {
      '-12': '12',
      'no minors under twelve': '12',
      '-16': '16',
      'no minors under sixteen': '16',
      '-18': '18',
      'no minors under eighteen': '18',
      x: '18',
      'x rating (incitement to violence)': '18',
      'x rating (pornographic content)': '18',
    },
  ],
]

/** The systems in Python's order. */
export const SYSTEM_ORDER: ReadonlyArray<string> = AGE_SYSTEMS.map(
  ([, system]) => system,
)

/** The rating in years, to compare with the child's age. L is 0. */
export const ratingAge = (rating: string): number =>
  rating === 'L' ? 0 : Number.parseInt(rating, 10)

const SPACES = new RegExp(`${PY_WHITESPACE_CLASS}+`, 'gu')

/** "FSK 12" becomes "12"; "  PG-13 " becomes "pg-13". */
const normalize = (label: string, system: string): string => {
  let text = casefold(pyStrip(label)).replace(SPACES, ' ')
  const prefix = `${casefold(system)} `
  if (text.startsWith(prefix)) text = text.slice(prefix.length)
  if (system === 'BBFC') {
    if (text.startsWith('certificado '))
      text = text.slice('certificado '.length)
    if (text.endsWith(' certificate'))
      text = text.slice(0, -' certificate'.length)
  }
  return text
}

/** [system, rating] of a label, or `undefined` when the table does not take
 * it (Python's `converter`). */
export const convertRating = (
  property: string,
  label: string,
): readonly [string, AgeRating] | undefined => {
  const entry = AGE_SYSTEMS.find(([p]) => p === property)
  if (entry === undefined) return undefined
  const [, system, table] = entry
  const key = normalize(label, system)
  const rating = Object.hasOwn(table, key) ? table[key] : undefined
  return rating === undefined ? undefined : [system, rating]
}

/** The US system TMDB gives a show's rating in. */
const TV_PARENTAL: Readonly<Record<string, AgeRating>> = {
  'tv-y': 'L',
  'tv-g': 'L',
  'tv-y7': '10',
  'tv-y7-fv': '10',
  'tv-pg': '10',
  'tv-14': '14',
  'tv-ma': '18',
}

/** [system, rating] of a show's TMDB content rating, BR on ClassInd's row
 * and US on the TV Parental Guidelines'; `undefined` off the tables. */
export const convertTmdbRating = (
  country: 'BR' | 'US',
  label: string,
): readonly [string, AgeRating] | undefined => {
  if (country === 'BR') return convertRating(CLASSIND, label)
  const system = 'TV Parental Guidelines'
  const key = normalize(label, system)
  const rating = Object.hasOwn(TV_PARENTAL, key) ? TV_PARENTAL[key] : undefined
  return rating === undefined ? undefined : [system, rating]
}

/** ClassInd's badges. A "6" rounds up to 10, as every age conversion does,
 * so the badge never lets a younger child in. */
export type ClassIndRating = 'L' | '10' | '12' | '14' | '16' | '18'

/** The badges, mildest first. */
export const CLASSIND_BADGES = [
  'L',
  '10',
  '12',
  '14',
  '16',
  '18',
] as const satisfies ReadonlyArray<ClassIndRating>

/** A ClassInd label ("ClassInd 14", "L", "AL") as a badge, or `null` when
 * the table does not take it. */
export const classIndBadge = (label: string): ClassIndRating | null => {
  const converted = convertRating(CLASSIND, label)
  if (converted === undefined) return null
  return converted[1] === '6' ? '10' : converted[1]
}

/** The film's age by the stored `child` chain is at most `?`: the ClassInd
 * rows' when it has any, else every row's highest; none is NULL, so out. */
export const AGE_RATING_SQL = `f.id NOT IN (SELECT filme_id FROM adultos)
  AND coalesce(
    (SELECT max(x.idade) FROM faixas_etarias x
     WHERE x.filme_id = f.id AND x.propriedade IN (${[...CLASSIND_PROPERTIES].map(() => '?').join(', ')})),
    (SELECT max(x.idade) FROM faixas_etarias x WHERE x.filme_id = f.id)
  ) <= ?`
