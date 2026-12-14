import { Effect } from 'effect'
import { requestLine } from '../../evidence/Evidence.ts'
import { engineError } from '../../runtime/EngineError.ts'
import type { Candidate } from '../candidates.ts'
import {
  pass,
  type Constraint,
  type ConstraintModule,
  filmsJson,
  type Pass,
  type StoredConstraint,
} from '../constraints.ts'
import { casefold, pyStrip } from '../../compat/text.ts'
import { text, textOrNull } from '../../sqlite/row.ts'
import { listText } from '../../evidence/wording.ts'
import type { Connection } from '../../sqlite/Sqlite.ts'
import { LINK_PREDICATE } from '../../sqlite/vocabulary.ts'

// Ano de lançamento [year]: passes the film released between `since` and
// `until`, both inclusive (`restricoes/ano.py`). A film with no year in the
// Catálogo is out: nobody can say it is in the range.

export interface YearRequest {
  /** `--desde`: only films released that year or later. */
  readonly since?: number
  /** `--ate`: only films released that year or earlier. */
  readonly until?: number
}

/** The range as it reads: "de 1990 em diante", "até 2015", "entre 2012 e
 * 2016". */
const rangeText = (since: number | null, until: number | null): string => {
  if (until === null) return `de ${since} em diante`
  if (since === null) return `até ${until}`
  return `entre ${since} e ${until}`
}

/** What the films a short list let in despite the range are (#358): "de
 * antes de 1990", "de depois de 2015", "de fora de 2012 a 2016", "de
 * outros anos" (a range of one year, on both sides of it). */
const outsideText = (
  films: ReadonlyArray<Candidate>,
  since: number | null,
  until: number | null,
): string => {
  const before = films.some((f) => since !== null && (f.year ?? 0) < since)
  const after = films.some((f) => until !== null && (f.year ?? 0) > until)
  if (before && !after) return `de antes de ${since}`
  if (after && !before) return `de depois de ${until}`
  return since === until ? 'de outros anos' : `de fora de ${since} a ${until}`
}

const year = (since: number | null, until: number | null): Constraint => {
  const inside = (value: number) =>
    (since === null || value >= since) && (until === null || value <= until)
  const line = (film: Candidate) =>
    requestLine(
      film.id,
      `lançado em ${film.year}, ${rangeText(since, until)}`,
      'IMDb',
      film.imdbDate,
      film.id,
    )
  return {
    name: 'year',
    toJson: () => ({ since, until }),
    stored: () => ({ name: 'year', since, until }),
    result: () => ({}),
    // A film with no year stays out: nobody can say where it falls.
    relaxes: (film) => film.year !== null,
    relaxedText: (films) => outsideText(films, since, until),
    evaluate: (_, films) =>
      Effect.succeed(
        new Map(
          [...films.values()]
            .filter((film) => film.year !== null && inside(film.year))
            .map((film) => [film.id, pass([line(film)])]),
        ),
      ),
  }
}

export const yearModule: ConstraintModule<YearRequest> = {
  name: 'year',
  read: ({ since, until }) =>
    Effect.gen(function* () {
      if (since === undefined && until === undefined) return undefined
      if (since !== undefined && until !== undefined && since > until)
        return yield* engineError(
          'invalid_usage',
          `--desde ${since} depois de --ate ${until}`,
        )
      return year(since ?? null, until ?? null)
    }),
  label: (stored) =>
    rangeText(
      (stored['since'] as number | null | undefined) ?? null,
      (stored['until'] as number | null | undefined) ?? null,
    ),
}

// Idioma original [language] (P364): only when asked, passes the film that
// has the language asked among its original ones (`restricoes/idioma.py`).
// A film with no language in the Catálogo is out. The request holds by ISO
// code ("pt"), by name ("português") or by QID.

export interface LanguageRequest {
  /** `--idioma`: "pt", "português" or the QID. */
  readonly language?: string
}

const language = (asked: string): Constraint => ({
  name: 'language',
  toJson: () => ({ language: asked }),
  stored: () => ({ name: 'language', language: asked }),
  result: () => ({}),
  evaluate: (context, films) =>
    Effect.gen(function* () {
      const target = casefold(asked)
      const verdicts = new Map<string, Pass>()
      for (const row of yield* context.db.all(
        `SELECT * FROM idiomas_originais
           WHERE filme_id IN (SELECT value FROM json_each(?))
           ORDER BY filme_id, fato_id`,
        filmsJson(films),
      )) {
        const filmId = text(row, 'filme_id')
        if (verdicts.has(filmId)) continue
        const names = [
          textOrNull(row, 'codigo') ?? '',
          text(row, 'rotulo'),
          text(row, 'idioma_id'),
        ].map(casefold)
        if (names.includes(target))
          verdicts.set(
            filmId,
            pass([
              requestLine(
                filmId,
                `idioma original ${text(row, 'rotulo')}`,
                `${text(row, 'fonte')} P364`,
                textOrNull(row, 'data'),
                text(row, 'fato_id'),
              ),
            ]),
          )
      }
      return verdicts
    }),
})

export const languageModule: ConstraintModule<LanguageRequest> = {
  name: 'language',
  read: ({ language: asked }) =>
    Effect.gen(function* () {
      if (asked === undefined) return undefined
      const stripped = pyStrip(asked)
      if (!stripped)
        return yield* engineError('invalid_usage', '--idioma vazio')
      return language(stripped)
    }),
  label: (stored) => `idioma original: ${String(stored['language'])}`,
}

// Com fulano [with_person] (#649): "algo do Kubrick", "um com a Fernanda
// Torres". Only the film with one of the people asked passes: a direção,
// roteiro, elenco (any billing, past the first 3 credits too), fotografia or
// produtor edge in `arestas`. A person with none of those edges is
// `unknown_target`. It never relaxes when the list falls short; the Falta
// names the people.
//
// In a Session, like the Parecido (#68): the version stores the people,
// a refazer without `withPeople` keeps them (`inherit`), other people
// replace them and the whole list (`replacesList`: `keep` is ignored, with
// a warning), and `noWithPeople` drops the filter.

export interface WithPersonRequest {
  /** The people's Wikidata QIDs; a film with any of them passes. */
  readonly withPeople?: ReadonlyArray<string>
  /** On a refazer: drops the people the Session had. */
  readonly noWithPeople?: boolean
  /** The Session being redone; `noWithPeople` holds only with it. */
  readonly session?: string | null
}

/** The edges that put a person in a film. */
export const PERSON_PREDICATES: ReadonlyArray<string> = [
  LINK_PREDICATE.director,
  LINK_PREDICATE.writer,
  LINK_PREDICATE.cast,
  LINK_PREDICATE.cinematography,
  LINK_PREDICATE.producer,
]

const QID = /^Q\d+$/u

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(String) : []

/** "com Stanley Kubrick". */
export const withPersonLabel = (names: ReadonlyArray<string>): string =>
  `com ${listText(names)}`

/** Each person's label, in the order asked; fails `unknown_target` on one
 * with no person edge in the Catálogo. */
const readNames = (db: Connection, people: ReadonlyArray<string>) =>
  Effect.forEach(people, (id) =>
    Effect.gen(function* () {
      const row = yield* db.get(
        `SELECT e.rotulo FROM entidades e WHERE e.id = ?1 AND EXISTS (
           SELECT 1 FROM arestas a WHERE a.entidade_id = e.id
             AND a.predicado IN (SELECT value FROM json_each(?2)))`,
        id,
        JSON.stringify(PERSON_PREDICATES),
      )
      if (row === undefined)
        return yield* engineError(
          'unknown_target',
          `'${id}' não está no Catálogo`,
        )
      return text(row, 'rotulo')
    }),
  )

const withPerson = (people: ReadonlyArray<string>): Constraint => {
  // The names are known once `evaluate` has read them, as the Parecido's
  // titles are.
  let names: string[] = []
  return {
    name: 'with_person',
    toJson: () => ({ people: [...people], names: [...names] }),
    stored: () => ({
      name: 'with_person',
      people: [...people],
      names: [...names],
    }),
    result: () => ({}),
    replacesList: (stored) => {
      const before = new Set(strings(stored?.['people']))
      return (
        people.length !== before.size || people.some((id) => !before.has(id))
      )
    },
    evaluate: (context, films) =>
      Effect.gen(function* () {
        names = yield* readNames(context.db, people)
        const rows = yield* context.db.all(
          `SELECT DISTINCT filme_id FROM arestas
           WHERE entidade_id IN (SELECT value FROM json_each(?1))
             AND predicado IN (SELECT value FROM json_each(?2))
             AND +filme_id IN (SELECT value FROM json_each(?3))`,
          JSON.stringify(people),
          JSON.stringify(PERSON_PREDICATES),
          filmsJson(films),
        )
        return new Map(rows.map((row) => [text(row, 'filme_id'), pass()]))
      }),
  }
}

const storedPeople = (stored: StoredConstraint | undefined) =>
  strings(stored?.['people'])

export const withPersonModule: ConstraintModule<WithPersonRequest> = {
  name: 'with_person',
  read: (request) =>
    Effect.gen(function* () {
      if (request.noWithPeople) {
        if (!request.session)
          return yield* engineError(
            'invalid_usage',
            'noWithPeople só vale com uma Sessão: tira as pessoas que a Sessão trazia',
          )
        if (request.withPeople?.length)
          return yield* engineError(
            'invalid_usage',
            'withPeople e noWithPeople juntos: escolha um',
          )
        return undefined
      }
      const people = [...new Set(request.withPeople ?? [])]
      const wrong = people.find((id) => !QID.test(id))
      if (wrong !== undefined)
        return yield* engineError(
          'invalid_usage',
          `withPeople leva QIDs do Wikidata (veio '${wrong}')`,
        )
      return people.length > 0 ? withPerson(people) : undefined
    }),
  label: (stored) => {
    const names = strings(stored['names'])
    return withPersonLabel(names.length > 0 ? names : storedPeople(stored))
  },
  inherit: (request, stored) => {
    if (!stored || request.withPeople?.length || request.noWithPeople)
      return request
    const people = storedPeople(stored)
    return people.length > 0 ? { ...request, withPeople: people } : request
  },
}
