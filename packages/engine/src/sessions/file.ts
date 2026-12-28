import { basename } from 'node:path'
import { Effect, Schema, Clock } from 'effect'
import { compareTuple, pyInt, pySplitlines } from '../compat/text.ts'
import { DataStore, withMarkdown } from '../data/DataStore.ts'
import {
  formatMarkdown,
  readMarkdown,
  isMapping,
  isSequence,
  pyDate,
  pyStrValue,
  pyTruthy,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import type {
  EvidenceJson,
  Kind,
  PictureOf,
  Strength,
} from '../evidence/ruler.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { seeSession } from '../people/people.ts'
import type { Nomination } from '../recommendation/kept.ts'
import type { OtherReleases } from '../catalog/shown-entry.ts'
import { Owner, Run } from '../runtime/Run.ts'

// The Session file in filmes-dados: `sessions/<date>-<attendees>.md` (`sessao/arquivo.py`). The file is the truth;
// the database keeps a copy (`database.ts`).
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
// Later tickets add `shown`, `kept`, `dropped`, `replies`, `swapped`, `votes`, `redone_on`, `versions` (the earlier
// versions, oldest first) and `reminded` (`{slug: date}`, who got a Lembrete, #580); the current version is the top
// of the frontmatter, numbered `len(versions) + 1`.
//
// The body holds the Recomendação with every Evidence in the full line format, in Portuguese (it is prose the
// verifier reads):
//
//     ## Recomendação
//
//     1. As Horas Lentas (2021, 1h44) · tt9000104
//        - Bruno
//          - Evidência: ... · Fonte: ..., 2025-06-01 · Força: forte · Tipo: nota
//        - Filme
//          - Evidência: ... · Fonte: IMDb · Força: forte · Tipo: metadado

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
  // The order without the Ordens, of a version of before #1529 (#397).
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

/** The Session's frontmatter with the entry shown in the place of every id of a Título (#3377), for a refazer to read: a
 * film that went on the screen under another id of its work is that work. The file keeps what it says. */
export const shownFront = (
  releases: OtherReleases,
  front: YamlMapping,
): YamlMapping => {
  const shown = (value: YamlValue): YamlValue =>
    typeof value === 'string'
      ? releases.shown(value)
      : isSequence(value)
        ? value.map(shown)
        : isMapping(value)
          ? shownIn(value)
          : value
  const shownIn = (map: YamlMapping): YamlMapping =>
    new Map([...map].map(([key, value]) => [releases.shown(key), shown(value)]))
  return releases.hidden.length === 0 ? front : shownIn(front)
}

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
  /** By Presente slug: her reasons (#3826), in words that name nobody, each
   * with the places in `evidence` it joins. */
  readonly reasons: Readonly<
    Record<
      string,
      ReadonlyArray<{
        readonly text: string
        readonly against: boolean
        readonly weight: number
        readonly evidence: ReadonlyArray<number>
        readonly picture: PictureOf | null
      }>
    >
  >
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

const PEOPLE_IN_BODY = ' · Gosto parecido'

/** What the picture of a reason shows (#4527), by id: her numbers and the
 * titles she rated stay in one line. */
const pictureInBody = (picture: PictureOf | null): string => {
  if (picture === null) return ''
  if (picture.kind === 'people') return PEOPLE_IN_BODY
  const face = picture.kind === 'person' ? ` · Retrato: ${picture.person}` : ''
  const { titles } = picture
  return titles.length === 0 ? face : `${face} · Pôsteres: ${titles.join(', ')}`
}

/** One reason under its Presente, after her Evidências, which it names by
 * their number: "Motivo: deu nota a 6 filmes com X: média 8,9, 1,4 acima da
 * própria média · Evidências: 1, 3 · Peso: 1.25 · Retrato: Q42". It stays in her block of
 * the body, never in the frontmatter: her numbers go where her Evidência
 * goes, and leave with it. */
const reasonLine = ({
  text,
  evidence,
  weight,
  against,
  picture,
}: BodyFilm['reasons'][string][number]): string =>
  `     - Motivo: ${text} · Evidências: ${evidence.map((at) => at + 1).join(', ')} · Peso: ${weight}` +
  pictureInBody(picture) +
  (against ? AGAINST_IN_BODY : '')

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
      for (const reason of film.reasons[person] ?? [])
        lines.push(reasonLine(reason))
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

/** A reason read back from the body. */
export interface BodyReason {
  /** Words that name nobody. */
  readonly text: string
  readonly against: boolean
  readonly weight: number
  /** The Evidências it joins, the one that counts most first. */
  readonly evidence: ReadonlyArray<BodyEvidence>
  /** Null too in a Session from before the pictures (#4527). */
  readonly picture: PictureOf | null
}

export interface FilmInBody {
  readonly position: number
  readonly id: string
  readonly onlyGuesses: boolean
  /** By Presente slug, in the Presentes' order; the strongest first. */
  readonly evidence: Readonly<Record<string, ReadonlyArray<BodyEvidence>>>
  /** By Presente slug, the one that counts most first; absent in a Session
   * from before the reasons (#3826), which shows its Evidência. */
  readonly reasons?: Readonly<Record<string, ReadonlyArray<BodyReason>>>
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

/** A Já visto's line (`signals/lists.ts`), always against the film. */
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

const REASON_START = '     - Motivo: '
const REASON_LINE =
  /^(.*) · Evidências: (\d+(?:, \d+)*) · Peso: ([\d.]+)( · Gosto parecido)?(?: · Retrato: ([\w-]+))?(?: · Pôsteres: (tt\d+(?:, tt\d+)*))?$/u

const pictureFromBody = ([people, person, inBody]: ReadonlyArray<
  string | undefined
>): PictureOf | null => {
  if (people !== undefined) return { kind: 'people' }
  const titles = inBody?.split(', ') ?? []
  if (person !== undefined) return { kind: 'person', person, titles }
  return titles.length === 0 ? null : { kind: 'titles', titles }
}

/** What a reason's line says, before its Evidências; null when the line is
 * no reason's. */
export const reasonInBody = (
  line: string,
): Pick<BodyReason, 'text' | 'against'> | null => {
  if (!line.startsWith(REASON_START)) return null
  const [words, against] = bodyDirection(line.slice(REASON_START.length))
  const text = REASON_LINE.exec(words)?.[1]
  return text === undefined ? null : { text, against }
}

/** A reason's line, its Evidências taken from hers; null when it is not as
 * `reasonLine` writes it (a file edited by hand). */
const bodyReason = (
  full: string,
  hers: ReadonlyArray<BodyEvidence>,
): BodyReason | null => {
  const [line, against] = bodyDirection(full)
  const match = REASON_LINE.exec(line)
  if (match === null) return null
  const evidence = (match[2] ?? '')
    .split(', ')
    .flatMap((at) => hers[Number(at) - 1] ?? [])
  return evidence.length === 0
    ? null
    : {
        text: match[1] ?? '',
        against,
        weight: Number(match[3]),
        evidence,
        picture: pictureFromBody(match.slice(4)),
      }
}

interface ParsedFilm {
  position: number
  id: string
  onlyGuesses: boolean
  evidence: Record<string, BodyEvidence[]>
  reasons: Record<string, BodyReason[]>
  filmLines: BodyEvidence[]
}

/** The inverse of `sessionBody` (`arquivo.filmes_do_corpo`): per film, its
 * position, id, whether it was only guesses, and each Presente's Evidence
 * in the written order. The groups go to the Presentes in order; the one
 * after them is the film's lines. */
export const filmsInBody = (
  attendees: ReadonlyArray<string>,
  body: string,
): ReadonlyArray<FilmInBody> => {
  const films: ParsedFilm[] = []
  let withReasons = false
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
        reasons: Object.fromEntries(attendees.map((p) => [p, []])),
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
    } else if (
      current &&
      group !== undefined &&
      line.startsWith(REASON_START)
    ) {
      const reason = bodyReason(
        line.slice(REASON_START.length),
        current.evidence[group] ?? [],
      )
      if (reason === null) continue
      withReasons = true
      current.reasons[group]?.push(reason)
    }
  }
  // One reason anywhere says the Session has them: a film with none then
  // shows none, never the Evidência they were made from.
  return films.map(({ reasons, ...film }) => ({
    ...film,
    ...(withReasons && { reasons }),
  }))
}

// The Session's open nominations (#506), as its frontmatter keeps them; `nominate.ts` says the rule.

/** The Session's open nominations, in the order they were made. */
export const storedNominations = (
  front: YamlMapping,
): ReadonlyArray<Nomination> => {
  const list = front.get('nominations')
  return (isSequence(list) ? list : []).filter(isMapping).map((item) => ({
    person: pyStrValue(item.get('person') ?? null),
    film: pyStrValue(item.get('film') ?? null),
    date: pyStrValue(item.get('date') ?? null),
  }))
}

/** `stored` with `nomination` in place of the one of the same Presente. */
export const replacingHers = (
  stored: ReadonlyArray<Nomination>,
  nomination: Nomination,
): ReadonlyArray<Nomination> => [
  ...stored.filter((n) => n.person !== nomination.person),
  nomination,
]

/** `nominations` as the frontmatter keeps them; none removes the field. */
export const setNominations = (
  front: Map<string, YamlValue>,
  nominations: ReadonlyArray<Nomination>,
): void => {
  if (nominations.length === 0) front.delete('nominations')
  else
    front.set(
      'nominations',
      nominations.map(
        (n) =>
          new Map<string, YamlValue>([
            ['person', n.person],
            ['film', n.film],
            ['date', n.date],
          ]),
      ),
    )
}

/** Refused unless `person` is a Presente of the Session `front`. */
export const checkNominator = (front: YamlMapping, person: string) =>
  sessionAttendees(front).includes(person)
    ? Effect.void
    : engineError(
        'invalid_usage',
        `${person} não está entre os Presentes da Sessão; só um Presente indica filme`,
      )

// Opening a Session is idempotent (#547). Before a new Session is opened, the open looks for one it repeats: an
// open Session of the same Dono, from today, with the same Presentes, that has no version yet (an open that broke
// before its Recomendação), or that was opened in the last ten minutes with the same request text and Regra (a
// retry; a request with no text is no retry: chips alone, or a caller opening on purpose). The open then returns
// that Session instead of creating another.

/** How long a repeated request returns the Session it repeats. */
const REUSE_WINDOW_MS = 10 * 60_000

/** The Session an open repeats; `versioned` when it already has its
 * Recomendação, which the open then returns as it is. */
export interface ReusedSession {
  readonly id: string
  readonly versioned: boolean
}

/** What an open asks: who opens it, for whom, with which words. */
interface OpenAsk {
  readonly owner: string | null
  readonly attendees: ReadonlyArray<string>
  readonly request: string | null
  /** The Regra's name; `default` when the request names none. */
  readonly rule: string
}

const textOf = (value: YamlValue | undefined): string | null =>
  value !== undefined && pyTruthy(value) ? pyStrValue(value) : null

const requestOf = (front: YamlMapping): string | null => {
  const context = front.get('context')
  return isMapping(context) ? textOf(context.get('request')) : null
}

const ruleOf = (front: YamlMapping): string | null => {
  const rule = front.get('rule')
  return isMapping(rule) ? textOf(rule.get('name')) : null
}

const attendeesOf = (front: YamlMapping): string[] => {
  const attendees = front.get('attendees')
  return isSequence(attendees) ? attendees.map((p) => pyStrValue(p)) : []
}

const sameGroup = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) =>
  a.length === b.length && a.toSorted().join('\n') === b.toSorted().join('\n')

/** Whether the Session has a Recomendação: one with no films and no
 * earlier versions has none. */
const hasVersion = (front: YamlMapping): boolean =>
  pyTruthy(front.get('recommendation') ?? null) ||
  pyTruthy(front.get('versions') ?? null)

const openedAt = (front: YamlMapping): number => {
  const opened = front.get('opened_at')
  return typeof opened === 'string' ? Date.parse(opened) : Number.NaN
}

/** Whether `front` is a Session of today that `ask` repeats, at `now`. */
const repeats = (
  front: YamlMapping,
  ask: OpenAsk,
  today: string,
  now: number,
): boolean =>
  isOpen(front) &&
  textOf(front.get('date')) === today &&
  textOf(front.get('owner')) === ask.owner &&
  sameGroup(attendeesOf(front), ask.attendees) &&
  (!hasVersion(front) ||
    (ask.request !== null &&
      now - openedAt(front) <= REUSE_WINDOW_MS &&
      requestOf(front) === ask.request &&
      ruleOf(front) === ask.rule))

/** The Session of today, among those `keeps` takes, opened last; or
 * undefined. Reads the files only. */
const latestOfToday = (
  keeps: (front: YamlMapping, today: string) => boolean,
): Effect.Effect<
  { id: string; front: YamlMapping } | undefined,
  EngineError,
  DataStore | Run
> =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const found: Array<{ id: string; front: YamlMapping }> = []
    for (const id of yield* sessionIds) {
      if (!id.startsWith(today)) continue
      // A deleted Session, or one the Conta does not see (#516), is not
      // hers to continue.
      const file = yield* readSession(id).pipe(
        Effect.catchIf(
          (error) =>
            error.code === 'deleted_session' ||
            error.code === 'unknown_session',
          () => Effect.succeed(null),
        ),
      )
      if (file !== null && keeps(file.frontmatter, today))
        found.push({ id, front: file.frontmatter })
    }
    return found
      .map((s) => ({
        ...s,
        key: [textOf(s.front.get('opened_at')) ?? '', s.id],
      }))
      .toSorted((a, b) => compareTuple(b.key, a.key))[0]
  })

/** The Session of today that this open repeats, the latest opened, or
 * undefined. Reads the files only. */
export const reusableSession = (
  ask: OpenAsk,
): Effect.Effect<ReusedSession | undefined, EngineError, DataStore | Run> =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis
    const latest = yield* latestOfToday((front, today) =>
      repeats(front, ask, today, now),
    )
    return latest === undefined
      ? undefined
      : { id: latest.id, versioned: hasVersion(latest.front) }
  })

/** An open Session of today, as a new Session offers to continue it
 * (#548). */
export interface SessionOfToday {
  readonly id: string
  /** The Presentes, by slug. */
  readonly attendees: ReadonlyArray<string>
  /** When it was opened (ISO), so the offer names it (#1037); null for a
   * Session written before `opened_at`. */
  readonly openedAt: string | null
}

/** The open Session of today the logged-in Dono is among the Presentes
 * of, opened last; null when there is none, or no one is logged in. A new
 * Session offers to continue it instead (#548). Reads the files only. */
export const openSessionOfToday: Effect.Effect<
  SessionOfToday | null,
  EngineError,
  DataStore | Run
> = Effect.gen(function* () {
  const owner = yield* Owner
  if (owner === null) return null
  const latest = yield* latestOfToday(
    (front, today) =>
      isOpen(front) &&
      textOf(front.get('date')) === today &&
      attendeesOf(front).includes(owner),
  )
  return latest === undefined
    ? null
    : {
        id: latest.id,
        attendees: attendeesOf(latest.front),
        openedAt: textOf(latest.front.get('opened_at')),
      }
})

// Nada agradou? (#549, map #454): when two consecutive versions of an open Session had every film on the screen
// Trocado or Já vi, the request is wrong, and the next Cartaz asks the Dono for a new one instead of only redoing
// the list. A version's own `swapped` (the Trocar, "outras opções") and the next version's `dropped` with the
// `seen` or `swapped` cause (the Já vi and the Trocar of the Cartaz, the Votos) say what was refused.

/** How many versions in a row, all refused, ask for a new request. */
export const REFUSED_VERSIONS = 2

const listOf = (value: YamlValue | undefined): ReadonlyArray<YamlValue> =>
  value !== undefined && value !== null && isSequence(value) ? value : []

const REFUSED_CAUSES = new Set(['seen', 'swapped'])

/** Whether every film on `version`'s screen was Trocado or Já vi, as
 * `next` (the version that followed it) recorded it. */
const allRefused = (version: YamlMapping, next: YamlMapping): boolean => {
  const refused = new Set(listOf(version.get('swapped')).map(pyStrValue))
  for (const drop of listOf(next.get('dropped')).filter(isMapping))
    if (REFUSED_CAUSES.has(pyStrValue(drop.get('cause') ?? null)))
      refused.add(pyStrValue(drop.get('id') ?? null))
  const screen = shownFilms(version)
  return screen.length > 0 && screen.every((film) => refused.has(film.id))
}

/** Whether an open Session's current version follows `REFUSED_VERSIONS`
 * versions in a row with every film refused. */
export const asksRequest = (front: YamlMapping): boolean => {
  if (!isOpen(front)) return false
  const last = sessionVersions(front).slice(-(REFUSED_VERSIONS + 1))
  const pairs = last.slice(1).map((next, i) => [last[i], next] as const)
  return (
    pairs.length === REFUSED_VERSIONS &&
    pairs.every(
      ([version, next]) => version !== undefined && allRefused(version, next),
    )
  )
}

/** `asksRequest` of Session `id`. */
export const sessionAsksRequest = (id: string) =>
  Effect.map(readSession(id), ({ frontmatter }) => asksRequest(frontmatter))

// Como foi? (#546): the open Sessions of the logged-in Dono whose current version is from before today. Without
// Feedback the Satisfação and the Aposta never learn, so the home asks how each went. A read: no rule changes,
// nothing is written.

/** An open Session to tell, as the home asks for it. */
export interface StaleSession {
  readonly id: string
  /** Its current version's date (`YYYY-MM-DD`). */
  readonly date: string
  readonly attendees: ReadonlyArray<string>
  /** The film a Dono confirmed for tonight (#398), or null. */
  readonly tonight: { readonly film: string; readonly title: string } | null
}

const staleOf = (
  id: string,
  front: Parameters<typeof isOpen>[0],
  owner: string,
  today: string,
): StaleSession | null => {
  const attendees = sessionAttendees(front)
  const date = pyStrValue(currentVersion(front).get('date') ?? null)
  if (!isOpen(front) || !attendees.includes(owner) || date >= today) return null
  return { id, date, attendees, tonight: storedTonight(front) }
}

/** The logged-in Dono's stale Sessions, the latest first; none with no
 * Dono logged in. */
export const staleSessions = Effect.gen(function* () {
  const owner = yield* Owner
  const sessions: StaleSession[] = []
  if (owner === null) return { sessions }
  const { today } = yield* Run
  return yield* withMarkdown(
    ['sessions'],
    Effect.gen(function* () {
      for (const id of yield* sessionIds) {
        const file = yield* readSession(id).pipe(
          Effect.catchIf(
            (error) => error.code === 'deleted_session',
            () => Effect.succeed(null),
          ),
        )
        const stale = file && staleOf(id, file.frontmatter, owner, today)
        if (stale) sessions.push(stale)
      }
      sessions.sort((a, b) =>
        a.date === b.date
          ? b.id.localeCompare(a.id)
          : b.date.localeCompare(a.date),
      )
      return { sessions }
    }),
  )
})
