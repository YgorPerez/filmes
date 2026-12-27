import { defaultNameSql } from '../catalog/title-names.ts'
import { Effect } from 'effect'
import {
  pyFloat,
  pythonError,
  casefold,
  pyJoinWords,
  pyStrip,
} from '../compat/text.ts'
import { PY_WHITESPACE_CLASS } from '../compat/utf8.ts'
import { DataStore } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import {
  readRating,
  isMapping,
  isPyInt,
  isSequence,
  pyReprValue,
  pyStrValue,
  pyTruthy,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import {
  type Kind,
  type Strength,
  feedbackStrength,
  SEEN_STRENGTH,
  statedStrength,
  type RatingScale,
} from '../evidence/ruler.ts'
import { filmText, tenScaleText } from '../evidence/wording.ts'
import { readRatingScale } from '../people/facts.ts'
import { resolveAttendees } from '../recommendation/candidates.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import {
  engineError,
  type EngineError,
  Environment,
} from '../runtime/EngineError.ts'
import { Owner, Run } from '../runtime/Run.ts'
import { numOrNull, text, textOrNull } from '../sqlite/row.ts'
import {
  Sqlite,
  type Connection,
  type Row,
  type SqliteError,
} from '../sqlite/Sqlite.ts'
import { isShownSql } from '../catalog/shown-entry.ts'
import {
  ownersOf,
  syncSession,
  comments,
  reactions,
  sessionSeen,
  type ReportLevel,
  isShow,
  writeNightEpisodes,
  type NightEpisodes,
} from './facts.ts'
import {
  isOpen,
  readSession,
  sessionRelative,
  writeSession,
  sessionAttendees,
  sessionVersions,
  shownFilms,
  storedTonight,
} from './file.ts'
import { authorFor, isPartial } from './directory.ts'
import { syncTraktFeedback, traktSent } from './history.ts'
import { advanceHouseholds } from '../households/episodes.ts'
import {
  type EpisodeJson,
  sendEpisodesToTrakt,
  type EpisodesDue,
} from '../episodes/actions.ts'
import {
  type SecondTitle,
  titlesSql,
  secondOf,
  displayTitleSql,
} from '../catalog/title.ts'

// The Feedback (`sessao/feedback.py`, `comandos/feedback.py`): writes in the Session's file the chosen film and how
// each Presente reacted, and closes the Session.
//
// Reactions, as the Dono says them:
// - `dono=4`: the Dono's Nota. `iara=4,5`: a number Iara gave, relayed by
//   the Dono. Both are Nota. `iara=9/10` is the scale of 10: the Nota 4,5
//   is written and the 9/10 kept.
// - a Relato `iara=gostou` (gostou, neutro, não gostou): the Dono's
//   impression.
// - a comment `iara=texto`: what she thought, with her Nota or Relato. It
//   becomes a specific Declarado about the chosen film (`facts.ts`).
// - a Presente with no reaction gives no Fato and no satisfaction, but gets the
//   Já visto.
//
// When the Session has `shown` (the Cartaz's films), the Feedback also writes the chosen film's position in that
// list (`chosen_in_shown`) and returns it as `shownPosition`.

export interface FeedbackRequest {
  /** The Session's id, as `sessoes-abertas` lists it. */
  readonly session: string
  /** The chosen film: an IMDb id or a title (with or without the year in
   * parentheses), in the Recomendação or not; null is "não vimos nada". */
  readonly film: string | null
  /** `PESSOA=NOTA`, from 0,5 to 5 or from 1 to 10 with "/10". */
  readonly ratings?: ReadonlyArray<string>
  /** `PESSOA=NIVEL`: gostou, neutro or não gostou. */
  readonly reports?: ReadonlyArray<string>
  /** `PESSOA=TEXTO`, with that Pessoa's Nota or Relato. */
  readonly comments?: ReadonlyArray<string>
  /** A told Session takes it instead of its Feedback (#344): the whole
   * Feedback is replaced, by a Dono who was there. Without it, a told
   * Session refuses. */
  readonly correct?: boolean
  /** Replaces the Presentes when correcting a told Session (#371). */
  readonly attendees?: ReadonlyArray<string>
  /** With a Série de TV chosen, the episode (tt...) they stopped at; the
   * night marks from the one after the furthest all Presentes share. Without
   * it, that one only (#523). */
  readonly upTo?: string
}

export interface ChosenFilm extends SecondTitle {
  readonly id: string
  readonly title: string | null
  readonly year: number | null
  /** Its position in the Recomendação, or null when it was not there. */
  readonly position: number | null
  /** Its position in the films the Dono saw, when the Session has them. */
  readonly shownPosition?: number | null
}

/** A Fato the Feedback wrote, as an Evidence line about the chosen film. */
export interface FeedbackFact {
  readonly person: string
  readonly text: string
  readonly source: string
  readonly date: string
  readonly strength: Strength
  readonly kind: Kind
  readonly factId: string
}

export interface FeedbackResult {
  readonly session: { readonly id: string; readonly file: string }
  readonly chosen: ChosenFilm | null
  readonly facts: ReadonlyArray<FeedbackFact>
  /** The Presentes with no reaction (only with a chosen film). */
  readonly withoutReaction: ReadonlyArray<string>
  /** With a Série de TV chosen, the episodes the night marked (#523). */
  readonly episodes?: ReadonlyArray<EpisodeJson>
  readonly warnings?: ReadonlyArray<string>
}

/** The Relato levels as the Dono says them, and as the file keeps them. */
const LEVELS: Readonly<Record<string, ReportLevel>> = {
  gostou: 'liked',
  neutro: 'neutral',
  'não gostou': 'disliked',
}

const LEVEL_SEPARATORS = new RegExp(
  `[-_${PY_WHITESPACE_CLASS.slice(1, -1)}]+`,
  'gu',
)

/** The level the Dono said, or null (`_nivel`). */
const levelOf = (value: string): ReportLevel | null => {
  const key = casefold(pyStrip(value))
    .replace(LEVEL_SEPARATORS, ' ')
    .replaceAll('nao ', 'não ')
  return Object.hasOwn(LEVELS, key) ? (LEVELS[key] ?? null) : null
}

type Reaction = Map<string, YamlValue>

/** The Pessoa of a reaction this module built. */
const personOf = (reaction: Reaction): string =>
  pyStrValue(reaction.get('person') ?? null)

/** `PESSOA=VALOR`, the Pessoa resolved and among the Presentes (`_par`). */
const pair = (
  db: Connection,
  attendees: ReadonlyArray<string>,
  option: string,
  item: string,
) =>
  Effect.gen(function* () {
    const sep = item.indexOf('=')
    const name = sep === -1 ? '' : item.slice(0, sep)
    const value = sep === -1 ? '' : item.slice(sep + 1)
    if (sep === -1 || pyStrip(name) === '' || pyStrip(value) === '')
      return yield* engineError(
        'invalid_usage',
        `${option} ${item}: use PESSOA=VALOR`,
      )
    const [person = ''] = yield* resolveAttendees(db, [name])
    if (!attendees.includes(person))
      return yield* engineError(
        'invalid_usage',
        `${option} ${item}: ${person} não estava entre os Presentes da Sessão`,
      )
    return { person, value: pyStrip(value) }
  })

const onePerPerson = (byPerson: Map<string, Reaction>, reaction: Reaction) =>
  Effect.gen(function* () {
    const person = personOf(reaction)
    if (byPerson.has(person))
      return yield* engineError(
        'invalid_usage',
        `mais de uma reação para ${person}`,
      )
    byPerson.set(person, reaction)
  })

/** The reactions, in the Presentes' order (`_reacoes`). */
const readReactions = (
  db: Connection,
  attendees: ReadonlyArray<string>,
  owners: ReadonlySet<string>,
  ratings: ReadonlyArray<string>,
  reports: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const byPerson = new Map<string, Reaction>()
    for (const item of ratings) {
      const { person, value } = yield* pair(db, attendees, '--nota', item)
      const read = yield* readRating(value).pipe(
        Effect.mapError((e) =>
          engineError(e.code, `--nota ${item}: ${e.message}`),
        ),
      )
      const reaction: Reaction = new Map<string, YamlValue>([
        ['person', person],
        ['kind', 'rating'],
        ['rating', pyFloat(read.rating)],
      ])
      if (read.tenScale !== null) reaction.set('original_rating', read.tenScale)
      if (!owners.has(person)) reaction.set('relayed', true)
      yield* onePerPerson(byPerson, reaction)
    }
    for (const item of reports) {
      const { person, value } = yield* pair(db, attendees, '--relato', item)
      if (owners.has(person))
        return yield* engineError(
          'invalid_usage',
          `--relato ${item}: o Dono fala por si com --nota`,
        )
      const level = levelOf(value)
      if (level === null)
        return yield* engineError(
          'invalid_usage',
          `--relato ${item}: o Relato é gostou, neutro ou não gostou`,
        )
      yield* onePerPerson(
        byPerson,
        new Map<string, YamlValue>([
          ['person', person],
          ['kind', 'report'],
          ['reaction', level],
        ]),
      )
    }
    return attendees.flatMap((p) => {
      const reaction = byPerson.get(p)
      return reaction === undefined ? [] : [reaction]
    })
  })

/** Puts each comment in the same Pessoa's reaction (`_comentarios`). */
const addComments = (
  db: Connection,
  attendees: ReadonlyArray<string>,
  list: ReadonlyArray<Reaction>,
  items: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const byPerson = new Map(list.map((r) => [personOf(r), r]))
    for (const item of items) {
      const { person, value } = yield* pair(db, attendees, '--comentario', item)
      const reaction = byPerson.get(person)
      if (reaction === undefined)
        return yield* engineError(
          'invalid_usage',
          `--comentario ${item}: o comentário acompanha a nota ou o Relato de ${person}`,
        )
      if (reaction.has('comment'))
        return yield* engineError(
          'invalid_usage',
          `mais de um comentário para ${person}`,
        )
      reaction.set('comment', pyJoinWords(value))
    }
  })

interface Film extends SecondTitle {
  readonly id: string
  readonly title: string | null
  readonly year: number | null
}

const DIGIT = /^\p{Nd}$/u

/** Python's `int()` of a run of Unicode decimal digits: each block of
 * decimal digits is ten code points in a row, from zero. */
const digitsValue = (digits: string): number => {
  let total = 0
  for (const char of digits) {
    let code = char.codePointAt(0) ?? 0
    let value = 0
    while (DIGIT.test(String.fromCodePoint(code - 1))) {
      code -= 1
      value += 1
    }
    total = total * 10 + (value % 10)
  }
  return total
}

const IMDB_ID = /^tt\p{Nd}+$/u
const WITH_YEAR = new RegExp(
  `^(.+?)${PY_WHITESPACE_CLASS}*\\((\\p{Nd}{4})\\)$`,
  'su',
)

const filmRow = (row: Row): Film => ({
  id: text(row, 'id'),
  title: textOrNull(row, 'titulo'),
  ...secondOf(row),
  year: numOrNull(row, 'ano'),
})

/** The title of a Recomendação item, casefolded as Python's `str`. */
const foldedTitle = (item: YamlMapping): string => {
  const title = item.get('title')
  if (typeof title !== 'string')
    throw pythonError(
      'AttributeError',
      `'${title === null || title === undefined ? 'NoneType' : typeof title}' object has no attribute 'casefold'`,
    )
  return casefold(title)
}

const itemId = (item: YamlMapping): string => {
  const id = item.get('id')
  if (id === undefined) throw pythonError('KeyError', "'id'")
  return pyStrValue(id)
}

/** The film of an IMDb id: the Catalog's, else the Recomendação's title
 * with no year. */
const filmById = (
  db: Connection,
  wanted: string,
  recommended: ReadonlyMap<string, YamlMapping>,
): Effect.Effect<Film, SqliteError> =>
  Effect.gen(function* () {
    const row = yield* db.get(
      `SELECT id, ${titlesSql('filmes')}, ano FROM filmes WHERE id = ?`,
      wanted,
    )
    if (row !== undefined) return filmRow(row)
    const title = recommended.get(wanted)?.get('title')
    return {
      id: wanted,
      title: title === undefined || title === null ? null : pyStrValue(title),
      year: null,
    }
  })

/** The chosen film, by IMDb id or by title, with or without the year
 * (`_filme`). A title looks in the Recomendação first, then in the whole
 * Catalog. */
const findFilm = (
  db: Connection,
  asked: string,
  recommendation: ReadonlyArray<YamlMapping>,
): Effect.Effect<Film, EngineError | SqliteError> =>
  Effect.gen(function* () {
    const wanted = pyStrip(asked)
    const recommended = new Map(recommendation.map((r) => [itemId(r), r]))
    if (IMDB_ID.test(wanted)) return yield* filmById(db, wanted, recommended)
    const matched = WITH_YEAR.exec(wanted)
    const title = matched ? String(matched[1]) : wanted
    const year = matched ? digitsValue(String(matched[2])) : null
    let candidates = (yield* db.all(
      `SELECT id, ${titlesSql('filmes')}, ano FROM filmes
       WHERE ?1 IN (dobrar(filmes.titulo), dobrar(${displayTitleSql('filmes')}),
                    dobrar(${defaultNameSql('filmes')}))
         AND (?2 IS NULL OR ano = ?2) AND ${isShownSql('id')}
       ORDER BY votos DESC, id`,
      casefold(title),
      year,
    )).map(filmRow)
    const inRecommendation = new Map(
      candidates.filter((c) => recommended.has(c.id)).map((c) => [c.id, c]),
    )
    for (const item of recommendation) {
      const id = itemId(item)
      if (inRecommendation.has(id) || foldedTitle(item) !== casefold(title))
        continue
      const row = yield* db.get('SELECT ano FROM filmes WHERE id = ?', id)
      const filmYear = row === undefined ? null : numOrNull(row, 'ano')
      if (year === null || year === filmYear)
        inRecommendation.set(id, {
          id,
          title: pyStrValue(item.get('title') ?? null),
          year: filmYear,
        })
    }
    if (inRecommendation.size === 1) return [...inRecommendation.values()][0]!
    if (inRecommendation.size > 0) candidates = [...inRecommendation.values()]
    const [only] = candidates
    if (only === undefined)
      return yield* engineError(
        'unknown_film',
        `nenhum filme do Catálogo se chama '${asked}'; passe o ID do IMDb`,
      )
    if (candidates.length === 1) return only
    const options = candidates
      .map((c) => `${filmText(c.title ?? 'None', c.year)} ${c.id}`)
      .join('; ')
    return yield* engineError(
      'ambiguous_film',
      `'${asked}' pode ser mais de um filme: ${options}`,
    )
  })

/** The film's position in a list of `{position, id}` (`_posicao`). */
const positionIn = (list: ReadonlyArray<YamlValue>, id: string): YamlValue => {
  for (const item of list)
    if (isMapping(item) && item.get('id') === id)
      return item.get('position') ?? null
  return null
}

const positionNumber = (value: YamlValue): number | null =>
  value === null
    ? null
    : isPyInt(value)
      ? Number(value.int)
      : (yamlToJson(value) as number)

const mappings = (value: YamlValue | undefined): YamlMapping[] =>
  pyTruthy(value) && isSequence(value)
    ? value.map((item) => {
        if (!isMapping(item))
          throw pythonError(
            'TypeError',
            `${pyReprValue(item)} is not a mapping`,
          )
        return item
      })
    : []

const REPORT_TEXT: Readonly<Record<ReportLevel, (film: string) => string>> = {
  liked: (film) => `gostou de ${film}`,
  neutral: (film) => `achou ${film} neutro`,
  disliked: (film) => `não gostou de ${film}`,
}

const SEEN_KIND = { declarado: 'stated', relato: 'report' } as const

/** The comments and Já vistos of the Session, as Evidence lines about the
 * chosen film. */
const ownerFactLines = (
  id: string,
  front: YamlMapping,
  owners: ReadonlySet<string>,
  name: string,
  today: string,
): FeedbackFact[] => [
  ...comments(id, front, owners).map((c): FeedbackFact => ({
    person: c.person,
    text: `disse "${c.text}" de ${name}`,
    source: c.source,
    date: c.date,
    strength: statedStrength('stated', true, c.date, today),
    kind: 'stated',
    factId: c.factId,
  })),
  ...sessionSeen(id, front, owners).map((v): FeedbackFact => ({
    person: v.person,
    text: 'já viu',
    source: v.source,
    date: v.date,
    strength: SEEN_STRENGTH,
    kind: SEEN_KIND[v.kind],
    factId: v.factId,
  })),
]

/** The Fatos written, as Evidence lines about the chosen film (`_fatos`).
 * A Nota is read on the Pessoa's scale, which already has it. */
const writtenFacts = (
  db: Connection,
  id: string,
  front: YamlMapping,
  owners: ReadonlySet<string>,
  chosen: Film,
  { today, show }: { readonly today: string; readonly show: boolean },
) =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const name = filmText(chosen.title ?? chosen.id, chosen.year)
    const lines: FeedbackFact[] = []
    const scales = new Map<string, RatingScale>()
    const scaleOf = (person: string) =>
      Effect.gen(function* () {
        const scale =
          scales.get(person) ?? (yield* readRatingScale(db, person, weights))
        scales.set(person, scale)
        return scale
      })
    for (const r of yield* reactions(id, front))
      lines.push({
        person: r.person,
        text:
          r.kind === 'rating'
            ? `deu ${r.originalRating ?? tenScaleText(r.rating ?? 0)} a ${name}`
            : REPORT_TEXT[r.reaction ?? 'neutral'](name),
        source: r.source,
        date: r.date,
        strength: feedbackStrength(
          r.kind,
          yield* scaleOf(r.person),
          r.rating ?? 0,
          r.date,
          today,
        ),
        kind: r.kind,
        factId: r.factId,
      })
    // A show's Já visto is its episodes' (#523).
    const own = ownerFactLines(id, front, owners, name, today)
    lines.push(...(show ? own.filter((l) => l.text !== 'já viu') : own))
    return lines
  })

/** The Session's Dono, who signs the commit: the logged-in Pessoa, else
 * the Session's `owner`. */
export const sessionOwner = (id: string) =>
  Effect.gen(function* () {
    const owner = yield* Owner
    if (owner !== null) return owner
    const { frontmatter } = yield* readSession(id).pipe(
      Effect.orElseSucceed(() => ({ frontmatter: new Map() as YamlMapping })),
    )
    const field = frontmatter.get('owner')
    return pyTruthy(field) ? pyStrValue(field ?? null) : undefined
  })

/** The Session's Presentes. */
const attendeesOf = (front: YamlMapping): string[] => {
  const attendees = front.get('attendees')
  return (isSequence(attendees) ? attendees : []).map((p) => pyStrValue(p))
}

/** The reactions the Feedback records, read from the request, with the
 * Session's Donos and Presentes. */
const feedbackReactions = (
  db: Connection,
  front: Map<string, YamlValue>,
  request: FeedbackRequest,
) =>
  Effect.gen(function* () {
    // The logged-in Dono records it and speaks for herself: she becomes
    // the Session's `owner`, so her reactions are not relayed, now and
    // on every reload. With no login, the Session's own `owner`.
    const speaker = yield* Owner
    if (speaker !== null) front.set('owner', speaker)
    const owners = yield* ownersOf(db, front)
    const attendees = attendeesOf(front)
    const list = yield* readReactions(
      db,
      attendees,
      owners,
      request.ratings ?? [],
      request.reports ?? [],
    )
    yield* addComments(db, attendees, list, request.comments ?? [])
    return { owners, attendees, list }
  })

/** The chosen film and its positions in the Recomendação and in what was
 * shown; none for "não vimos nada", which takes no reaction. */
const chosenFilm = (
  db: Connection,
  film: string | null,
  front: YamlMapping,
  reactionCount: number,
) =>
  Effect.gen(function* () {
    const recommendation = mappings(front.get('recommendation'))
    let chosen: Film | null = null
    let position: YamlValue = null
    let shownPosition: YamlValue = null
    if (film === null) {
      if (reactionCount > 0)
        return yield* engineError(
          'invalid_usage',
          '"não vimos nada" não leva reação',
        )
    } else {
      chosen = yield* findFilm(db, film, recommendation)
      position = positionIn(recommendation, chosen.id)
      shownPosition = positionIn(mappings(front.get('shown')), chosen.id)
    }
    return { chosen, position, shownPosition }
  })

/** Writes the chosen film and its positions in the Recomendação and in
 * what was shown, as the Feedback keeps them. */
const setChosen = (front: Map<string, YamlValue>, film: string) => {
  front.set('chosen', film)
  front.set(
    'chosen_in_recommendation',
    positionIn(mappings(front.get('recommendation')), film),
  )
  const shown = front.get('shown')
  if (shown !== undefined && shown !== null)
    front.set('chosen_in_shown', positionIn(mappings(shown), film))
}

/** The chosen film as the result says it, with its positions. */
const chosenResult = (
  chosen: Film | null,
  position: YamlValue,
  shown: YamlValue | undefined,
  shownPosition: YamlValue,
): FeedbackResult['chosen'] =>
  chosen === null
    ? null
    : {
        ...chosen,
        position: positionNumber(position),
        ...(shown !== undefined &&
          shown !== null && {
            shownPosition: positionNumber(shownPosition),
          }),
      }

/** A told Session is corrected only by a Dono who was among its
 * Presentes; with no login, by anyone (#344). */
const mayCorrect = (id: string, front: YamlMapping) =>
  Effect.gen(function* () {
    const speaker = yield* Owner
    const attendees = front.get('attendees')
    const there = isSequence(attendees)
      ? attendees.map((p) => pyStrValue(p))
      : []
    if (speaker !== null && !there.includes(speaker))
      return yield* engineError(
        'invalid_usage',
        `só quem esteve na Sessão ${id} corrige o que foi contado`,
      )
  })

/** The form's reactions merged with the ones Como foi kept (#1074): her
 * own Nota stays over a relayed one or a Relato, and over none; the form's
 * own (a Dono speaking for herself) replaces it. A comment the form gives
 * goes on the reaction that stays when it has none. In the Presentes'
 * order. */
const mergeReactions = (
  list: ReadonlyArray<Reaction>,
  front: YamlMapping,
  attendees: ReadonlyArray<string>,
): Reaction[] => {
  const feedback = front.get('feedback')
  const kept = isMapping(feedback) ? feedback.get('reactions') : undefined
  const before = new Map<string, Reaction>()
  for (const r of isSequence(kept) ? kept : [])
    if (isMapping(r))
      before.set(pyStrValue(r.get('person') ?? null), new Map(r))
  const form = new Map(list.map((r) => [personOf(r), r]))
  return attendees.flatMap((person) => {
    const mine = form.get(person)
    const hers = before.get(person)
    if (hers === undefined) return mine === undefined ? [] : [mine]
    const own = mine?.get('kind') === 'rating' && mine.get('relayed') !== true
    if (own) return [mine]
    const comment = mine?.get('comment')
    if (comment !== undefined && !hers.has('comment'))
      hers.set('comment', comment)
    return [hers]
  })
}

/** When a told Session was told: the date its Fatos carry. */
const toldOn = (front: YamlMapping): YamlValue => {
  const feedback = front.get('feedback')
  return isMapping(feedback) ? (feedback.get('recorded_on') ?? null) : null
}

/** The night of a Série de TV chosen: the episode they stopped at and
 * each Nota as the rating of that episode, 1 to 10 (#523). */
const nightOf = (
  db: Connection,
  id: string,
  front: YamlMapping,
  chosen: Film | null,
  upTo: string | undefined,
) =>
  Effect.gen(function* () {
    if (chosen === null || !(yield* isShow(db, chosen.id))) {
      if (upTo !== undefined)
        return yield* engineError(
          'invalid_usage',
          'o episódio só vale quando o escolhido é uma Série de TV',
        )
      return null
    }
    const ratings = new Map<string, number>()
    for (const r of yield* reactions(id, front))
      if (r.rating !== null)
        ratings.set(r.person, Math.max(1, Math.round(r.rating * 2)))
    const night: NightEpisodes = {
      show: { id: chosen.id, title: chosen.title ?? chosen.id },
      upTo,
      ratings,
    }
    return night
  })

/** Writes the Feedback inside the write. */
const writeFeedback = (
  db: Connection,
  request: FeedbackRequest,
  today: string,
) =>
  Effect.gen(function* () {
    const id = request.session
    const { frontmatter, body } = yield* readSession(id)
    const told = !isOpen(frontmatter)
    // A Feedback that only Como foi wrote (`partial`) takes the form's
    // without `correct`: the two merge (#1074).
    const merging = told && request.correct !== true
    if (merging && !isPartial(frontmatter))
      return yield* engineError(
        'closed_session',
        `a Sessão ${id} já tem Feedback`,
      )
    if (told && !merging) yield* mayCorrect(id, frontmatter)
    const front = new Map(frontmatter)
    const before = attendeesOf(front)
    if (request.attendees !== undefined) {
      if (!told || (yield* Owner) === null || request.attendees.length === 0)
        return yield* engineError(
          'invalid_usage',
          'informe os Presentes ao corrigir uma Sessão já contada',
        )
      front.set('attendees', yield* resolveAttendees(db, request.attendees))
    }
    const night = told ? toldOn(frontmatter) : null
    const {
      owners,
      attendees,
      list: formList,
    } = yield* feedbackReactions(db, front, request)
    const shown = front.get('shown')
    const { chosen, position, shownPosition } = yield* chosenFilm(
      db,
      request.film,
      front,
      formList.length,
    )
    const list =
      merging && chosen !== null && chosen.id === frontmatter.get('chosen')
        ? mergeReactions(formList, frontmatter, attendees)
        : formList
    front.set('chosen', chosen?.id ?? null)
    front.set('chosen_in_recommendation', position)
    if (shown !== undefined && shown !== null)
      front.set('chosen_in_shown', shownPosition)
    // A correction keeps the night's date, which the Fatos carry, and
    // says when it was corrected (#344).
    front.set(
      'feedback',
      new Map<string, YamlValue>([
        ['recorded_on', night ?? today],
        ...(night === null || merging
          ? []
          : [['corrected_on', today] as const]),
        ['reactions', list],
      ]),
    )
    const show = yield* nightOf(db, id, front, chosen, request.upTo)
    const { marked, due } =
      show === null && !told
        ? { marked: [], due: new Map<string, EpisodesDue>() }
        : yield* writeNightEpisodes(db, {
            id,
            people: before,
            attendees,
            night: show,
            date: pyStrValue(night ?? today),
          })
    if (show !== null || told)
      yield* advanceHouseholds({
        id,
        attendees,
        show: show?.show.id ?? null,
        marked,
        date: pyStrValue(night ?? today),
      })
    const last = marked.at(-1)
    if (last !== undefined) {
      const feedback = front.get('feedback') as Map<string, YamlValue>
      feedback.set('up_to', last.episode)
    }
    yield* syncSession(db, id, front)
    yield* writeSession(id, front, body)

    const withReaction = new Set(list.map((r) => personOf(r)))
    const result: FeedbackResult = {
      session: { id, file: sessionRelative(id) },
      chosen: chosenResult(chosen, position, shown, shownPosition),
      facts:
        chosen === null
          ? []
          : yield* writtenFacts(db, id, front, owners, chosen, {
              today,
              show: show !== null,
            }),
      withoutReaction:
        chosen === null ? [] : attendees.filter((p) => !withReaction.has(p)),
      ...(show !== null && { episodes: marked }),
    }
    return { result, due }
  })

/** Sends the night's episodes to each Presente's Trakt (#523, the rules of
 * #533); returns the warnings. */
const sendNightEpisodes = (due: ReadonlyMap<string, EpisodesDue>) =>
  Effect.gen(function* () {
    const warnings: string[] = []
    const sqlite = yield* Sqlite
    for (const [slug, episodes] of due) {
      if (episodes.history.length === 0 && episodes.ratings.length === 0)
        continue
      const row = yield* sqlite.read((db) =>
        db.get('SELECT nome FROM pessoas WHERE slug = ?', slug),
      )
      const name = row === undefined ? slug : text(row, 'nome')
      warnings.push(...(yield* sendEpisodesToTrakt({ slug, name }, episodes)))
    }
    return warnings
  })

/** Writes the Feedback of a Session and closes it (`feedback.registrar`):
 * the file, its rows and one commit. */
export const recordFeedback = (
  request: FeedbackRequest,
): Effect.Effect<
  FeedbackResult,
  EngineError | SqliteError | GitError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const id = request.session
    const writer = yield* DataStore
    const author = yield* authorFor(yield* sessionOwner(id))
    // What Trakt already has from this Session: a correction sends only
    // what changed (#344).
    const told = yield* readSession(id).pipe(
      Effect.map(({ frontmatter }) => !isOpen(frontmatter)),
      Effect.orElseSucceed(() => false),
    )
    const sent = told ? yield* traktSent(id) : null
    const { result, due } = yield* writer.transaction(
      {
        author,
        message:
          request.correct === true
            ? `feedback ${id} corrigido`
            : `feedback ${id}`,
      },
      (db) => writeFeedback(db, request, today),
    )
    const warnings = [
      ...(yield* syncTraktFeedback(id, sent)),
      ...(yield* sendNightEpisodes(due)),
    ]
    return warnings.length > 0 ? { ...result, warnings } : result
  })

/** Takes a Pessoa's comment out of her reaction in a Session's Feedback,
 * in the file and the database; the reaction stays
 * (`feedback.tirar_comentario`). Runs inside the caller's write. */
export const dropComment = (
  db: Connection,
  id: string,
  person: string,
): Effect.Effect<void, EngineError | SqliteError, Environment | DataStore> =>
  Effect.gen(function* () {
    const { frontmatter, body } = yield* readSession(id)
    const front = new Map(frontmatter)
    const feedback = front.get('feedback')
    if (pyTruthy(feedback) && isMapping(feedback)) {
      const list = feedback.get('reactions')
      front.set(
        'feedback',
        new Map([
          ...feedback,
          [
            'reactions',
            pyTruthy(list) && isSequence(list)
              ? list.map((r) =>
                  isMapping(r) && r.get('person') === person
                    ? new Map([...r].filter(([key]) => key !== 'comment'))
                    : r,
                )
              : (list ?? null),
          ],
        ]),
      )
    }
    yield* syncSession(db, id, front)
    yield* writeSession(id, front, body)
  })

// One Presente's Nota without the form (#579, map #457): the Como foi page records just hers. A Session with no
// Feedback gets one, with the film and only her reaction; a told Session keeps its Feedback and gets hers added or
// replaced. Her Nota is a reaction like the form's, so the Fato, the Satisfação, the Histórico de apostas and the
// Envio ao Trakt follow from the file. "Não vi" records nothing.

export interface AddReactionRequest {
  /** The Session's id. */
  readonly session: string
  /** The Presente's slug. */
  readonly person: string
  /** The film she watched (IMDb id): the Session's `tonight` or a film it
   * showed; in a told Session, its chosen film. */
  readonly film: string
  /** Her Nota from 1 to 10, or `not_seen`: she did not watch it. */
  readonly rating: number | 'not_seen'
  /** The Dono who signs the commit (slug); by default the logged-in one,
   * else the Session's. */
  readonly author?: string
}

export interface AddReactionResult {
  readonly session: { readonly id: string; readonly file: string }
  readonly person: string
  readonly film: string
  /** False for `not_seen`: nothing was written. */
  readonly recorded: boolean
  readonly warnings?: ReadonlyArray<string>
}

/** The Session, with a deleted one refused as closed. */
const readReactable = (id: string) =>
  readSession(id).pipe(
    Effect.catchIf(
      (e) => e.code === 'deleted_session',
      () =>
        Effect.fail(
          engineError('closed_session', `a Sessão ${id} foi excluída`),
        ),
    ),
  )

/** The films she may have watched: in a told Session, its chosen film;
 * in an open one, tonight's and every film any version showed. */
const sessionFilms = (front: YamlMapping): ReadonlySet<string> => {
  if (!isOpen(front)) {
    const chosen = front.get('chosen')
    return new Set(pyTruthy(chosen) ? [pyStrValue(chosen ?? null)] : [])
  }
  const tonight = storedTonight(front)
  return new Set([
    ...(tonight === null ? [] : [tonight.film]),
    ...sessionVersions(front).flatMap((v) => shownFilms(v).map((f) => f.id)),
  ])
}

/** Checks she was there and the film is the Session's. */
const check = (id: string, front: YamlMapping, request: AddReactionRequest) =>
  Effect.gen(function* () {
    if (!sessionAttendees(front).includes(request.person))
      return yield* engineError(
        'not_found',
        `${request.person} não está entre os Presentes da Sessão ${id}`,
      )
    if (!sessionFilms(front).has(request.film))
      return yield* engineError(
        'invalid_usage',
        `${request.film} não é o filme da Sessão ${id}`,
      )
    return !isOpen(front)
  })

/** Her reaction as the file keeps it, with the comment she had. */
const reactionOf = (
  person: string,
  rating: number,
  before: YamlMapping | undefined,
) =>
  Effect.gen(function* () {
    if (!Number.isInteger(rating))
      return yield* engineError(
        'invalid_usage',
        `nota de 1 a 10 inteira: ${rating}`,
      )
    const read = yield* readRating(`${rating}/10`)
    const reaction = new Map<string, YamlValue>([
      ['person', person],
      ['kind', 'rating'],
      ['rating', pyFloat(read.rating)],
      ['original_rating', read.tenScale],
    ])
    const comment = before?.get('comment')
    if (comment !== undefined) reaction.set('comment', comment)
    return reaction
  })

/** The Feedback with her reaction added, or in place of hers. */
const withReaction = (
  feedback: YamlValue | undefined,
  person: string,
  reaction: (
    before: YamlMapping | undefined,
  ) => Effect.Effect<YamlMapping, EngineError>,
) =>
  Effect.gen(function* () {
    const old = isMapping(feedback) ? feedback : new Map<string, YamlValue>()
    const list = old.get('reactions')
    const reactions = isSequence(list) ? list : []
    const index = reactions.findIndex(
      (r) => isMapping(r) && r.get('person') === person,
    )
    const before = reactions[index]
    const mine = yield* reaction(isMapping(before) ? before : undefined)
    return new Map<string, YamlValue>([
      ...old,
      [
        'reactions',
        index === -1
          ? [...reactions, mine]
          : reactions.map((r, i) => (i === index ? mine : r)),
      ],
    ])
  })

const writeReaction = (request: AddReactionRequest, today: string) =>
  Effect.gen(function* () {
    const id = request.session
    const { frontmatter, body } = yield* readReactable(id)
    const told = yield* check(id, frontmatter, request)
    const front = new Map(frontmatter)
    if (!told) {
      setChosen(front, request.film)
      front.set(
        'feedback',
        // `partial`: the form has not told it yet, and merges (#1074).
        new Map<string, YamlValue>([
          ['recorded_on', today],
          ['partial', true],
        ]),
      )
    }
    const rating = request.rating as number
    front.set(
      'feedback',
      yield* withReaction(front.get('feedback'), request.person, (before) =>
        reactionOf(request.person, rating, before),
      ),
    )
    return { front, body }
  })

/** Records one Presente's Nota in a Session's Feedback: one commit, then
 * the Envio ao Trakt of what changed. */
export const addReaction = (
  request: AddReactionRequest,
): Effect.Effect<
  AddReactionResult,
  EngineError | SqliteError | GitError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const id = request.session
    const { frontmatter } = yield* readReactable(id)
    const told = yield* check(id, frontmatter, request)
    const result: AddReactionResult = {
      session: { id, file: sessionRelative(id) },
      person: request.person,
      film: request.film,
      recorded: request.rating !== 'not_seen',
    }
    if (request.rating === 'not_seen') return result
    const { today } = yield* Run
    const author = yield* authorFor(request.author ?? (yield* sessionOwner(id)))
    const sent = told ? yield* traktSent(id) : null
    yield* (yield* DataStore).transaction(
      { author, message: `reaction ${id} ${request.person}` },
      (db) =>
        Effect.gen(function* () {
          // Read again under the write: another reaction may have landed.
          const { front, body } = yield* writeReaction(request, today)
          yield* syncSession(db, id, front)
          yield* writeSession(id, front, body)
        }),
    )
    const warnings = yield* syncTraktFeedback(id, sent)
    return warnings.length > 0 ? { ...result, warnings } : result
  })
