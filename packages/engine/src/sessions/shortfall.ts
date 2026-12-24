import { Effect, Schema } from 'effect'
import { num, text } from '../sqlite/row.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { ADDITION_FIELDS, withAddition } from '../reading/names.ts'
import { readRequest } from '../reading/read-request.ts'
import { REQUEST_READING_MAX_LENGTH } from '../reading/limits.ts'
import type { ReadFields } from '../reading/reader.ts'
import type {
  Constraint,
  RelaxedConstraint,
} from '../recommendation/constraints.ts'
import {
  readConstraints,
  isShortSimilarWarning,
} from '../recommendation/constraints/index.ts'
import {
  isKept,
  type Regenerate,
  isKeptWarning,
} from '../recommendation/kept.ts'
import { listText } from '../evidence/wording.ts'
import type { Recommendation } from '../recommendation/ranking.ts'

// Satisfação [satisfaction] and Discordância [disagreement] (#171), from the reactions of a set of Sessions, after
// Stratigi et al. (see #170). A reaction goes from 0 to 1. `evaluate` measures the online window with it; the
// default Regra, each Presente's recent shared Sessions (#176).
//
// - Each Presente's satisfaction: the mean of her reactions in the set.
// - In each group Session (two or more Presentes reacted): the lowest
//   reaction, and the disagreement, highest minus lowest. `minimum` and
//   `disagreement` are their means over those Sessions.

interface WindowSatisfaction {
  /** Sessions in the window where she reacted. */
  readonly sessions: number
  readonly satisfaction: number
}

export interface Satisfaction {
  /** By Pessoa, in slug order. */
  readonly people: Readonly<Record<string, WindowSatisfaction>>
  readonly groupSessions: number
  readonly minimum: number | null
  readonly disagreement: number | null
}

const mean = (values: ReadonlyArray<number>): number | null =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : null

export const satisfaction = (
  db: Connection,
  sessions: ReadonlyArray<string>,
): Effect.Effect<Satisfaction, SqliteError> =>
  Effect.gen(function* () {
    const bySession = new Map<string, number[]>()
    const byPerson = new Map<string, number[]>()
    for (const row of yield* db.all(
      `SELECT sessao, pessoa, valor FROM reacoes
       WHERE sessao IN (SELECT value FROM json_each(?))
       ORDER BY pessoa, sessao, fato_id`,
      JSON.stringify(sessions),
    )) {
      const value = num(row, 'valor')
      const session = text(row, 'sessao')
      const person = text(row, 'pessoa')
      bySession.set(session, [...(bySession.get(session) ?? []), value])
      byPerson.set(person, [...(byPerson.get(person) ?? []), value])
    }
    const groups = [...bySession.values()].filter((v) => v.length > 1)
    return {
      people: Object.fromEntries(
        [...byPerson].map(([person, values]) => [
          person,
          { sessions: values.length, satisfaction: mean(values)! },
        ]),
      ),
      groupSessions: groups.length,
      minimum: mean(groups.map((v) => Math.min(...v))),
      disagreement: mean(groups.map((v) => Math.max(...v) - Math.min(...v))),
    }
  })

const fields = ADDITION_FIELDS.filter(
  (field) => field !== 'attendees' && field !== 'panel',
)
/** A comment never moves the Painel, so its words stay the Climas':
 * "algo mais leve" is the Clima leve in the free places (#359), not the
 * step of the slider an Acrescentar reads (#501). */
const unread = ['panel'] as const

/** Read each comment on its own, since a note about one film can end
 * with words that would change the reading of the next comment. */
export const readRefillComments = (saved: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    let request: ReadFields = {}
    const comments = new Set(saved)
    for (const text of comments) {
      if (text.length > REQUEST_READING_MAX_LENGTH) continue
      const read = yield* readRequest({ text, fields, unread })
      request = withAddition(request, read.request)
    }
    return request
  })

/** The comment can narrow the refill pool. The request and Vetos still
 * apply to the whole Cartaz, including its kept films. */
export const refillConstraints = (
  request: ReadFields,
  regenerate: Regenerate,
) =>
  Effect.map(readConstraints(request), (constraints) =>
    constraints
      .filter((constraint) => constraint.name !== 'series_order')
      .map((constraint): Constraint => ({
        ...constraint,
        appliesTo: (filmId) => !isKept(regenerate, filmId),
      })),
  )

// The Falta [shortfall] of a version (#357, map #355): fewer films passed than the Recomendação asked, or the
// engine relaxed a Restrição to fill it (#358). The version of the Session stores it and the Cartaz says it in a
// strip at its top; without it the list would shrink in silence.

/** A Restrição the engine relaxed to fill the list (#358). */
type ShortfallRelaxed = RelaxedConstraint

export interface Shortfall {
  /** How many films the request asked. */
  readonly asked: number
  /** How many it got. */
  readonly found: number
  /** The titles of the Parecido's references, when one was asked: its
   * similar films are the ones that ran out. Empty without one. */
  readonly similar: ReadonlyArray<string>
  /** The tags of `onlyTags`, when asked (#587): the films of those tags
   * are the ones that ran out, and they never relax. Absent without. */
  readonly tags?: ReadonlyArray<string>
  /** What was relaxed to fill the list, in the order it was. */
  readonly relaxed: ReadonlyArray<ShortfallRelaxed>
  /** The names of the people of Com fulano (#649), when it was asked: the
   * list is short of films with them. Absent without it. */
  readonly people?: ReadonlyArray<string>
  /** Only films from the Presentes' lists were asked (`watchlist_only`,
   * #504): they are the ones that ran out. */
  readonly lists?: true
  /** Only films on the group's services were asked (`only_ours`, #500),
   * which never relaxes: they are the ones that ran out. */
  readonly ours?: true
  /** Only anime were asked (#3190): they are the ones that ran out. */
  readonly anime?: true
}

const titlesOf = (recommendation: Recommendation): ReadonlyArray<string> => {
  const titles = recommendation.constraints['similar']?.['titles']
  return Array.isArray(titles) ? titles.map(String) : []
}

const onlyTagsOf = (
  recommendation: Recommendation,
): Pick<Shortfall, 'tags'> => {
  const tags = recommendation.constraints['only_tag']?.['tags']
  return Array.isArray(tags) && tags.length > 0
    ? { tags: tags.map(String) }
    : {}
}

const peopleOf = (recommendation: Recommendation): ReadonlyArray<string> => {
  const names = recommendation.constraints['with_person']?.['names']
  return Array.isArray(names) ? names.map(String) : []
}

/** The Falta of a Recomendação that asked for `asked` films; undefined
 * when the list is full and nothing was relaxed. */
export const shortfallOf = (
  recommendation: Recommendation,
  asked: number,
  relaxed: ReadonlyArray<ShortfallRelaxed> = [],
): Shortfall | undefined => {
  const found = recommendation.films.length
  if (found >= asked && relaxed.length === 0) return undefined
  const people = peopleOf(recommendation)
  return {
    asked,
    found,
    similar: titlesOf(recommendation),
    ...onlyTagsOf(recommendation),
    relaxed,
    ...(people.length > 0 && { people }),
    ...('watchlist_only' in recommendation.constraints && {
      lists: true as const,
    }),
    ...('only_ours' in recommendation.constraints && {
      ours: true as const,
    }),
    ...('anime' in recommendation.constraints && { anime: true as const }),
  }
}

/** The words of the strip for the list's kind: a Session of Séries de
 * TV says "séries" where a film Session says "filmes" (#934, extending
 * #804 to the Falta), and one of anime, of either kind, "animes" (#3190). */
const NOUNS = {
  film: {
    one: 'filme',
    many: 'filmes',
    none: 'Nenhum filme',
    the: 'os filmes',
    asked: 'pedidos',
    of: 'dos',
  },
  show: {
    one: 'série',
    many: 'séries',
    none: 'Nenhuma série',
    the: 'as séries',
    asked: 'pedidas',
    of: 'das',
  },
  anime: {
    one: 'anime',
    many: 'animes',
    none: 'Nenhum anime',
    the: 'os animes',
    asked: 'pedidos',
    of: 'dos',
  },
} as const

type Nouns = (typeof NOUNS)[keyof typeof NOUNS]

/** After a relax that did not fill the list: how many came. */
const stillShort = (found: number, asked: number, n: Nouns): string => {
  if (found >= asked) return ''
  return found === 1
    ? ` Veio 1 ${n.of} ${asked} ${n.many} ${n.asked}.`
    : ` Vieram ${found} ${n.of} ${asked} ${n.many} ${n.asked}.`
}

/** Without a Parecido, a list short of films with the people of Com
 * fulano (#649): "Só vieram 3 filmes com Stanley Kubrick". */
const withPeopleText = (
  found: number,
  asked: number,
  people: ReadonlyArray<string>,
  n: Nouns,
): string => {
  const names = listText(people)
  if (found === 0) return `${n.none} com ${names} passou nas Restrições.`
  return found === 1
    ? `Só veio 1 ${n.one} com ${names}, ${n.of} ${asked} ${n.asked}.`
    : `Só vieram ${found} ${n.many} com ${names}, ${n.of} ${asked} ${n.asked}.`
}

/** The strip at the top of the Cartaz: "Acabaram os parecidos com Home
 * Alone; entraram 3 de antes de 1990". `kind` is the list's: a Session of
 * Séries de TV says séries, and one of anime, animes. */
export const shortfallText = (
  shortfall: Shortfall,
  kind: 'film' | 'show' = 'film',
): string => {
  const n = NOUNS[shortfall.anime ? 'anime' : kind]
  const { asked, found, similar, tags = [], relaxed, people = [] } = shortfall
  const what = [
    ...(similar.length > 0 ? [`os parecidos com ${listText(similar)}`] : []),
    ...(tags.length > 0
      ? [
          `${n.the} com ${tags.length === 1 ? 'a tag' : 'as tags'} ${tags.join(' ou ')}`,
        ]
      : []),
  ]
  const ranOut = what.length > 0 ? `Acabaram ${listText(what)}` : null
  if (relaxed.length > 0) {
    const verb =
      relaxed.length === 1 && relaxed[0]?.films === 1 ? 'entrou' : 'entraram'
    const groups = listText(
      relaxed.map(({ films, text }) => `${films} ${text}`),
    )
    return `${ranOut ?? `Faltaram ${n.many}`}; ${verb} ${groups}.${stillShort(found, asked, n)}`
  }
  if (ranOut !== null)
    return `${ranOut}: ${found === 1 ? 'veio 1' : `vieram ${found}`} ${n.of} ${asked} ${n.many} ${n.asked}.`
  if (people.length > 0) return withPeopleText(found, asked, people, n)
  return passedText(found, asked, shortfall, n)
}

/** Which films ran out, after "filmes": " das listas" (#504), " no que
 * vocês têm" (#500), both, or none. */
const whichFilms = ({ lists, ours }: Shortfall): string =>
  [lists && ' das listas', ours && ' no que vocês têm']
    .filter((part) => typeof part === 'string')
    .join(' e')

/** "Só 3 filmes passaram nas Restrições, dos 10 pedidos"; with only the
 * lists asked, "Só 3 filmes das listas passaram" (#504), and with only
 * the group's services, "Só 3 filmes no que vocês têm passaram" (#500). */
const passedText = (
  found: number,
  asked: number,
  shortfall: Shortfall,
  n: Nouns,
): string => {
  const films = whichFilms(shortfall)
  const of = `${n.of} ${asked} ${n.asked}`
  if (found === 0) return `${n.none}${films} passou nas Restrições.`
  if (films !== '')
    return found === 1
      ? `Só 1 ${n.one}${films} passou, ${of}.`
      : `Só ${found} ${n.many}${films} passaram, ${of}.`
  return found === 1
    ? `Só 1 ${n.one} passou nas Restrições, ${of}.`
    : `Só ${found} ${n.many} passaram nas Restrições, ${of}.`
}

const isCount = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
const isStoredShortfall = Schema.is(
  Schema.Struct({
    asked: isCount,
    found: isCount,
    similar: Schema.optionalKey(Schema.Unknown),
    tags: Schema.optionalKey(Schema.Unknown),
    relaxed: Schema.optionalKey(Schema.Unknown),
    people: Schema.optionalKey(Schema.Unknown),
    lists: Schema.optionalKey(Schema.Unknown),
    ours: Schema.optionalKey(Schema.Unknown),
    anime: Schema.optionalKey(Schema.Unknown),
  }),
)
const isStoredTitles = Schema.is(Schema.Array(Schema.String))
const isStoredRelaxed = Schema.is(
  Schema.Struct({
    constraint: Schema.String,
    films: Schema.Int.check(Schema.isGreaterThan(0)),
    text: Schema.String,
  }),
)

/** Reads the Falta of a stored version. Older versions can omit the
 * lists, and an incomplete refill entry cannot describe what came in. */
export const storedShortfall = (value: unknown): Shortfall | undefined => {
  if (!isStoredShortfall(value)) return undefined
  const { asked, found, similar, tags, relaxed, people } = value
  return {
    asked,
    found,
    similar: isStoredTitles(similar) ? similar : [],
    ...(isStoredTitles(tags) && tags.length > 0 && { tags }),
    relaxed: Array.isArray(relaxed) ? relaxed.filter(isStoredRelaxed) : [],
    ...(isStoredTitles(people) && people.length > 0 && { people }),
    ...(value.lists === true && { lists: true as const }),
    ...(value.ours === true && { ours: true as const }),
    ...(value.anime === true && { anime: true as const }),
  }
}

/** The line a Restrição writes on each film it let in, by the Restrições
 * a short list relaxes (#358): a relaxed film has none. */
const PASS_LINE: Readonly<Record<string, string>> = {
  similar: 'parecido com ',
  year: 'lançado em ',
}

/** What puts a film of the list outside the request, when the Falta
 * relaxed something and the film lacks the line of what relaxed (#1229):
 * "não é parecido com Escrever Cartas", "de 1951", both joined. Undefined
 * for a film that passed every Restrição. */
export const outsideRequestOf = (
  shortfall: Shortfall | undefined,
  film: {
    readonly year: number | null
    readonly lines: ReadonlyArray<{ readonly text: string }>
  },
): string | undefined => {
  const parts: string[] = []
  for (const { constraint } of shortfall?.relaxed ?? []) {
    const prefix = PASS_LINE[constraint]
    if (prefix === undefined) continue
    if (film.lines.some((line) => line.text.startsWith(prefix))) continue
    if (constraint === 'similar')
      parts.push(
        shortfall?.similar.length
          ? `não é parecido com ${listText(shortfall.similar)}`
          : 'não é parecido',
      )
    else if (film.year !== null) parts.push(`de ${film.year}`)
  }
  if (parts.length === 2) return `${parts[0]} e é ${parts[1]}`
  return parts[0]
}

// The Recomendação's warnings on the Cartaz (#550, map #454): the version of the Session keeps them and the Cartaz
// says them in its top strip while the Session is open, so a Veto the request lifted (#436), a Clima outside the
// vocabulary or of popularity, or a source without its key does not reach only the chat. A kept film that left is
// in `dropped` and a short Parecido in the Falta, so neither repeats here.

/** The warnings a version stores: each once, in order, without the ones
 * the Session says elsewhere. */
export const versionWarnings = (
  warnings: ReadonlyArray<string>,
): ReadonlyArray<string> =>
  [...new Set(warnings)].filter(
    (warning) => !isKeptWarning(warning) && !isShortSimilarWarning(warning),
  )

const isStoredWarnings = Schema.is(Schema.Array(Schema.String))

/** Reads the warnings of a stored version; none in an older one. */
export const storedWarnings = (value: unknown): ReadonlyArray<string> =>
  isStoredWarnings(value) ? versionWarnings(value) : []
