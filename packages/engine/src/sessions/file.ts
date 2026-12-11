// The Session file in filmes-dados: `sessions/<date>-<attendees>.md`
// (`sessao/arquivo.py`). The file is the truth; the database keeps a copy
// (`database.ts`).
//
// Frontmatter, in English keys (ADR 0002):
//
//     date: 2026-11-20
//     owner: bruno                        # the Dono who opened it
//     attendees: [bruno, iara]            # slugs
//     context: {request, max_duration, moods, constraints}
//     rule: {name: default}               # or {name: by, person: iara}
//     recommendation:                     # the list, for the Feedback to find the position
//       - {position: 1, id: tt9000104, title: As Horas Lentas}
//     chosen: null                        # until the Feedback
//     chosen_in_recommendation: null
//     feedback: null                      # {recorded_on, reactions} once given
//
// Later tickets add `shown`, `kept`, `dropped`, `replies`, `swapped`, `votes`,
// `redone_on`, `versions` (the earlier versions, oldest first) and
// `reminded` (`{slug: date}`, who got a Lembrete, #580); the
// current version is the top of the frontmatter, numbered
// `len(versions) + 1`.
//
// The body holds the Recomendação with every Evidence in the full line
// format, in Portuguese (it is prose the verifier reads):
//
//     ## Recomendação
//
//     1. As Horas Lentas (2021, 1h44) · tt9000104
//        - Bruno
//          - Evidência: ... · Fonte: ..., 2025-06-01 · Força: forte · Tipo: nota
//        - Filme
//          - Evidência: ... · Fonte: IMDb · Força: forte · Tipo: metadado

import { basename } from 'node:path'
import { Effect, Schema } from 'effect'
import { compareTuple } from '../compat/compare.ts'
import { pyInt } from '../compat/fact-id.ts'
import { pySplitlines } from '../compat/text.ts'
import { DataStore } from '../data/DataStore.ts'
import { formatMarkdown, readMarkdown } from '../data/markdown.ts'
import {
  isMapping,
  isSequence,
  pyDate,
  pyStrValue,
  pyTruthy,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import type { EvidenceJson } from '../evidence/Evidence.ts'
import type { Kind, Strength } from '../evidence/strength.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { seeSession } from '../people/visibility.ts'

/** The Sessions' folder inside filmes-dados. */
export const SESSIONS_FOLDER = 'sessions'

/** `sessions/<id>.md`: where a Session is, relative to filmes-dados. */
export const sessionRelative = (id: string): string =>
  `${SESSIONS_FOLDER}/${id}.md`

/** The document of a Session id, relative to filmes-dados; an id that is
 * a path is `invalid_usage`. */
export const sessionPath = (id: string): Effect.Effect<string, EngineError> =>
  Effect.gen(function* () {
    if (!id || basename(id) !== id || id === '.' || id === '..')
      return yield* engineError(
        'invalid_usage',
        'passe o ID da Sessão sem o caminho do arquivo',
      )
    return sessionRelative(id)
  })

const ERASED_SUFFIX = '.deleted'

const idsWithSuffix = (suffix: string) =>
  Effect.gen(function* () {
    const prefix = `${SESSIONS_FOLDER}/`
    return (yield* (yield* DataStore).list(SESSIONS_FOLDER))
      .map((path) => path.slice(prefix.length))
      .filter((name) => !name.includes('/') && name.endsWith(suffix))
      .map((name) => name.slice(0, -suffix.length))
      .sort((a, b) => compareTuple([a], [b]))
  })

/** Session Markdown files, including files kept to rebuild their Fatos. */
export const sessionIds = idsWithSuffix('.md')

/** Erased ids remain reserved for old Session Links. The marker holds no
 * Session contents. */
export const erasedSessionIds = idsWithSuffix(ERASED_SUFFIX)

const erasedPath = (file: string) =>
  file.slice(0, -'.md'.length) + ERASED_SUFFIX

export const eraseSessionFile = (id: string) =>
  Effect.gen(function* () {
    const file = yield* sessionPath(id)
    const store = yield* DataStore
    yield* store.write(erasedPath(file), '')
    yield* store.remove(file)
  })

export const isDeleted = (front: YamlMapping): boolean =>
  pyTruthy(front.get('deleted_on'))

const deletedSession = () =>
  engineError('deleted_session', 'Esta Sessão foi excluída')

export interface SessionFile {
  readonly id: string
  /** English keys, as filmes-dados has them; dates as text. */
  readonly frontmatter: YamlMapping
  readonly body: string
}

const LEGACY_RULE = 'media-sem-miseria-com-justica'

/** The `#10` prototype listed the films only in the body. */
const PROTOTYPE_LINE = /^(\d+)\. (.+) \((tt\d+)\)$/gmu

/** The Session's frontmatter and body (`arquivo.ler`): `unknown_session`
 * when there is no file, `invalid_data` without `date`, `attendees` or
 * `rule`. The prototype's rule and body-only list are read as today's. */
export const readSessionFile = (
  id: string,
): Effect.Effect<SessionFile, EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const path = yield* sessionPath(id)
    if ((yield* store.read(erasedPath(path))) !== null)
      return yield* deletedSession()
    if ((yield* store.read(path)) === null)
      return yield* engineError(
        'unknown_session',
        `não há Sessão '${id}' em ${yield* store.locate(SESSIONS_FOLDER)}`,
      )
    const file = yield* store.locate(path)
    const { frontmatter, body } = yield* readMarkdown(path)
    const front = new Map(isMapping(frontmatter) ? frontmatter : [])
    // Python's field names, as its message has them (#86).
    for (const [key, name] of [
      ['date', 'data'],
      ['attendees', 'presentes'],
      ['rule', 'regra'],
    ] as const)
      if (!front.has(key))
        return yield* engineError(
          'invalid_data',
          `${file}: falta o campo ${name}`,
        )
    if (front.get('rule') === LEGACY_RULE)
      front.set('rule', new Map([['name', 'default']]))
    if (!front.has('recommendation'))
      front.set(
        'recommendation',
        Array.from(
          body.matchAll(PROTOTYPE_LINE),
          ([, position, title, film]) =>
            new Map<string, YamlValue>([
              ['position', pyInt(Number(position))],
              ['id', String(film)],
              ['title', String(title)],
            ]),
        ),
      )
    return { id, frontmatter: front, body }
  })

/** A Session that is not deleted, whoever asks: what reads every
 * Session's history (the Aposta's) uses. */
export const readAnySession = (id: string) =>
  Effect.gen(function* () {
    const session = yield* readSessionFile(id)
    if (isDeleted(session.frontmatter)) return yield* deletedSession()
    return session
  })

/** Read a Session for display or changes. Retained files are only read
 * by consumers of their Fatos. A Session the request's Conta cannot see is
 * not there for it (#516); one it sees lets it name its Presentes. */
export const readSession = (id: string) =>
  Effect.gen(function* () {
    const session = yield* readAnySession(id)
    if (!(yield* seeSession(session.frontmatter)))
      return yield* engineError(
        'unknown_session',
        `não há Sessão '${id}' em ${yield* (yield* DataStore).locate(SESSIONS_FOLDER)}`,
      )
    return session
  })

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/u

/** A text date as a `date` object. */
const asDate = (value: YamlValue): YamlValue =>
  typeof value === 'string' && ISO_DATE.test(value) ? pyDate(value) : value

const eachMapping = (
  value: YamlValue,
  change: (item: YamlMapping) => YamlValue,
): YamlValue =>
  isSequence(value)
    ? value.map((item) => (isMapping(item) ? change(item) : item))
    : value

const datedReply = (reply: YamlMapping): YamlValue =>
  new Map([...reply].map(([key, v]) => [key, key === 'date' ? asDate(v) : v]))

/** Where Python wrote a `date` object, which PyYAML writes plain: a
 * version's `date` and `redone_on`, a reply's `date`, the Feedback's
 * `recorded_on` (and `corrected_on`, #344), and the same in each earlier
 * version. */
const dated = (front: YamlMapping): YamlMapping =>
  new Map(
    [...front].map(([key, value]): [string, YamlValue] => {
      if (key === 'date' || key === 'redone_on' || key === 'deleted_on')
        return [key, asDate(value)]
      if (key === 'replies') return [key, eachMapping(value, datedReply)]
      if (key === 'versions') return [key, eachMapping(value, dated)]
      if (key === 'feedback' && isMapping(value))
        return [
          key,
          new Map(
            [...value].map(([k, v]) => [
              k,
              k === 'recorded_on' || k === 'corrected_on' ? asDate(v) : v,
            ]),
          ),
        ]
      return [key, value]
    }),
  )

/** Writes the Session's file (`arquivo.escrever`): through a temporary
 * file in the same folder, so a reader never sees half of it. The dates
 * Python kept as `date` objects (`date`, `redone_on`, `recorded_on`, a
 * reply's and a version's `date`) go plain. */
export const writeSession = (
  id: string,
  frontmatter: YamlMapping,
  body: string,
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.gen(function* () {
    const file = yield* sessionPath(id)
    yield* (yield* DataStore).write(
      file,
      formatMarkdown(dated(frontmatter), body),
    )
  })

/** A Session with no Feedback yet (`arquivo.aberta`). */
export const isOpen = (front: YamlMapping): boolean =>
  !pyTruthy(front.get('feedback'))

/** A Session to change: an unknown one is `invalid_usage`, and one with
 * Feedback is `closed_session`, saying `closed`. Its frontmatter comes as
 * a copy to change. */
export const readOpenSession = (id: string, closed: string) =>
  Effect.gen(function* () {
    const session = yield* readSession(id).pipe(
      Effect.catchIf(
        (e) => e.code === 'unknown_session',
        (e) => engineError('invalid_usage', e.message),
      ),
    )
    const front = new Map<string, YamlValue>(session.frontmatter)
    if (!isOpen(front))
      return yield* engineError(
        'closed_session',
        `a Sessão ${id} já tem Feedback; ${closed}`,
      )
    return { session, front }
  })

/** The Session's Presentes now (slugs): the current version's, which a
 * redo with new Presentes (#371) or a guest who joined (#399) changes. */
export const sessionAttendees = (front: YamlMapping): string[] => {
  const attendees = front.get('attendees')
  return attendees !== undefined && pyTruthy(attendees) && isSequence(attendees)
    ? attendees.map((a) => pyStrValue(a))
    : []
}

/** An open Session with `person` among its Presentes, as the Link da
 * Sessão's quick taste questions need it (#181, #415): one with Feedback
 * is `closed_session`, a Pessoa not there `invalid_usage`. */
export const readAttendedSession = (session: string, person: string) =>
  Effect.gen(function* () {
    const file = yield* readSession(session)
    const { frontmatter } = file
    if (!isOpen(frontmatter))
      return yield* engineError(
        'closed_session',
        `a Sessão ${session} já tem Feedback`,
      )
    if (!sessionAttendees(frontmatter).includes(person))
      return yield* engineError(
        'invalid_usage',
        `${person} não está entre os Presentes da Sessão ${session}`,
      )
    return file
  })

/** The fields of a version, as they sit at the top of the frontmatter
 * (the current one) and in each item of `versions`. */
export const VERSION_EXTRAS = [
  'shown',
  'kept',
  'dropped',
  'replies',
  'swapped',
  'votes',
  'bet_marks',
  'shortfall',
  'warnings',
  'engine_order',
  'removed',
] as const

/** The version at the top of the frontmatter, shaped as an item of
 * `versions` (`arquivo.versao_atual`). */
export const currentVersion = (front: YamlMapping): YamlMapping => {
  const get = (key: string): YamlValue => front.get(key) ?? null
  const versions = get('versions')
  const version = new Map<string, YamlValue>([
    ['version', pyInt((isSequence(versions) ? versions.length : 0) + 1)],
    ['date', pyTruthy(get('redone_on')) ? get('redone_on') : get('date')],
    ['attendees', get('attendees')],
    ['context', get('context')],
    ['rule', get('rule')],
    [
      'recommendation',
      pyTruthy(get('recommendation')) ? get('recommendation') : [],
    ],
  ])
  for (const field of VERSION_EXTRAS)
    if (front.has(field)) version.set(field, get(field))
  return version
}

/** The versions of a Session in order, including the current one. */
export const sessionVersions = (
  front: YamlMapping,
): ReadonlyArray<YamlMapping> => {
  const earlier = front.get('versions')
  return [
    ...(isSequence(earlier) ? earlier.filter(isMapping) : []),
    currentVersion(front),
  ]
}

/** The Apostas saved with a version's Recomendação (one, or the
 * Descoberta's share, #488), even if they moved on the Cartaz. */
export const storedBets = (
  version: YamlMapping,
): ReadonlyArray<YamlMapping> => {
  const list = version.get('recommendation')
  return (isSequence(list) ? list : [])
    .filter(isMapping)
    .filter((film) => pyTruthy(film.get('bet') ?? false))
}

const isTrue = Schema.is(Schema.Literal(true))

/** Whether the stored Aposta required a higher Nota prevista. */
export const isCautiousBet = (film: YamlMapping | undefined): boolean =>
  isTrue(film?.get('cautious_bet'))

/** The list the Dono saw of a version: the Cartaz's `shown`, or else the
 * Recomendação (`arquivo.na_tela`). */
export const onScreen = (version: YamlMapping): ReadonlyArray<YamlValue> => {
  for (const field of ['shown', 'recommendation']) {
    const list = version.get(field)
    if (isSequence(list) && list.length > 0) return list
  }
  return []
}

/** A film of a version's screen, as the Dono saw it. */
export interface ShownFilm {
  readonly position: number
  readonly id: string
  readonly title: string | null
}

/** The version's films in the engine's order (#397), when the Ordens of
 * the group swipe moved them: the order a Presente sees on the Session
 * link before she sends her Votos. Null when it is the screen's. */
export const engineOrder = (
  version: YamlMapping,
): ReadonlyArray<string> | null => {
  const order = version.get('engine_order')
  return isSequence(order) && order.length > 0 ? order.map(pyStrValue) : null
}

/** Escolha do app (#1001): the film the engine would have put first,
 * when the group's Ordem put another film first on the version's screen.
 * Null when the Ordens left the engine's first on top, or did not move
 * anything. */
export const appPick = (version: YamlMapping): string | null => {
  const first = engineOrder(version)?.[0]
  if (first === undefined) return null
  const top = shownFilms(version).toSorted((x, y) => x.position - y.position)[0]
  return top === undefined || top.id === first ? null : first
}

/** The film a Dono confirmed for tonight (Hoje é este, #398), as the
 * Session keeps it in `tonight`; null before. It closes the Votos. */
export const storedTonight = (
  front: YamlMapping,
): {
  readonly film: string
  readonly title: string
  /** The Votos' match made it tonight's film (#1511). */
  readonly match?: true
} | null => {
  const tonight = front.get('tonight')
  if (!isMapping(tonight)) return null
  return {
    film: pyStrValue(tonight.get('film') ?? null),
    title: pyStrValue(tonight.get('title') ?? null),
    ...(tonight.get('match') === true && { match: true as const }),
  }
}

/** The films on a version's screen (`onScreen`), as plain values. */
export const shownFilms = (version: YamlMapping): ReadonlyArray<ShownFilm> =>
  onScreen(version)
    .filter(isMapping)
    .map((film) => {
      const title = film.get('title')
      return {
        position: Number(yamlToJson(film.get('position') ?? null)),
        id: pyStrValue(film.get('id') ?? null),
        title: title === undefined || title === null ? null : pyStrValue(title),
      }
    })

/** `<date>-<attendees>`, with -2, -3... when that name is taken
 * (`arquivo.novo_id`). */
export const newSessionId = (
  date: string,
  parts: ReadonlyArray<string>,
): Effect.Effect<string, EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const base = `${date}-${parts.join('-')}`
    for (let n = 1; ; n++) {
      const id = n === 1 ? base : `${base}-${n}`
      const file = yield* sessionPath(id)
      if (
        (yield* store.read(file)) === null &&
        (yield* store.read(erasedPath(file))) === null
      )
        return id
    }
  })

// --- the body ----------------------------------------------------------------

/** Força and Tipo as the body writes them, in Portuguese (a test keeps
 * them equal to Python's names). */
export const STRENGTH_IN_BODY: Readonly<Record<Strength | 'guess', string>> = {
  strong: 'forte',
  moderate: 'moderada',
  weak: 'fraca',
  guess: 'palpite',
}

export const KIND_IN_BODY: Readonly<Record<Kind, string>> = {
  metadata: 'metadado',
  rating: 'nota',
  stated: 'declarado',
  report: 'relato',
  review: 'review',
  guess: 'palpite',
}

/** A film of the Recomendação, as much as the body needs. */
export interface BodyFilm {
  readonly position: number
  readonly id: string
  readonly title: string
  readonly year: number | null
  readonly runtimeMinutes: number | null
  readonly onlyGuesses: boolean
  /** By Presente slug, in the Presentes' order. */
  readonly evidence: Readonly<Record<string, ReadonlyArray<EvidenceJson>>>
  readonly filmLines: ReadonlyArray<EvidenceJson>
}

/** 104 is "1h44"; 120 is "2h00"; 45 is "45min" (`arquivo.duracao`). */
export const sessionDuration = (minutes: number): string =>
  minutes >= 60
    ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}`
    : `${minutes}min`

/** The mark at the end of a body line whose Evidence weighs against the
 * film (#272): the Cartaz draws it as such. A line without it is for the
 * film, or from a Session written before. */
const AGAINST_IN_BODY = ' · Sentido: contra'

/** A body line without its mark of against, and whether it had it. */
export const bodyDirection = (line: string): [string, boolean] =>
  line.endsWith(AGAINST_IN_BODY)
    ? [line.slice(0, -AGAINST_IN_BODY.length), true]
    : [line, false]

/** One Evidence in the full line format (`arquivo.linha_completa`), with
 * the mark of against when its contribution is negative (#272). */
export const fullLine = (evidence: EvidenceJson): string => {
  const parts = [`Evidência: ${evidence.text}`]
  if (evidence.source)
    parts.push(
      `Fonte: ${evidence.source}${evidence.date ? `, ${evidence.date}` : ''}`,
    )
  parts.push(
    `Força: ${STRENGTH_IN_BODY[evidence.strength]}`,
    `Tipo: ${KIND_IN_BODY[evidence.kind]}`,
  )
  return parts.join(' · ') + (evidence.contribution < 0 ? AGAINST_IN_BODY : '')
}

const yearAndDuration = (film: BodyFilm): string => {
  const parts: string[] = []
  if (film.year) parts.push(String(film.year))
  if (film.runtimeMinutes) parts.push(sessionDuration(film.runtimeMinutes))
  return parts.length > 0 ? ` (${parts.join(', ')})` : ''
}

/** The body: per film, each Presente's Evidence and the film's lines, all
 * of them, even those the answer does not show (`arquivo.corpo`). `names`
 * gives a Presente's name by slug. */
export const sessionBody = (
  films: ReadonlyArray<BodyFilm>,
  names: ReadonlyMap<string, string>,
): string => {
  const lines = ['## Recomendação', '']
  for (const film of films) {
    let header = `${film.position}. ${film.title}${yearAndDuration(film)} · ${film.id}`
    if (film.onlyGuesses) header += ' · sem fato que o sustente'
    lines.push(header)
    for (const [person, evidence] of Object.entries(film.evidence)) {
      lines.push(`   - ${names.get(person) ?? person}`)
      for (const e of evidence) lines.push(`     - ${fullLine(e)}`)
    }
    if (film.filmLines.length > 0) {
      lines.push('   - Filme')
      for (const e of film.filmLines) lines.push(`     - ${fullLine(e)}`)
    }
  }
  return `${lines.join('\n')}\n`
}

/** An Evidence read back from the body, its Força and Tipo in English. */
export interface BodyEvidence {
  readonly text: string
  readonly source: string | null
  readonly date: string | null
  readonly strength: Strength | 'guess'
  readonly kind: Kind
  /** It weighs against the film: the body's mark (#272), or, in a Session
   * written before it, a Já visto. */
  readonly against: boolean
}

export interface FilmInBody {
  readonly position: number
  readonly id: string
  readonly onlyGuesses: boolean
  /** By Presente slug, in the Presentes' order; the strongest first. */
  readonly evidence: Readonly<Record<string, ReadonlyArray<BodyEvidence>>>
  /** The film's own lines, the group after the Presentes': the Restrição
   * that let it in ("classificação L (ClassInd)", #1094), the awards... */
  readonly filmLines: ReadonlyArray<BodyEvidence>
}

const FILM_HEADER = /^(\d+)\. .* · (tt\d+)( · sem fato que o sustente)?$/u
const SOURCE_AND_DATE = /^(.*), (\d{4}-\d{2}-\d{2})$/u

const fromBody = <A extends string>(
  table: Readonly<Record<A, string>>,
  value: string,
): A | undefined =>
  (Object.keys(table) as A[]).find((name) => table[name] === value)

/** Python's `str.rpartition`. */
const rpartition = (
  text: string,
  separator: string,
): [string, string, string] => {
  const at = text.lastIndexOf(separator)
  return at < 0
    ? ['', '', text]
    : [text.slice(0, at), separator, text.slice(at + separator.length)]
}

/** A Já visto's line (`signals/seen.ts`), always against the film. */
const SEEN_TEXT = 'já viu'

const bodyEvidence = (full: string): BodyEvidence => {
  const [line, marked] = bodyDirection(full)
  let [rest, , kind] = rpartition(line, ' · Tipo: ')
  let strength: string
  ;[rest, , strength] = rpartition(rest, ' · Força: ')
  const [before, separator, after] = rpartition(rest, ' · Fonte: ')
  let text = before
  let source: string | null = after
  if (!separator) {
    text = rest
    source = null
  }
  let date: string | null = null
  const match = source ? SOURCE_AND_DATE.exec(source) : null
  if (match) {
    source = match[1] ?? ''
    date = match[2] ?? null
  }
  return {
    text,
    source,
    date,
    // A line written by hand may name neither; it keeps the text as is.
    strength: fromBody(STRENGTH_IN_BODY, strength) ?? (strength as 'guess'),
    kind: fromBody(KIND_IN_BODY, kind) ?? (kind as Kind),
    against: marked || text === SEEN_TEXT,
  }
}

/** The inverse of `sessionBody` (`arquivo.filmes_do_corpo`): per film, its
 * position, id, whether it was only guesses, and each Presente's Evidence
 * in the written order. The groups go to the Presentes in order; the one
 * after them is the film's lines. */
export const filmsInBody = (
  attendees: ReadonlyArray<string>,
  body: string,
): ReadonlyArray<FilmInBody> => {
  const films: Array<{
    position: number
    id: string
    onlyGuesses: boolean
    evidence: Record<string, BodyEvidence[]>
    filmLines: BodyEvidence[]
  }> = []
  let current: (typeof films)[number] | undefined
  let group: string | undefined
  let filmGroup = false
  let index = 0
  for (const line of pySplitlines(body)) {
    const match = FILM_HEADER.exec(line)
    if (match) {
      current = {
        position: Number(match[1]),
        id: match[2] ?? '',
        onlyGuesses: match[3] !== undefined,
        evidence: Object.fromEntries(attendees.map((p) => [p, []])),
        filmLines: [],
      }
      films.push(current)
      group = undefined
      filmGroup = false
      index = 0
    } else if (current && line.startsWith('   - ')) {
      group = attendees[index]
      filmGroup = index >= attendees.length
      index++
    } else if (current && line.startsWith('     - Evidência: ')) {
      const evidence = bodyEvidence(line.slice('     - Evidência: '.length))
      if (group !== undefined) current.evidence[group]?.push(evidence)
      else if (filmGroup) current.filmLines.push(evidence)
    }
  }
  return films
}
