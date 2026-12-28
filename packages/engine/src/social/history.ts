import { type TitleNames } from '../catalog/title-names.ts'
import {
  titleKindOf,
  titleKindSql,
  type TitleKindMark,
} from '../catalog/title-kind.ts'
import {
  keepsKind,
  kindsHeld,
  type KindSides,
  type TitleKindName,
} from '../catalog/title-word.ts'
import { Effect } from 'effect'
import {
  type SecondTitle,
  titleColumnsSql,
  titlesOfRow,
} from '../catalog/title.ts'
import type { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import {
  type Environment,
  engineError,
  type EngineError,
} from '../runtime/EngineError.ts'
import { TraktAccess } from '../sources/Source.ts'
import { Sqlite, type Row, type SqliteError } from '../sqlite/Sqlite.ts'
import { watchedTarget } from './target-names.ts'
import {
  hiddenNotice,
  visibilityFor,
  type HiddenNotice,
  type SocialItem,
  type ViewAs,
  type Viewer,
  type Visibility,
} from './visibility.ts'

// The Histórico (#1741, map #1740): every time a Pessoa watched a film, with the day, from every source, in one read. A
// watch is built from her Fatos of the film (the view `watch_facts`: `ja_visto` and the Notas she gave):
//
// - the day comes from the Fato that says when she watched it: an
//   Assistida (the Letterboxd diary, Trakt's history, a Sessão's night, the
//   day of an app watch...), a Netflix or CSV line, an opening in the
//   Stremio add-on (retired in #1818; its Fatos stay);
// - the Fatos of one film and day are one watch, as in `assistidas`;
// - a Fato with no watch day (watched.csv, a rating file, a Já vi or a Nota
//   given in the app before it asked the day) joins the latest watch of the
//   film on or before the day it entered, else the earliest; a film with no
//   dated Fato at all is one watch without a day ("não lembro").
//
// Each watch says its source (the Fato that gave the day, an app Fato first), the Nota (the latest one in it, 1 to 10), what
// she wrote and its spoiler (an app watch's "o que achou" of #1742, a former Diário entry's Resenha among them since #1744,
// else a Letterboxd review of that film and day, or of no day for a watch with none), whether it is a Reprise (a rewatch
// mark, or an earlier dated watch of the film), whether she may edit it (an app Fato; Trakt while connected, #1740) and
// whether it is "só eu" (one of her app Fatos in it is, or she hid its Sessão: `private_facts`). Newest first by the day,
// "não lembro" last; the cursor is a total order.
//
// Who sees what goes through `visibilityFor`: she sees everything; anyone else sees nothing of a Perfil they do not see,
// never a private Fato (the watch is built from the Fatos left, and is gone when none is), and nothing at all with "Mostrar
// meu Histórico no Perfil" off (#1743): the Perfil stays open, the Histórico empty. Anyone else never reads the Fonte's name
// nor the Fatos folded in, which can name a Sessão and so its Presentes (`cartaz <id>`). The Nota of a Pergunta par a par, a
// Declarado, a Relato and a series Nota derived from episodes are no watch.

/** Where a watch came from. `app`: a Já vi or a Nota given in the app (Cartaz, film page, Dar notas, the former
 * Stremio add-on...), a former
 * Diário entry included (#1744). */
export type HistorySourceKind =
  | 'app'
  | 'session'
  | 'letterboxd'
  | 'trakt'
  | 'imdb'
  | 'simkl'
  | 'myanimelist'
  | 'kitsu'
  | 'anilist'
  | 'tvtime'
  | 'csv'
  | 'netflix'
  | 'other'

export interface HistorySource {
  readonly kind: HistorySourceKind
  /** The Fonte as the Fato has it ("Letterboxd de Olga", "página do filme", "cartaz <sessão>"); empty for anyone but her. */
  readonly name: string
  /** The Sessão, for a `session` watch; `null` for anyone but her. */
  readonly session: string | null
}

/** Uma vez no Histórico [history item]. */
export interface HistoryItem extends TitleKindMark, SecondTitle {
  /** The `fato_id` of the Fato that leads it: stable across rebuilds, and what an edit of an app watch names. */
  readonly id: string
  readonly film: string
  readonly title: string
  readonly originalTitle: string | null
  readonly year: number | null
  /** The day she watched it; `null` when nothing says ("não lembro"). */
  readonly day: string | null
  /** The day it entered the filmes (the leading Fato's date). */
  readonly recorded: string
  readonly source: HistorySource
  /** From 1 to 10; `null` without one. */
  readonly rating: number | null
  /** What she wrote about it: the app watch's "o que achou" (#1742) or her Letterboxd review; `null` without. */
  readonly text: string | null
  readonly spoiler: boolean
  /** Reprise: an earlier watch of the film, or her rewatch mark. */
  readonly rewatch: boolean
  /** Whether the viewer may change it: hers, and from the app (edit and delete), from her connected Trakt (its day and Nota,
   * delete), or from a Sessão (only its "só eu", map #1740). */
  readonly editable: boolean
  /** `private` when one of her Fatos in it is "só eu": an app watch she
   * marked, or a Sessão she hid. Only she reads a private one. */
  readonly visibility: 'public' | 'private'
  /** What a Curtida, a comment or a Denúncia names: the former Diário entry's (`diary:<id>`, #1744), or her film in "Já viu"
   * (`seen:<slug>.<tconst>`). */
  readonly target: string
  /** Every Fato folded into it, the leading one first; empty for anyone but her. */
  readonly facts: readonly string[]
  /** Only when an admin hid it (#603). */
  readonly hidden?: HiddenNotice
}

export interface HistoryInput {
  /** Her slug. */
  readonly person: string
  readonly viewer: Viewer
  /** As one of her followers (#1683); herself when absent. */
  readonly as?: ViewAs
  /** The `next` of the page before; the first page without it. */
  readonly before?: string
  /** From 1 to 100; 20 when absent. */
  readonly limit?: number
  /** Only the watches of these kinds (#3189); every kind when absent. */
  readonly kinds?: KindSides
}

export interface HistoryPage {
  readonly items: readonly HistoryItem[]
  /** How many watches the viewer sees in all, the Séries de TV's too, under `kinds`: the length of the list. */
  readonly total: number
  /** What the viewer sees of what she saw, counted, whatever `kinds` asks. */
  readonly counts: SeenCounts
  /** The kinds worth offering over the whole list (#3189). */
  readonly kinds: readonly TitleKindName[]
  /** The `before` of the next page; `null` on the last. */
  readonly next: string | null
}

/** What a Pessoa saw, as every screen counts it (#2959, map #2937, D31): the Histórico, the Perfil, Meu gosto and the
 * Estatísticas, whose film set reads the same `watch_facts`. A Série de TV is in `shows` alone. */
export interface SeenCounts {
  /** Filmes vistos: the films with a watch in the Histórico, each once. */
  readonly films: number
  /** Vezes: every watch of those films, the ones without a day too. */
  readonly viewings: number
  /** Séries vistas: the Séries de TV with a watch in the Histórico or an Episódio visto, each once. */
  readonly shows: number
}

/** Watches in a page when the request names no size. */
export const HISTORY_PAGE_SIZE = 20

const HISTORY_PAGE_MAX = 100

/** One Fato of a watch, as the read gives it. */
interface Fact {
  readonly id: string
  readonly film: string
  readonly row: Row
  readonly day: string | null
  readonly recorded: string
  readonly source: HistorySource
  /** 0,5 to 5. */
  readonly rating: number | null
  readonly rewatch: boolean
  readonly private: boolean
  readonly diaryId: string | null
  readonly text: string | null
  readonly spoiler: boolean
}

/** The fato_id's prefix that names each import. */
const IMPORTS: Readonly<Record<string, HistorySourceKind>> = {
  letterboxd: 'letterboxd',
  'letterboxd-rss': 'letterboxd',
  trakt: 'trakt',
  imdb: 'imdb',
  simkl: 'simkl',
  myanimelist: 'myanimelist',
  kitsu: 'kitsu',
  anilist: 'anilist',
  tvtime: 'tvtime',
  csv: 'csv',
  netflix: 'netflix',
}

const kindOf = (id: string, session: string | null): HistorySourceKind => {
  const prefix = id.slice(0, id.indexOf(':'))
  if (session !== null) return 'session'
  if (prefix === 'vistos' || prefix === 'diario') return 'app'
  return IMPORTS[prefix] ?? 'other'
}

/** Which Fato leads a watch: the app first, then the Sessão, then an import. */
const RANK: Readonly<Record<HistorySourceKind, number>> = {
  app: 1,
  session: 2,
  letterboxd: 3,
  trakt: 3,
  imdb: 3,
  simkl: 3,
  myanimelist: 3,
  kitsu: 3,
  anilist: 3,
  tvtime: 3,
  csv: 3,
  netflix: 3,
  other: 4,
}

/** Her Fatos that are watches (the view `watch_facts`), with the film and what the app watch says. */
const FACTS_SQL = `
  SELECT x.*, w.entry AS diary_id, w.writeup AS app_writeup,
         w.spoiler AS app_spoiler,
         ${titleColumnsSql('f')}, f.ano AS year, ${titleKindSql('f')}
    FROM watch_facts x
    LEFT JOIN watch_notes w ON w.fato_id = x.fato_id
    LEFT JOIN filmes f ON f.id = x.filme_id
   WHERE x.pessoa = ?`

/** Her Séries de TV with a watched Episódio: each is a série she saw, whether or not the Histórico has a watch of it. */
const EPISODE_SHOWS_SQL =
  'SELECT DISTINCT serie_id AS show FROM episodios_vistos WHERE pessoa = ?'

/** Her Letterboxd reviews: a Declarado on the day she watched the film whose text is no tag. */
const REVIEWS_SQL = `
  SELECT alvo AS film, data AS day, texto AS text FROM declarados
   WHERE pessoa = ? AND alvo LIKE 'tt%' AND texto NOT LIKE 'tag: %'
     AND (fato_id LIKE 'letterboxd:%' OR fato_id LIKE 'letterboxd-rss:%')
   ORDER BY data, fato_id`

const str = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null

const factOf = (row: Row): Fact => {
  const id = String(row['fato_id'])
  const session = str(row['sessao'])
  const kind = kindOf(id, session)
  return {
    id,
    film: String(row['filme_id']),
    row,
    day: str(row['day']),
    recorded: String(row['data']),
    source: {
      kind,
      name: String(row['fonte']),
      session: kind === 'session' ? session : null,
    },
    rating: typeof row['nota'] === 'number' ? row['nota'] : null,
    rewatch: row['marcada'] === 1,
    private: row['privada'] === 1,
    diaryId: str(row['diary_id']),
    text: str(row['app_writeup']),
    spoiler: row['app_spoiler'] === 1,
  }
}

/** Leading first: the Fato that gave the day, by source, then the earliest entered. */
const leading = (a: Fact, b: Fact) =>
  Number(a.day === null) - Number(b.day === null) ||
  RANK[a.source.kind] - RANK[b.source.kind] ||
  a.recorded.localeCompare(b.recorded) ||
  a.id.localeCompare(b.id)

/** The Fatos of one film as its watches: one per day, the undated ones folded in. */
const watchesOfFilm = (
  facts: readonly Fact[],
): readonly (readonly Fact[])[] => {
  const dated = Map.groupBy(
    facts.filter((fact) => fact.day !== null),
    (fact) => fact.day!,
  )
  const undated = facts.filter((fact) => fact.day === null)
  if (dated.size === 0) return [undated]
  const days = [...dated.keys()].toSorted()
  for (const fact of undated) {
    const day = days.findLast((d) => d <= fact.recorded) ?? days[0]!
    dated.get(day)!.push(fact)
  }
  return days.map((day) => dated.get(day)!)
}

/** Her Nota in the watch on the scale of 1 to 10: the latest entered. */
const ratingOf = (facts: readonly Fact[]) => {
  const rated = facts
    .filter((fact) => fact.rating !== null)
    .toSorted((a, b) => b.recorded.localeCompare(a.recorded))
  const value = rated[0]?.rating
  return value === undefined || value === null
    ? null
    : Math.round(value * 20) / 10
}

interface Built {
  readonly item: Omit<HistoryItem, 'editable' | 'hidden'>
  readonly key: string
}

/** A Letterboxd review: the film, the day she watched it, the text. */
interface Review {
  readonly film: string
  readonly day: string | null
  readonly text: string
}

const build = (
  names: TitleNames,
  person: string,
  facts: readonly Fact[],
  rewatched: boolean,
  review: Review | undefined,
): Built => {
  const sorted = facts.toSorted(leading)
  const lead = sorted[0]!
  const written = sorted.find((fact) => fact.text !== null)
  const year = lead.row['year']
  const item = {
    id: lead.id,
    film: lead.film,
    ...(lead.row['titulo_original'] === null ||
    lead.row['titulo_original'] === undefined
      ? { title: lead.film, originalTitle: null }
      : titlesOfRow(lead.row, names)),
    year: typeof year === 'number' ? year : null,
    ...titleKindOf(lead.row),
    day: lead.day,
    recorded: lead.recorded,
    source: lead.source,
    rating: ratingOf(sorted),
    text: written?.text ?? review?.text ?? null,
    spoiler: written?.spoiler ?? false,
    rewatch: rewatched || sorted.some((fact) => fact.rewatch),
    // Anyone else reads only the public Fatos: a private one here is hers.
    visibility: sorted.some((fact) => fact.private)
      ? ('private' as const)
      : ('public' as const),
    target:
      lead.diaryId === null
        ? watchedTarget(person, lead.film)
        : `diary:${lead.diaryId}`,
    facts: sorted.map((fact) => fact.id),
  }
  return {
    item,
    key: `${item.day ?? '0000-00-00'} ${item.recorded} ${item.id}`,
  }
}

/** The review of the watch: of its film and day. A review with no day, or the film's only watch when it has no day either,
 * takes the film's latest review: nothing says it was of another time. */
const reviewOf = (
  reviews: readonly Review[],
  watch: readonly Fact[],
  only: boolean,
) => {
  const film = watch[0]!.film
  const days = new Set(watch.flatMap((fact) => fact.day ?? []))
  const ofFilm = reviews.filter((review) => review.film === film)
  return (
    ofFilm.findLast((review) => review.day !== null && days.has(review.day)) ??
    (only
      ? ofFilm.findLast((review) => review.day === null || days.size === 0)
      : undefined)
  )
}

/** Every watch of her Fatos, newest first. */
const watchesOf = (
  names: TitleNames,
  person: string,
  facts: readonly Fact[],
  reviews: readonly Review[],
) =>
  [...Map.groupBy(facts, (fact) => fact.film).values()]
    .flatMap((film) => {
      const watches = watchesOfFilm(film)
      return watches.map((watch, i) =>
        build(
          names,
          person,
          watch,
          i > 0,
          reviewOf(reviews, watch, watches.length === 1),
        ),
      )
    })
    .toSorted((a, b) => (a.key < b.key ? 1 : -1))

/** Whether her Trakt is connected now, when she has a Trakt watch. */
const traktConnected = (person: string) =>
  Effect.gen(function* () {
    const connection = yield* TraktAccess
    if (connection?.connected === undefined) return false
    const ask = connection.connected
    return yield* Effect.tryPromise(() => ask(person)).pipe(
      Effect.orElseSucceed(() => false),
    )
  })

/** Whether her Histórico shows on her Perfil (#1743). */
export const showsHistory = (person: string) =>
  readPersonBySlug(person).pipe(
    Effect.map((p) => p.profile.showHistory),
    Effect.orElseSucceed(() => false),
  )

/** Whether the viewer may see her Fato. */
const shownFact =
  (rule: Visibility, person: string, showHistory: boolean, self: boolean) =>
  (fact: Fact) =>
    self ||
    (showHistory &&
      rule.canSee({
        owner: person,
        visibility: fact.private ? 'private' : 'public',
        hidden: false,
      }))

/** A watch as the viewer reads it: whole for her; for anyone else without the Fonte's name, the Sessão and the Fatos folded
 * in, any of which can name a Sessão and so its Presentes. */
const readBy =
  (self: boolean) =>
  (item: HistoryItem): HistoryItem =>
    self
      ? item
      : {
          ...item,
          source: { kind: item.source.kind, name: '', session: null },
          facts: [],
        }

interface Keyed {
  readonly item: HistoryItem
  /** Its place in the cursor's order. */
  readonly key: string
}

/** What the viewer sees of what she saw, before the marks of a page. */
interface Seen {
  readonly rule: Visibility
  /** The viewer is she, as herself. */
  readonly self: boolean
  /** Every watch, newest first. */
  readonly built: readonly Built[]
  /** Whether the viewer sees her item of that target. */
  readonly sees: (visibility: 'public' | 'private', target: string) => boolean
  /** Whether her Histórico is open to the viewer. */
  readonly open: boolean
}

/** Every watch of her Histórico the viewer sees, newest first. */
interface Read {
  /** The viewer is she, as herself. */
  readonly self: boolean
  /** Whole: the Fonte's name, the Sessão and the Fatos still in. */
  readonly watches: readonly Keyed[]
  readonly seen: Seen
}

type Services = DataStore | Environment | Sqlite

/** A Letterboxd review row: the film, its day and the text. */
const reviewOfRow = (row: Record<string, unknown>) => ({
  film: String(row['film']),
  day: str(row['day']),
  text: String(row['text']),
})

/** Counts it. A Série de TV she only marked Episódios of has no watch in the Histórico, and is a série she saw. */
const countsOf = (person: string, { built, sees, open }: Seen) =>
  Effect.gen(function* () {
    const marked = open
      ? yield* (yield* Sqlite).read((db) => db.all(EPISODE_SHOWS_SQL, person))
      : []
    const films = built.filter(({ item }) => item.kind === 'film')
    const shows = built.filter(({ item }) => item.kind === 'show')
    return {
      films: new Set(films.map(({ item }) => item.film)).size,
      viewings: films.length,
      shows: new Set([
        ...marked
          .map((row) => String(row['show']))
          .filter((show) => sees('public', watchedTarget(person, show))),
        ...shows.map(({ item }) => item.film),
      ]).size,
    } satisfies SeenCounts
  })

/** What `viewer` may see of what she saw, in one read of her Fatos. A Perfil the viewer does not see is `not_found`, as on
 * the Perfil; she sees hers always. */
const readSeen = (
  person: string,
  viewer: Viewer,
  as?: ViewAs,
  known?: Visibility,
): Effect.Effect<Seen, EngineError | SqliteError, Services> =>
  Effect.gen(function* () {
    const rule = known ?? (yield* visibilityFor(viewer, as))
    const self = !rule.asFollower && rule.viewer === person
    if (!self && !rule.canSeeProfile(person))
      return yield* engineError(
        'not_found',
        `nenhum Perfil se chama '${person}'`,
      )
    const showHistory = self ? true : yield* showsHistory(person)
    const { rows, reviews, names } = yield* (yield* Sqlite).read((db) =>
      Effect.all({
        rows: db.all(FACTS_SQL, person),
        reviews: db.all(REVIEWS_SQL, person),
        names: db.titleNames,
      }),
    )
    const facts = rows
      .map(factOf)
      .filter(shownFact(rule, person, showHistory, self))
    const sees = (visibility: 'public' | 'private', target: string) =>
      self || rule.canSee({ owner: person, visibility, hidden: false, target })
    return {
      rule,
      self,
      sees,
      open: showHistory,
      built: watchesOf(names, person, facts, reviews.map(reviewOfRow)).filter(
        ({ item }) => sees(item.visibility, item.target),
      ),
    }
  })

/** Her Histórico as `viewer` may see it, each watch with whether he changes it and its Oculto. */
const readHistory = (
  person: string,
  viewer: Viewer,
  as?: ViewAs,
  known?: Visibility,
): Effect.Effect<Read, EngineError | SqliteError, Services> =>
  Effect.gen(function* () {
    const seen = yield* readSeen(person, viewer, as, known)
    const { rule, self, built } = seen
    const trakt =
      self && built.some(({ item }) => item.source.kind === 'trakt')
        ? yield* traktConnected(person)
        : false
    return {
      self,
      seen,
      watches: built.map(({ item, key }) => ({
        key,
        item: {
          ...item,
          editable: self && editableKind(item.source.kind, trakt),
          ...hiddenNotice(rule, item.target),
        },
      })),
    }
  })

/** Whether she changes a watch of this kind: the app's, a Sessão's ("só eu") and, with Trakt connected, Trakt's. */
const editableKind = (kind: HistoryItem['source']['kind'], trakt: boolean) =>
  kind === 'app' || kind === 'session' || (kind === 'trakt' && trakt)

/** A page of her Histórico that `viewer` may see. A Perfil the viewer does
 * not see is `not_found`, as on the Perfil; she sees hers always. */
export const history = (
  input: HistoryInput,
): Effect.Effect<HistoryPage, EngineError | SqliteError, Services> =>
  Effect.gen(function* () {
    const limit = input.limit ?? HISTORY_PAGE_SIZE
    if (!Number.isInteger(limit) || limit < 1 || limit > HISTORY_PAGE_MAX)
      return yield* engineError(
        'invalid_usage',
        `o tamanho da página vai de 1 a ${HISTORY_PAGE_MAX}: ${limit}`,
      )
    const read = yield* readHistory(input.person, input.viewer, input.as)
    const { self, seen } = read
    const watches = read.watches.filter(({ item }) =>
      keepsKind(item, input.kinds ?? {}),
    )
    const start =
      input.before === undefined
        ? 0
        : watches.findIndex(({ key }) => key < input.before!)
    const from = start < 0 ? watches.length : start
    const page = watches.slice(from, from + limit)
    return {
      items: page.map(({ item }) => readBy(self)(item)),
      total: watches.length,
      counts: yield* countsOf(input.person, seen),
      kinds: kindsHeld(read.watches.map(({ item }) => item)),
      next:
        from + limit < watches.length && page.length > 0
          ? page.at(-1)!.key
          : null,
    }
  })

/** What she saw, counted as `viewer` may see it. */
export const seenCounts = (
  input: Pick<HistoryInput, 'person' | 'viewer' | 'as'>,
) =>
  Effect.flatMap(readSeen(input.person, input.viewer, input.as), (seen) =>
    countsOf(input.person, seen),
  )

/** None of a Perfil the viewer does not see. */
const noneUnseen = <A, R>(
  read: Effect.Effect<readonly A[], EngineError | SqliteError, R>,
) =>
  read.pipe(
    Effect.catchIf(
      (error) => error._tag === 'EngineError' && error.code === 'not_found',
      () => Effect.succeed([] as readonly A[]),
    ),
  )

/** Every watch of her Histórico the viewer sees, as `history` gives them; none of a Perfil the viewer does not see. */
export const wholeHistory = (person: string, viewer: Viewer, as?: ViewAs) =>
  noneUnseen(
    Effect.map(readHistory(person, viewer, as), ({ self, watches }) =>
      watches.map(({ item }) => readBy(self)(item)),
    ),
  )

/** The same, whole: the Fonte's name, the Sessão and the Fatos still in, for a read that keeps them to itself (the Feed,
 * which tells a Sessão's watch by its Fatos and never shows them). */
/** Her watches with their Fatos, as `rule` (the viewer's, read once for all the Pessoas of a Feed) lets them through. */
export const historyWithFacts = (person: string, rule: Visibility) =>
  noneUnseen(
    Effect.map(
      readHistory(person, rule.viewer, undefined, rule),
      ({ watches }) => watches.map(({ item }) => item),
    ),
  )

/** The watch with `id`, or that was the Diário entry `id` (#1744). */
const findWatch = (watches: readonly Keyed[], id: string) =>
  watches.find(({ item }) => item.id === id || item.target === `diary:${id}`)
    ?.item

export interface HistoryWatchInput {
  /** Her slug. */
  readonly person: string
  readonly viewer: Viewer
  /** The watch's `id`, or the id of the Diário entry it was (#1744). */
  readonly id: string
}

/** One watch of her Histórico, as `history` lets the viewer see it; none there, or unseen, is `not_found`. */
export const historyWatch = (
  input: HistoryWatchInput,
): Effect.Effect<HistoryItem, EngineError | SqliteError, Services> =>
  Effect.gen(function* () {
    const { self, watches } = yield* readHistory(input.person, input.viewer)
    const found = findWatch(watches, input.id)
    if (found === undefined)
      return yield* engineError(
        'not_found',
        `nenhuma vez do Diário é '${input.id}'`,
      )
    return readBy(self)(found)
  })

/** Her watch with `id` (or that was the Diário entry `id`), as she sees
 * hers; `null` for none. For a change she makes to her own Histórico. */
export const ownWatch = (
  person: string,
  id: string,
): Effect.Effect<HistoryItem | null, EngineError | SqliteError, Services> =>
  Effect.map(
    readHistory(person, person),
    ({ watches }) => findWatch(watches, id) ?? null,
  )

/** Her watches that were Diário entries (#1744), by their `diary:` target, as the visibility rule sees them, whoever looks,
 * by the rule `history` follows: public while her Histórico shows on her Perfil and the watch is no "só eu" one. */
export const diaryWatchItems = (
  person: string,
): Effect.Effect<
  ReadonlyMap<string, SocialItem>,
  EngineError | SqliteError,
  Services
> =>
  Effect.gen(function* () {
    const { watches } = yield* readHistory(person, person)
    const shown = yield* showsHistory(person)
    return new Map(
      watches
        .filter(({ item }) => item.target.startsWith('diary:'))
        .map(({ item }): [string, SocialItem] => [
          item.target,
          {
            owner: person,
            visibility:
              shown && item.visibility === 'public' ? 'public' : 'private',
            hidden: false,
          },
        ]),
    )
  })
