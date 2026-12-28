import { attendeesOf, filmOf } from './session-selection'
import {
  exportFilmList,
  exportRatings,
  previewImport,
  importAnimeFile,
  type ImportItem,
  type Engine,
  type ExportFormat,
  type ExportResult,
  type FilmListExport,
  type Outcome,
  confirmQueueItem,
  discardQueueItem,
  reopenQueueItem,
  exportSource,
  forgetService,
  importImdb,
  importLetterboxd,
  importMappedCsv,
  importNetflix,
  importLetterboxdRss,
  importSimkl,
  importTrakt,
  importTvTime,
  listsOf,
  sendAllToTrakt,
  readPeople,
  personImports,
  removeImport,
  reprocessLetterboxd,
  syncTrakt,
  viewQueueDetailed,
  type Author,
  type CsvPreview,
  type ErrorOutput,
  type PersonImports,
  type DetailedQueueItem,
  type QueueItem,
  type RatingChange,
  type TasteChange,
  guestImportAuthor,
  joinSession,
  redoForGuest,
  exportMyData,
  type MyData,
  addReaction,
  isOpen,
  readSession,
  recordedFeedback,
  requestToday,
  sessionGuests,
} from '@filmes/engine'
import {
  exportPath,
  importsPath,
  QUEUE_PATH,
  guestImportPath,
  type GuestImportForm,
  type GuestImportNotice,
  type GuestImportRefusal,
  type JoinRefusal,
  sessionLinkHome,
  sessionLinkPath,
  sessionLinkSearch,
  MY_DATA_PAGE,
  NOT_SEEN,
  quickReactionHome,
  quickReactionTastePath,
  feedbackPath,
  sessionPath,
} from '#/content/paths'
import {
  currentOwner,
  currentRightsHolder,
  type Owner,
  authFromEnvironment,
} from './owners'
import {
  appEngine,
  logEngineError,
  appLinkEngine,
  syncServicesSoon,
} from './engine'
import { peopleDirectory } from './people-directory'
import type { RateCommand, MutationFields } from '#/content/form-fields'
import type { QueueActionCommand } from '#/content/import-actions'
import {
  type Mutation,
  type Result,
  authorize,
  actingIdentity,
  identity,
  isResult,
  destination,
  failureOf,
  rejected,
} from './form-post'
import {
  changesParam,
  isImportForm,
  type ChangedRating,
  type ImportNotice,
  type ImportRefusal,
  type QueueNotice,
  type QueueRefusal,
  TRAKT_PATH as PAGE,
  TRAKT_CONNECT as CONNECT,
  TRAKT_DISCONNECT as DISCONNECT,
} from '#/content/gallery-search'
import {
  MAX_UPLOAD_BYTES,
  parseImport,
  parseQueue,
  type ImportAction,
  type ImportRun,
  type QueueAction,
  type CsvPreviewAnswer,
  type CsvPreviewRequest,
} from '#/content/import-form'
import { queueFrom } from '#/content/catalog-search'
import {
  ownerAuthor,
  filmCardOf,
  myRatingsOf,
  rateAction,
  ratingQueuePage,
  ratingsFromEngine,
} from './people'
import type { GuestJoinCommand } from '#/content/session-link'
import { fromThisSite, serverEnv, requestAccount } from './server-env'
import {
  resolveSessionLink,
  type LinkPerson,
  cardsById,
  quickReactionKey,
  quickReactionSigned,
  signedSessionLinkPath,
} from './session-link'
import { serviceOff } from './connected-service'
import { simklLink } from './service-pages'
import { CALLBACK, Trakt, traktOptions } from './trakt'
import type { QuickReactionCommand } from '#/content/session-mutations'

// The browser's side of Trakt (#295): the `/trakt` page, its connect and disconnect, and whether a Pessoa's import
// page offers it (#269). The Pessoa is the logged-in account's own (#497).

async function browserTrakt(request: Request) {
  const options = traktOptions(serverEnv())
  if (!options) return null
  const auth = authFromEnvironment()
  if (!auth.google) return null
  const session = auth.verifiedSession(request)
  const person = session && (await auth.current(request))
  return {
    trakt: new Trakt(options),
    identity:
      person && session ? { ...person, sessionHash: session.hash } : null,
  }
}

export async function traktPage(request: Request) {
  // Turned off (#4193), there is no such page.
  if (serviceOff('trakt')) return { status: 'off' } as const
  const browser = await browserTrakt(request)
  if (!browser) return { status: 'unavailable' } as const
  if (!browser.identity) return { status: 'login' } as const
  return {
    status: browser.trakt.connected(browser.identity)
      ? 'connected'
      : 'disconnected',
    name: browser.identity.name,
  } as const
}

export async function handleTraktRequest(request: Request) {
  const { pathname } = new URL(request.url)
  if (pathname !== CONNECT && pathname !== CALLBACK && pathname !== DISCONNECT)
    return null
  // Turned off (#4193), these are no addresses of the site.
  if (serviceOff('trakt')) return null
  const browser = await browserTrakt(request)
  if (!browser) return back(PAGE)
  const { trakt, identity } = browser
  const answer = await trakt.handle(request, identity, async () => {
    // What came from it stays: this only ends what the sync keeps of the
    // account.
    const outcome = await appEngine().run(
      forgetService({ person: identity!.person, service: 'trakt' }),
    )
    if (outcome.exitCode !== 0) logEngineError(outcome)
    return true
  })
  if (
    identity &&
    pathname === CALLBACK &&
    answer.headers.get('Location') === PAGE
  )
    syncServicesSoon([identity.person], 'session')
  return answer
}

/** What a Pessoa's import page needs of Trakt (#269): whether the server
 * reads Trakt at all (a client id), and whether she connected her account
 * (which only she can do, at `/trakt`). */
export async function traktLink(
  slug: string,
  variables: NodeJS.ProcessEnv = process.env,
): Promise<{ available: boolean; connected: boolean; off?: true }> {
  const env = serverEnv(variables)
  if (serviceOff('trakt', env))
    return { available: false, connected: false, off: true }
  if (!env.FILMES_TRAKT_CLIENT_ID) return { available: false, connected: false }
  const options = traktOptions(env)
  const found = options && (await peopleDirectory(appEngine()).bySlug(slug))
  return {
    available: true,
    connected: Boolean(options && found && new Trakt(options).connected(found)),
  }
}

// Export (map #72, W6; #286): a Pessoa's Notas as the IMDb ratings CSV, the
// file the MovieLens and Simkl imports take, or as the CSVs Letterboxd
// imports: her diary, her watchlist and each of her Listas (#1301). The
// engine writes the file (`exportRatings`, `exportFilmList`); this hands it
// to the browser as a download, from her Importar e exportar page. Server
// only.

/** What the download needs from the engine. */
interface Exporter {
  /** The file of the Pessoa with this slug, in `format`. */
  file(person: string, format: ExportFormat): Promise<Outcome<ExportResult>>
  /** The Lista `id` in Letterboxd's list CSV, as `viewer` may see it. */
  list(id: string, viewer: string): Promise<Outcome<FilmListExport>>
}

function exporterFromEngine(engine: Engine): Exporter {
  return {
    file: (person, format) => engine.run(exportRatings(person, format)),
    list: (id, viewer) => engine.run(exportFilmList({ id, viewer })),
  }
}

/** The file's name on the Dono's disk. */
const csvFileName = (person: string, format: ExportFormat) =>
  `filmes-${person.replace(/[^\w-]/g, '_')}-${format}.csv`

/** A Lista's file name: its title, made safe, and its id. */
const listFileName = (title: string, id: string) => {
  const name = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return `filmes-lista-${name || id}.csv`
}

const back = (location: string) =>
  new Response(null, {
    status: 303,
    headers: { Location: location, 'Cache-Control': 'private, no-store' },
  })

/** No Pessoa to go back to: Pessoas says the download found no one. */
const gone = () => back('/pessoas?erro=baixar')

/** `GET /exportar/<format>.csv?pessoa=<slug>`: the file, as the engine wrote it,
 * byte for byte. Only a Dono gets it (the page gate does not cover this
 * route). A Pessoa that is gone goes back to Pessoas; any other failure, to
 * her page, which says the file did not come. */
async function csvDownload(
  request: Request,
  owner: Owner | null,
  exporter: Exporter,
  format: ExportFormat,
): Promise<Response> {
  if (!owner)
    return new Response(null, {
      status: 303,
      headers: { Location: '/entrar', 'Cache-Control': 'no-store' },
    })
  const person = new URL(request.url).searchParams.get('pessoa')?.trim()
  if (!person) return gone()
  const file = await exporter.file(person, format)
  if (file.exitCode !== 0) {
    if (file.output.error.code === 'unknown_person') return gone()
    logEngineError(file)
    // Her page; the Dono's own goes on to Meu gosto with the query.
    return back(`/pessoas/${encodeURIComponent(person)}?erro=exportar`)
  }
  return attachment(
    file.output.content,
    csvFileName(file.output.person, format),
  )
}

/** The CSV as a download named `name`. */
const attachment = (content: string, name: string) =>
  new Response(content, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${name}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })

/** `GET /exportar/letterboxd-lista.csv?lista=<id>`: one of her Listas in
 * Letterboxd's list CSV (#1301), as the logged-in Dono may see it. A Lista
 * she may not see goes back to her Listas; any other failure, to her
 * Levar daqui page (#1421), which says the file did not come. */
async function listCsvDownload(
  request: Request,
  owner: Owner | null,
  exporter: Exporter,
): Promise<Response> {
  if (!owner)
    return new Response(null, {
      status: 303,
      headers: { Location: '/entrar', 'Cache-Control': 'no-store' },
    })
  const id = new URL(request.url).searchParams.get('lista')?.trim()
  if (!id) return back('/listas')
  const file = await exporter.list(id, owner.person)
  if (file.exitCode !== 0) {
    if (file.output.error.code === 'not_found') return back('/listas')
    logEngineError(file)
    return back(`${exportPath(owner.person, true)}?erro=exportar`)
  }
  return attachment(
    file.output.content,
    listFileName(file.output.title, file.output.id),
  )
}

/** The app's download: the logged-in Dono, the process's engine. */
export const serveCsvDownload = async (
  request: Request,
  format: ExportFormat,
) =>
  csvDownload(
    request,
    await currentOwner(request),
    exporterFromEngine(appEngine()),
    format,
  )

/** The app's Lista download. */
export const serveListCsvDownload = async (request: Request) =>
  listCsvDownload(
    request,
    await currentOwner(request),
    exporterFromEngine(appEngine()),
  )

// Imports (map #72, W5): a Pessoa's Letterboxd and Trakt exports, her IMDb ratings CSV (#285), her Simkl backup
// (#299), her TV Time backup (#300), her Netflix viewing history (#644), her Letterboxd RSS, and the resolution queue
// the Letterboxd, TV Time and Netflix imports share. The pages read through `Imports`; a Pessoa's forms post to
// `/importar/<slug>/acao` and the queue's to `/fila/acao`, which run as the logged-in Dono (the commit's author) and
// go back with what happened. Server only.

/** Whoever is logged in, as the login reads her (`identity`). */
type LoggedIn = Awaited<ReturnType<typeof identity>>['owner']

/** A TMDB suggestion for a queued film, as the page shows it. */
export type QueueSuggestion = {
  tmdb: string
  title: string
  originalTitle: string | null
  year: number | null
  /** The TMDB film's page: confirming with it records the film. */
  link: string
  poster: string | null
  /** TMDB's synopsis in Portuguese or English, for telling twins apart;
   * null when it is only in another language (#274). */
  overview: string | null
  /** What else tells twins apart (#274): the directors, the runtime, the
   * production countries (ISO 3166-1) and, when it is not Portuguese,
   * the original language (ISO 639-1). */
  directors: string[]
  runtime: number | null
  countries: string[]
  language: string | null
}

/** The languages a synopsis may show in: the page's, and English. */
const READABLE = new Set(['pt', 'en'])

/** The synopsis the page can show: TMDB's pt-BR one, else the search's
 * when the film's language is one she reads (the search falls back to the
 * original's, "Ein Segler verliert…"). */
const overviewOf = (
  search: string | null,
  details: DetailedQueueItem['candidates'][number]['details'],
) => {
  if (details?.overviewPt) return details.overviewPt
  if (details?.language && !READABLE.has(details.language)) return null
  return search
}

export type QueueEntry = Omit<QueueItem, 'candidates' | 'people'> & {
  people: string[]
  candidates: QueueSuggestion[]
}

/** The queue, with the names of the Pessoas who have each film. */
export type QueuePage = {
  items: QueueEntry[]
  names: Record<string, string>
  /** TMDB's notice, when a suggestion came from it. */
  attributions: { source: string; text: string }[]
}

const textOr = (value: unknown, fallback: string | null) =>
  typeof value === 'string' && value !== '' ? value : fallback

const entryOf = (item: DetailedQueueItem): QueueEntry => ({
  ...item,
  people: [...item.people],
  candidates: item.candidates.map((c) => {
    const title = textOr(c.title, null) ?? textOr(c.originalTitle, '') ?? ''
    const original = textOr(c.originalTitle, null)
    return {
      tmdb: String(c.tmdb),
      title,
      originalTitle: original === title ? null : original,
      year: c.year,
      link: c.link,
      poster: c.poster,
      overview: overviewOf(c.overview, c.details),
      directors: [...(c.details?.directors ?? [])],
      runtime: c.details?.runtime ?? null,
      countries: [...(c.details?.countries ?? [])],
      language:
        c.details?.language && c.details.language !== 'pt'
          ? c.details.language
          : null,
    }
  }),
})

/** What an import or a removal did, for the page's notice. */
export type ImportDone = {
  notice: ImportNotice
  adult?: number
  unresolvedShows?: number
  unresolvedEpisodes?: number
  matched?: number
  unmatched?: string[]
  queue?: readonly ImportItem[]
  /** Fatos that came in (or went, for a removal). */
  facts: number
  /** What her Notas list sees (#274): films with a first Nota, films seen
   * for the first time (without a Nota), films whose Nota in force
   * changed, the first few of them by name, and films that kept theirs. */
  ratings?: number
  seen?: number
  changed?: number
  changes?: readonly ChangedRating[]
  repeated?: number
  /** Films that came into her watchlist. */
  watchlist?: number
  /** Trakt, IMDb, Simkl or TV Time films the Catalog could not resolve. */
  outside?: number
  /** Trakt (#514) and TV Time (#517): Séries de TV with a new Nota or on
   * the watchlist, and episodes new in her history, apart from the films. */
  shows?: number
  episodes?: number
  /** Trakt by the API (#515): a list of her shows did not answer. */
  showsMissing?: boolean
  /** Netflix: the series episodes the file left out (#644). */
  series?: number
  /** Enviar tudo ao Trakt (#1301): what it did is no notice but a
   * refusal of the Trakt slip (a refused grant, a send that failed). */
  refusal?: ImportRefusal
}

export type QueueDone = {
  notice: QueueNotice
  /** The film decided on: its queue id, to take it back, and its name. */
  item?: { id: string; title: string }
  /** Reprocessing: films that left the queue, films still there. */
  resolved?: number
  left?: number
}

/** What the screens and the actions need from the engine. */
export interface Imports {
  page(person: string): Promise<Outcome<PersonImports>>
  queue(): Promise<Outcome<QueuePage>>
  run(
    person: string,
    action: ImportRun,
    author: Author,
  ): Promise<Outcome<ImportDone>>
  decide(action: QueueAction, author: Author): Promise<Outcome<QueueDone>>
  /** A mapped CSV's first rows resolved, nothing written (#645). */
  preview(request: CsvPreviewRequest): Promise<Outcome<CsvPreview>>
}

const map = async <A, B>(
  outcome: Promise<Outcome<A>>,
  f: (a: A) => B,
): Promise<Outcome<B>> => {
  const done = await outcome
  return done.exitCode === 0 ? { exitCode: 0, output: f(done.output) } : done
}

const sum = (counts: Readonly<Record<string, number>>) =>
  Object.values(counts).reduce((a, b) => a + b, 0)

/** How many changed Notas the notice names; the rest it counts. */
const NAMED_CHANGES = 3

/** "Maré Baixa (2015)": a film as the notices name it. */
const filmTitle = (change: RatingChange) => {
  const name = change.title ?? change.film
  return change.year === null ? name : `${name} (${change.year})`
}

/** What an import did: its new Fatos, and what her Notas list sees. */
const counted = (
  newFacts: Readonly<Record<string, number>>,
  changes: TasteChange,
) => ({
  facts: sum(newFacts),
  ratings: changes.newRatings,
  seen: changes.newSeen,
  changed: changes.changedRatings.length,
  changes: changes.changedRatings.slice(0, NAMED_CHANGES).map((change) => ({
    title: filmTitle(change),
    from: Math.round(change.from * 2),
    to: Math.round(change.to * 2),
  })),
  repeated: changes.repeatedRatings,
  watchlist: newFacts.watchlist ?? 0,
})

type Run = Engine['run']

/** The queue with the Pessoas' names, from the engine's queue and list. */
async function queueOf(run: Run): Promise<Outcome<QueuePage>> {
  const people = await run(readPeople)
  if (people.exitCode !== 0) return people
  return map(run(viewQueueDetailed), (queue) => ({
    items: queue.items.map(entryOf),
    attributions: queue.attributions.map(({ source, text }) => ({
      source,
      text,
    })),
    names: Object.fromEntries(
      people.output.map(({ slug, name }) => [slug, name]),
    ),
  }))
}

/** What a file import did: its notice, or `repetido` for a file she had
 * sent already, and its counts. */
const filed = (
  notice: ImportNotice,
  r: {
    matched?: number
    resolved?: Readonly<Record<string, number>>
    outsideCatalog?: readonly { film: string; title: string | null }[]
    unresolved?: readonly {
      name: string | null
      imdb: string | null
      tmdb: string | null
    }[]
    queue?: readonly ImportItem[]
    newFile: boolean
    newFacts: Readonly<Record<string, number>>
    changes: TasteChange
  },
): ImportDone => ({
  ...(r.matched !== undefined
    ? { matched: r.matched }
    : r.resolved && { matched: sum(r.resolved) }),
  ...(r.outsideCatalog && {
    unmatched: r.outsideCatalog.map((item) => item.title ?? item.film),
  }),
  ...(r.unresolved && {
    unmatched: r.unresolved.map(
      (item) => item.name ?? item.imdb ?? item.tmdb ?? 'Sem título',
    ),
  }),
  ...(r.queue && { queue: r.queue }),
  notice: r.newFile ? notice : 'repetido',
  ...counted(r.newFacts, r.changes),
})

/** Finder previews and applies through the same readers as the web forms. */
export function finderFile(
  engine: Engine,
  person: string,
  action: ImportRun,
  author: Author,
  preview: boolean,
) {
  const run: Run = preview
    ? (effect) => engine.run(previewImport(effect))
    : engine.run
  return runImport(run, person, action, author, true)
}

function runImport(
  run: Run,
  person: string,
  action: ImportRun,
  author: Author,
  reportFile = false,
): Promise<Outcome<ImportDone>> {
  switch (action.kind) {
    case 'letterboxd':
      return map(
        run(
          importLetterboxd({ person, ...upload(action), reportFile, author }),
        ),
        (r) => filed('letterboxd', r),
      )
    case 'rss':
      return map(
        run(importLetterboxdRss({ person, user: action.user, author })),
        (r) => filed('rss', r),
      )
    case 'trakt':
      return map(
        run(importTrakt({ person, ...upload(action), reportFile, author })),
        (r) => ({
          ...filed('trakt', r),
          outside: r.unresolved.length,
          shows: sum(r.newShowFacts),
          episodes: r.episodes.new,
          unresolvedShows: r.shows.unresolved.length,
          unresolvedEpisodes: r.episodes.unresolved.length,
        }),
      )
    case 'imdb':
      return map(
        run(importImdb({ person, ...upload(action), reportFile, author })),
        (r) => ({
          ...filed('imdb', r),
          outside: r.outsideCatalog.length,
        }),
      )
    case 'simkl':
      return map(
        run(importSimkl({ person, ...upload(action), reportFile, author })),
        (r) => ({
          ...filed('simkl', r),
          outside: r.unresolved.length,
          shows: r.shows,
          episodes: r.episodes,
          unresolvedShows: r.outside,
          unresolvedEpisodes: r.unresolvedEpisodes,
          adult: r.adult,
        }),
      )
    case 'trakt-sync':
      return map(
        run(syncTrakt({ person, user: action.user ?? undefined, author })),
        (r): ImportDone => ({
          // Trakt refused her grant: read by her username instead.
          notice: r.revoked === true ? 'reconectar' : 'sincronizado',
          ...counted(r.newFacts, r.changes),
          outside: r.unresolved.length,
          shows: sum(r.newShowFacts),
          episodes: r.episodes.new,
          ...(r.showsMissing === true && { showsMissing: true }),
        }),
      )
    case 'tvtime':
      return map(
        run(importTvTime({ person, ...upload(action), reportFile, author })),
        (r) => ({
          ...filed('tvtime', r),
          outside: r.outsideCatalog.length,
          shows: r.newShowFacts.watchlist,
          episodes: r.episodes.new,
          unresolvedShows: r.shows.unresolved.length,
          unresolvedEpisodes: r.episodes.unresolved.length,
        }),
      )
    case 'netflix':
      return map(
        run(importNetflix({ person, ...upload(action), reportFile, author })),
        (r) => ({ ...filed('netflix', r), series: r.series }),
      )
    case 'csv':
      return map(
        run(
          importMappedCsv({
            person,
            ...upload(action),
            reportFile,
            mapping: action.mapping,
            author,
          }),
        ),
        (r): ImportDone =>
          r.dryRun
            ? { notice: 'csv', facts: 0 }
            : { ...filed('csv', r), outside: r.outsideCatalog.length },
      )
    case 'trakt-send':
      return map(run(sendAllToTrakt({ person })), (r): ImportDone => ({
        notice: 'enviado',
        facts: 0,
        seen: r.history,
        ratings: r.ratings,
        outside: r.unknown,
        ...(r.revoked === true
          ? { refusal: 'trakt-recusou' as const }
          : r.failed === true && { refusal: 'trakt-envio' as const }),
      }))
    case 'remove':
      return map(
        run(removeImport({ file: action.file, person, author })),
        (r): ImportDone => ({
          notice: 'removido',
          facts: sum(r.removedFacts),
        }),
      )
  }
}

const upload = ({
  original,
  content,
}: {
  original: string
  content: Uint8Array
}) => ({
  original,
  content,
})

/** "Vento Norte (2020)": a queued film as the notices name it. */
const itemTitle = (name: string, year: number | null) =>
  year === null ? name : `${name} (${year})`

/** The Dono's decision on the queue, as `author`. */
function runDecision(
  run: Run,
  action: QueueAction,
  author: Author,
): Promise<Outcome<QueueDone>> {
  switch (action.kind) {
    case 'confirm':
      return map(
        run(confirmQueueItem({ id: action.id, film: action.film, author })),
        (r): QueueDone => ({
          notice: r.new ? 'confirmado' : 'igual',
          item: { id: action.id, title: itemTitle(r.name, r.year) },
        }),
      )
    case 'discard':
      return map(
        run(discardQueueItem({ id: action.id, reason: action.reason, author })),
        (r): QueueDone => ({
          notice: r.new ? 'descartado' : 'igual',
          item: { id: action.id, title: itemTitle(r.name, r.year) },
        }),
      )
    case 'reopen':
      return map(
        run(reopenQueueItem({ id: action.id, author })),
        (r): QueueDone => ({
          notice: 'reaberto',
          item: { id: action.id, title: itemTitle(r.name, r.year) },
        }),
      )
    case 'reprocess':
      return map(run(reprocessLetterboxd({ author })), (r): QueueDone => ({
        notice: 'reprocessado',
        resolved: r.resolved.length + r.discarded.length,
        left: r.queue.length,
      }))
  }
}

function importsFromEngine(engine: Engine): Imports {
  const run = engine.run
  return {
    page: (person) => run(personImports(person)),
    queue: () => queueOf(run),
    run: (person, action, author) => runImport(run, person, action, author),
    decide: (action, author) => runDecision(run, action, author),
    preview: ({ person, original, text, mapping }) =>
      map(
        run(
          importMappedCsv({
            person,
            original,
            content: new TextEncoder().encode(text),
            mapping,
            // A dry run commits nothing: no one signs it.
            author: { name: '', email: '' },
            dryRun: true,
          }),
        ),
        (r) => r.preview,
      ),
  }
}

/** The preview the mapper shows, or the engine's reason in its words: a
 * column the file lacks, a Nota off its scale (#645). */
async function csvPreview(
  request: CsvPreviewRequest,
  imports: Imports,
): Promise<CsvPreviewAnswer> {
  const done = await imports.preview(request)
  if (done.exitCode === 0) return { ok: true, preview: done.output }
  const { code, message } = done.output.error
  if (code === 'invalid_file' || code === 'invalid_usage')
    return { ok: false, message }
  logEngineError(done)
  return { ok: false, message: 'Não deu para ler o CSV agora.' }
}

/** What a page shows, or null (logged) when the engine cannot run here. */
async function shown<A>(outcome: Promise<Outcome<A>>): Promise<A | null> {
  const done = await outcome
  if (done.exitCode === 0) return done.output
  logEngineError(done)
  return null
}

/** What a Pessoa's import page shows to `viewer` (the logged-in Dono's slug),
 * with whether it is her own page (no consent box there: she answers for
 * herself); `'unknown'` when no Pessoa has that slug. */
async function importsPage(
  person: string,
  viewer: string,
  imports: Imports,
): Promise<(PersonImports & { own: boolean }) | 'unknown' | null> {
  const page = await imports.page(person)
  if (page.exitCode !== 0 && page.output.error.code === 'unknown_person')
    return 'unknown'
  const shownPage = await shown(Promise.resolve(page))
  return shownPage && { ...shownPage, own: shownPage.person === viewer }
}

/** The upload once its service is known by what the file holds; null when
 * it is none of Letterboxd's, Trakt's, IMDb's, Simkl's, TV Time's or
 * Netflix's. */
function runOf(action: ImportAction): ImportRun | null {
  if (action.kind !== 'upload') return action
  const source = exportSource(action.content)
  return source && { ...action, kind: source }
}

/** What the resolution queue (`QUEUE_PATH`) shows. */
const queuePage = (imports: Imports) => shown(imports.queue())

/** Why her Trakt could not be read (#269), by the engine's reason. */
const TRAKT_REFUSALS: Partial<Record<string, ImportRefusal>> = {
  trakt_user_missing: 'trakt-usuario',
  trakt_private: 'trakt-privado',
  trakt_not_linked: 'trakt-sem',
  trakt_off: 'trakt-off',
}

function importRefusal(
  outcome: { output: ErrorOutput },
  kind?: ImportRun['kind'],
): ImportRefusal {
  if (kind === 'trakt-sync' || kind === 'trakt-send') {
    const { code, reason } = outcome.output.error
    const refusal = reason === undefined ? undefined : TRAKT_REFUSALS[reason]
    if (refusal) return refusal
    if (code === 'source_unavailable') return 'trakt-fonte'
  }
  switch (outcome.output.error.code) {
    case 'invalid_file':
    case 'missing_file':
      return 'arquivo'
    case 'invalid_usage':
      return 'pedido'
    case 'missing_rss':
      return 'rss'
    case 'source_unavailable':
      return 'fonte'
    case 'unknown_import':
    case 'ambiguous_import':
      return 'item'
    case 'quota_exceeded':
      return 'limite-imports'
    default:
      logEngineError(outcome)
      return failureOf(outcome)
  }
}

function queueRefusal(outcome: { output: ErrorOutput }): QueueRefusal {
  switch (outcome.output.error.code) {
    case 'invalid_usage':
      return 'filme'
    case 'film_without_imdb':
      return 'sem-imdb'
    case 'item_not_queued':
      return 'item'
    default:
      logEngineError(outcome)
      return failureOf(outcome)
  }
}

const query = (fields: Record<string, string | number | undefined>) => {
  const params = new URLSearchParams()
  for (const [name, value] of Object.entries(fields))
    if (value !== undefined) params.set(name, String(value))
  return `?${params.toString()}`
}

/** `POST /importar/<slug>/acao`: a Letterboxd, Trakt, Simkl or TV Time ZIP,
 * the IMDb or Netflix CSV or the Simkl JSON (multipart, told apart by what it holds), the RSS (only with the Pessoa's consent,
 * which the engine does not ask; on her own page the Dono answers for
 * herself), or removing an import; as the logged-in Dono, who signs the
 * commit. */
export async function importAction(
  request: Mutation,
  person: string,
  owner: LoggedIn,
  imports: Imports,
  origin: string | undefined,
): Promise<Result> {
  const signer = authorize(request, owner, origin)
  if (isResult(signer)) return signer
  const self = person === signer.person
  let page = importsPath(person, self)
  // The form that was sent, so the page shows its refusal under it.
  const sent = request.search.get('de')
  const from = isImportForm(sent) ? sent : undefined
  const refused = (erro: ImportRefusal) =>
    destination(`${page}${query({ erro, de: from })}`)
  if (Number(request.headers.get('content-length')) > MAX_UPLOAD_BYTES)
    return refused('grande')
  const action = await parseImport(request.fields, self)
  if (typeof action === 'string') return refused(action)
  // "Enviar tudo ao Trakt" lives on Levar daqui, and comes back there
  // (#1421).
  if (action.kind === 'trakt-send') page = exportPath(person, self)
  const run = runOf(action)
  if (run === null) return refused('origem')
  const outcome = await imports.run(person, run, ownerAuthor(signer))
  if (outcome.exitCode !== 0) {
    if (outcome.output.error.code === 'unknown_person')
      return destination('/pessoas?erro=pessoa')
    return refused(importRefusal(outcome, run.kind))
  }
  const done = outcome.output
  if (done.refusal) return refused(done.refusal)
  return destination(
    `${page}${query({
      feito: done.notice,
      // One count per thing the notice says (#932): the Fatos only tell
      // a removal that took something from one that took nothing.
      novos: done.notice === 'removido' ? done.facts : undefined,
      notas: done.ratings,
      vistos: done.seen,
      mudaram: done.changed || undefined,
      mudou: changesParam(done.changes),
      iguais: done.repeated || undefined,
      lista: done.watchlist || undefined,
      fora: done.outside,
      series: done.shows || undefined,
      adultospulados: done.adult || undefined,
      seriespendentes:
        run.kind === 'simkl' ? done.unresolvedShows || undefined : undefined,
      episodiospendentes:
        run.kind === 'simkl' ? done.unresolvedEpisodes || undefined : undefined,
      episodios: done.episodes || undefined,
      semseries: done.showsMissing ? 1 : undefined,
      seriesfora: done.series || undefined,
    })}`,
  )
}

/** `POST /fila/acao`: confirm or discard a queued film, or ask TMDB again;
 * as the logged-in Dono. */
async function queueAction(
  request: QueueActionCommand,
  owner: LoggedIn,
  imports: Imports,
  origin: string | undefined,
): Promise<Result> {
  const signer = authorize(request, owner, origin)
  if (isResult(signer)) return signer
  const form = request.data
  // Whose import sent her to the queue: it stays across her decisions.
  const de = queueFrom(form.from)
  const action = parseQueue(form)
  if (!action)
    return destination(`${QUEUE_PATH}${query({ erro: 'pedido', de })}`)
  const outcome = await imports.decide(action, ownerAuthor(signer))
  if (outcome.exitCode !== 0)
    return destination(
      `${QUEUE_PATH}${query({ erro: queueRefusal(outcome), de })}`,
    )
  const { notice, resolved, left, item } = outcome.output
  return destination(
    `${QUEUE_PATH}${query({
      feito: notice,
      resolvidos: resolved,
      restam: left,
      item: item?.id,
      titulo: item?.title,
      de,
    })}`,
  )
}

// --- the app's -----------------------------------------------------------------

const appImports = () => importsFromEngine(appEngine())

/** Her Listas, each one's Letterboxd CSV on her own page (#1301); none
 * when they cannot be read. */
const exportLists = async (person: string) => {
  const outcome = await appEngine().run(
    listsOf({ handle: person, viewer: person }),
  )
  return outcome.exitCode === 0
    ? outcome.output.lists.map(({ id, title, items }) => ({
        id,
        title,
        films: items.length,
      }))
    : []
}

/** The page with what it needs of Trakt (#269): whether the server reads
 * it, and whether she connected hers; on her own page, her Listas to take
 * away. */
export const appImportsPage = async (person: string, viewer: Owner) => {
  const page = await importsPage(person, viewer.person, appImports())
  return page && page !== 'unknown'
    ? {
        ...page,
        // Her Trakt and her files take her own sign-in (#3677).
        traktLink: viewer.borrowed
          ? { available: false, connected: false }
          : await traktLink(page.person),
        ...(page.own &&
          !viewer.borrowed && {
            lists: await exportLists(page.person),
            simklLink: await simklLink(page.person),
          }),
      }
    : page
}

export const appQueuePage = () => queuePage(appImports())

export const appCsvPreview = (request: CsvPreviewRequest) =>
  csvPreview(request, appImports())

/** The web form and the device readers keep the same counts and never
 * send back a title, a filename, a comment or a parser diagnostic. */
export async function animeList(
  engine: Engine,
  person: string,
  author: Author,
  content: Uint8Array,
  preview: boolean,
  scale?: unknown,
) {
  const operation = importAnimeFile({ person, author, content, scale })
  const done = await engine.run(preview ? previewImport(operation) : operation)
  if (done.exitCode !== 0) {
    const { code, message, reason } = done.output.error
    if (code === 'invalid_file' && reason?.startsWith('anime_'))
      return { error: reason, message } as const
    logEngineError(done)
    return {
      error: 'invalid_file',
      message: 'Não foi possível ler a lista agora.',
    } as const
  }
  const { service, ...counts } = done.output
  return { source: service, ...counts } as const
}

export async function serveAnimeList(request: Mutation, person: string) {
  const { owner, origin } = await actingIdentity(request.http)
  const signer = authorize(request, owner, origin)
  if (isResult(signer))
    return {
      error: 'forbidden',
      message: 'Entre de novo para importar.',
    } as const
  const file = request.fields.get('arquivo')
  if (!file || typeof file === 'string' || file.size > MAX_UPLOAD_BYTES)
    return {
      error: 'invalid_file',
      message: 'Escolha um arquivo de até 20 MB.',
    } as const
  return animeList(
    appEngine(),
    person,
    ownerAuthor(signer),
    new Uint8Array(await file.arrayBuffer()),
    request.fields.get('confirmar') !== 'sim',
    request.fields.get('escala'),
  )
}

export const serveImportAction = async (request: Mutation, person: string) => {
  const { owner, origin } = await actingIdentity(request.http)
  return importAction(request, person, owner, appImports(), origin)
}

export const serveQueueAction = async (request: QueueActionCommand) => {
  const { owner, origin } = await actingIdentity(request.http)
  return queueAction(request, owner, appImports(), origin)
}

// The rating screen (#144), the Import's twin for a Dono with no Letterboxd nor Trakt: here, since `engine.ts` is at
// fallow's coupling limit.

const appRatings = () => ratingsFromEngine(appEngine())

/** The Fila de Notas for the app, of the logged-in Dono. */
export const appRatingQueue = (owner: { person: string }) =>
  ratingQueuePage(owner, appRatings())

/** One film's card for the rating screen, for the logged-in Dono. */
export const appFilmCard = (film: string, owner: { person: string }) =>
  filmCardOf(film, owner, appRatings())

/** The logged-in Dono's Notas of some films, for the rating screen. */
export const appRatingsOf = (
  films: readonly string[],
  owner: { person: string },
) => myRatingsOf(films, owner, appRatings())

/** Pronto's route for the app: the logged-in Dono, the process's engine. */
export const serveRate = async (request: RateCommand) => {
  const { owner, origin } = await actingIdentity(request.http)
  return rateAction(request, owner, appRatings(), origin)
}

// A guest on the Link da Sessão becomes a Pessoa (#399). Two posts, both from the link's pages, with no login:
//
// - `POST /participar/entrar`: "Não estou na lista" with her name. The
//   engine creates her, marks her the Session's guest and redoes the
//   Session with her (`joinSession`); she lands on "Traga o seu gosto"
//   as herself, the step before anything else (#1490).
// - `POST /participar/importar/enviar`: her own Letterboxd or Trakt, by
//   profile name or by the exported ZIP, or a file of any other source of
//   the Importar (IMDb, Netflix, TV Time, Simkl, a mapped CSV; #1490),
//   with no Dono's yes. Only a guest of the open Session, still a
//   Presente, imports, signed by the Session's Dono (`guestImportAuthor`);
//   the Session is then redone with her taste (`redoForGuest`) and she
//   goes back to her films. Como foi posts the same forms after the night
//   (`importForGuest`, #1356).
//
// Each post revalidates the link (`resolveSessionLink`) with what the request carries and takes the Session from it,
// never from the form, and only takes a form of this site. Server only.

const refused = () => rejected('Origem recusada', 403)

/** Why the engine did not let her in, as the names' page says it. */
function joinRefusal(outcome: { output: ErrorOutput }): JoinRefusal {
  const { code, reason } = outcome.output.error
  if (reason === 'name_required' || reason === 'invalid_slug') return 'nome'
  if (reason === 'reserved_name' || code === 'person_exists') return 'existe'
  if (reason === 'name_too_long') return 'longo'
  if (code === 'quota_exceeded') return 'limite'
  logEngineError(outcome)
  return 'falha'
}

/** A name as the engine compares it: no case, one space between words. */
const folded = (name: string) =>
  name.trim().replace(/\s+/gu, ' ').toLocaleLowerCase('pt-BR')

/** The Presente, not a guest of the link, whose name or slug `name` is. */
function presentNamed(attendees: ReadonlyArray<LinkPerson>, name: string) {
  const wanted = folded(name)
  if (wanted === '') return undefined
  return attendees.find(
    (p) =>
      !p.guest && (folded(p.name) === wanted || folded(p.person) === wanted),
  )
}

/** `POST /participar/entrar`: she becomes a Pessoa and a Presente, and
 * goes to the link as herself; back to the names with `entrada` when her
 * name was refused. A link that no longer opens goes to its page, which
 * says so. */
export async function guestJoinAction(
  request: GuestJoinCommand,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Result> {
  if (!fromThisSite(request, origin)) return refused()
  const form = request.data
  const search = sessionLinkSearch({
    sessao: form.session?.trim() || undefined,
    chave: form.token?.trim() || undefined,
  })
  const link = await resolveSessionLink(search, engine, database, null)
  if (!link || !search.chave)
    return destination(sessionLinkHome(search) ?? '/participar')
  const names = sessionLinkPath(link.session, search.chave)
  const name = form.name?.trim() ?? ''
  // A Presente's name (#1099): she is on the list already, by the button
  // above, so the engine is not asked. A guest of this Session goes on:
  // the engine puts her back.
  const present = presentNamed(link.attendees, name)
  if (present)
    return destination(
      `${names}&entrada=presente&quem=${encodeURIComponent(present.person)}`,
    )
  const joined = await engine.run(joinSession({ session: link.session, name }))
  if (joined.exitCode !== 0)
    return destination(`${names}&entrada=${joinRefusal(joined)}`)
  // Her taste first (#1490): the step before the Escolha de grupo, the
  // par a par and Quem já viu?.
  return destination(
    guestImportPath(link.session, search.chave, joined.output.person, {
      start: true,
    }),
  )
}

/** The engine's reasons for an import she can fix from the page. */
const GuestLinkTRAKT_REFUSALS: Partial<Record<string, GuestImportRefusal>> = {
  trakt_user_missing: 'trakt-usuario',
  trakt_private: 'trakt-privado',
  trakt_off: 'trakt-off',
}

function guestLinkImportRefusal(outcome: {
  output: ErrorOutput
}): GuestImportRefusal {
  const { code, reason } = outcome.output.error
  const trakt =
    reason === undefined ? undefined : GuestLinkTRAKT_REFUSALS[reason]
  if (trakt) return trakt
  switch (code) {
    case 'invalid_file':
    case 'missing_file':
      return 'arquivo'
    case 'missing_rss':
      return 'usuario'
    case 'source_unavailable':
      return 'fonte'
    default:
      logEngineError(outcome)
      return failureOf(outcome)
  }
}

/** What she sent, as the engine runs it: her Letterboxd or Trakt by
 * profile name, a file of any source the Importar reads (#1490), or a CSV
 * with its mapping. */
async function guestRun(
  form: MutationFields,
): Promise<ImportRun | GuestImportRefusal> {
  // She answers for herself: no consent box.
  const action = await parseImport(form, true)
  if (action === 'arquivo' || action === 'usuario') return action
  if (action === 'trakt-usuario') return action
  if (typeof action === 'string') return 'pedido'
  if (action.kind === 'upload') {
    const source = exportSource(action.content)
    return source === null ? 'origem' : { ...action, kind: source }
  }
  if (action.kind === 'rss' || action.kind === 'csv') return action
  if (action.kind === 'trakt-sync' && action.user !== null) return action
  return 'pedido'
}

const NOTICES: Partial<Record<string, GuestImportNotice>> = {
  repetido: 'repetido',
}

/** Whether `value` names a form of the fold of other sources (#1490). */
const guestLinkIsImportForm = (
  value: string | null,
): value is GuestImportForm => value === 'outro' || value === 'csv'

/** The guest the post's address names, on a link that still opens; else
 * where to go instead. */
async function guestLink(request: Mutation, engine: Engine, database: string) {
  const query = request.search
  const search = sessionLinkSearch(Object.fromEntries(query))
  const link = await resolveSessionLink(search, engine, database, null)
  const guest = link?.selected?.guest ? link.selected.person : null
  const from = query.get('de')
  return link && guest && search.chave
    ? {
        session: link.session,
        token: search.chave,
        guest,
        start: query.get('inicio') === '1',
        from: guestLinkIsImportForm(from) ? from : undefined,
      }
    : (sessionLinkHome(search) ?? '/participar')
}

/** Her import, signed by the Session's Dono, and the open Session redone
 * when it brought Fatos; null when she is no guest of the Session. */
async function importAsGuest(
  engine: Engine,
  session: string,
  guest: string,
  run: ImportRun,
) {
  const author = await engine.run(guestImportAuthor({ session, person: guest }))
  if (author.exitCode !== 0) {
    logEngineError(author)
    return null
  }
  const done = await importsFromEngine(engine).run(guest, run, author.output)
  if (done.exitCode === 0 && done.output.facts > 0) {
    const redone = await engine.run(redoForGuest({ session, person: guest }))
    if (redone.exitCode !== 0) logEngineError(redone)
  }
  return done
}

/** `page` with `fields` in its query. */
const withFields = (page: string, fields: Record<string, string | number>) =>
  destination(
    `${page}&${new URLSearchParams(Object.entries(fields).map(([k, v]) => [k, String(v)]))}`,
  )

/** A checked guest's post, from the link or from Como foi (#1356): her taste, back to `page` with what happened, or to
 * `films` once it ran, when given (the link, #1490); to `gone` when the engine no longer takes her as the Session's guest. */
async function importForGuest(
  request: Mutation,
  engine: Engine,
  where: {
    session: string
    guest: string
    page: string
    gone: string
    films?: string
  },
): Promise<Result> {
  const back = (fields: Record<string, string | number>) =>
    withFields(where.page, fields)
  if (Number(request.headers.get('content-length')) > MAX_UPLOAD_BYTES)
    return back({ erro: 'grande' })
  const run = await guestRun(request.fields)
  if (typeof run === 'string') return back({ erro: run })
  const done = await importAsGuest(engine, where.session, where.guest, run)
  if (done === null) return destination(where.gone)
  if (done.exitCode !== 0) return back({ erro: guestLinkImportRefusal(done) })
  const { notice, ratings = 0, seen = 0 } = done.output
  const brought = NOTICES[notice] ?? 'novo'
  if (where.films)
    return withFields(where.films, {
      trouxe: brought,
      notas: ratings,
      filmes: seen,
    })
  return back({ feito: brought, notas: ratings, vistos: seen })
}

/** `POST /participar/importar/enviar?sessao=…&chave=…&presente=…`: her
 * Letterboxd or Trakt, then the Session redone with it; back to the
 * import page with what happened. Only a guest of the open Session. */
export async function guestImportAction(
  request: Mutation,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Result> {
  if (!fromThisSite(request, origin)) return refused()
  const link = await guestLink(request, engine, database)
  if (typeof link === 'string') return destination(link)
  const { session, token, guest, start, from } = link
  const films = sessionLinkPath(session, token, guest)
  return importForGuest(request, engine, {
    session,
    guest,
    page: guestImportPath(session, token, guest, { start, from }),
    gone: films,
    films,
  })
}

/** A mapped CSV's preview for the guest the link chose (#1490): the
 * Importar's, nothing written, for her and only on a link that still
 * takes her as its guest. */
async function guestCsvPreview(
  request: CsvPreviewRequest & { link: Record<string, unknown> },
  engine: Engine,
  database: string,
): Promise<CsvPreviewAnswer> {
  const search = sessionLinkSearch(request.link)
  const link = await resolveSessionLink(search, engine, database, null)
  const guest = link?.selected?.guest ? link.selected.person : null
  if (!guest) return { ok: false, message: 'Este link não abre mais.' }
  const { link: _link, ...asked } = request
  return csvPreview({ ...asked, person: guest }, importsFromEngine(engine))
}

// --- the app's -----------------------------------------------------------------

/** "Não estou na lista"'s route, for the app. */
export const serveGuestJoin = (request: GuestJoinCommand) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return guestJoinAction(
    request,
    appLinkEngine(),
    AUTH_DATABASE_PATH,
    APP_ORIGIN,
  )
}

/** The guest's CSV preview, for the app. */
export const appGuestCsvPreview = (
  request: CsvPreviewRequest & { link: Record<string, unknown> },
) => guestCsvPreview(request, appLinkEngine(), serverEnv().AUTH_DATABASE_PATH)

/** A guest's import route, for the app. */
export const serveGuestImport = (request: Mutation) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return guestImportAction(
    request,
    appLinkEngine(),
    AUTH_DATABASE_PATH,
    APP_ORIGIN,
  )
}

// "Baixar meus dados" (#605, map #459, LGPD art. 18): `GET /meus-dados.zip` gives the logged-in Conta the ZIP the
// engine builds (`exportMyData`), straight from memory to the browser: nothing is written on the server. A Dono of
// before sign-up, with no Conta yet, and an engine failure go back to Meu gosto, which says the file did not come.
// Server only.

/** The engine's ZIP of a Conta. */
type MyDataSource = (account: string) => Promise<Outcome<MyData>>

const myDataFromEngine =
  (engine: Engine): MyDataSource =>
  (account) =>
    engine.run(exportMyData({ account }))

const redirect = (location: string) =>
  new Response(null, {
    status: 303,
    headers: { Location: location, 'Cache-Control': 'private, no-store' },
  })

/** The ZIP for `owner`'s Conta `account`, or back to where to go. */
async function myDataDownload(
  owner: Owner | null,
  account: string | undefined,
  source: MyDataSource,
): Promise<Response> {
  if (!owner) return redirect('/entrar')
  const refused = redirect(`${MY_DATA_PAGE}?erro=meus-dados`)
  if (account === undefined) return refused
  const zip = await source(account)
  if (zip.exitCode !== 0) {
    logEngineError(zip)
    return refused
  }
  return new Response(zip.output.content, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${zip.output.fileName}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

/** The app's download: the logged-in Dono and her Conta, the process's
 * engine. Her right (LGPD art. 18): a Conta that has not given the sign-up
 * step downloads it too (#2534). */
export const serveMyData = async (request: Request) => {
  const owner = await currentRightsHolder(request)
  return myDataDownload(owner, requestAccount(), myDataFromEngine(appEngine()))
}

// The Como foi page [quickReaction] (#581, map #457): one Presente, with or without an account, gives her Nota for
// the Session's film in one tap, from a link signed for her (`/como-foi/<sessao>/<pessoa>?chave=…`, the Lembrete's or
// the "copiar link" of Contar como foi). The tap posts to `…/enviar`, which records only her reaction (`addReaction`,
// #579).
//
// The film is the one the Lembrete names: the Feedback's, or tonight's once a Dono confirmed it. Without one, a Dono
// is sent to Contar como foi and anyone else waits, with the way back to the Link da Sessão while it is open (#939).
// The commit is hers when she has an account, else the Session's Dono's, as every write of the link (ADR 0005).
// Server only.

/** What the Como foi page shows: a refused key; no film yet (`tell`, Contar
 * como foi, for a Dono; `link`, the Link da Sessão as her, while the
 * Session is open, #939); or the film, with her Nota once she gave it and,
 * for a Dono, the way to the Session; for a guest of the Session, open
 * or counted, the way to bring her Letterboxd or Trakt (`taste`, #1295,
 * #1356): her Nota here is what counts the night. */
export type QuickReactionView =
  | { state: 'expired' }
  | { state: 'noFilm'; tell: string | null; link: string | null }
  | {
      state: 'film'
      name: string
      film: { id: string; title: string; poster: string | null }
      rating: number | null
      session: string | null
      taste: string | null
    }

/** The link's address: the page and its search. */
export type QuickReactionSearch = {
  session: string
  person: string
  chave: string
}

const EXPIRED = { state: 'expired' } as const

/** The address of the Como foi page of `person` in `session`, signed
 * today; null without the site's origin. For the Lembrete's sender (#584)
 * and Contar como foi's "copiar link". */
export async function quickReactionLink(
  session: string,
  person: string,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<string | null> {
  if (!origin) return null
  const today = await engine.run(requestToday)
  if (today.exitCode !== 0) return null
  const chave = quickReactionKey(session, person, today.output, database)
  return chave === null
    ? null
    : new URL(quickReactionHome(session, person, chave), origin).href
}

/** The link, checked: the Session, her place among its Presentes, whether
 * she is a Dono and the film; null for a refused key or a Session the
 * link no longer opens. */
async function resolve(
  { session, person, chave }: QuickReactionSearch,
  engine: Engine,
  database: string,
) {
  const today = await engine.run(requestToday)
  if (
    today.exitCode !== 0 ||
    !quickReactionSigned(session, person, chave, today.output, database)
  )
    return null
  const [read, people] = await Promise.all([
    engine.run(readSession(session)),
    engine.run(readPeople),
  ])
  if (read.exitCode !== 0 || people.exitCode !== 0) return null
  const front = read.output.frontmatter
  const attendees = attendeesOf(front)
  const her = people.output.find((p) => p.slug === person)
  if (!attendees.includes(person) || her === undefined) return null
  return {
    name: her.name,
    owner: her.owner,
    film: filmOf(front),
    open: isOpen(front),
    guest: sessionGuests(front).includes(person),
  }
}

/** The page of the link `search`. */
export async function quickReactionPage(
  search: QuickReactionSearch,
  engine: Engine,
  database: string,
): Promise<QuickReactionView> {
  const link = await resolve(search, engine, database)
  if (link === null) return EXPIRED
  const { name, owner, film, open, guest } = link
  if (film === null)
    return {
      state: 'noFilm',
      tell: owner ? feedbackPath(search.session) : null,
      link:
        open && !owner
          ? signedSessionLinkPath(search.session, search.person, database)
          : null,
    }
  const [told, cards] = await Promise.all([
    engine.run(recordedFeedback(search.session)),
    cardsById(engine, [film.id]),
  ])
  const card = cards.get(film.id)
  const mine =
    told.exitCode === 0
      ? told.output?.reactions.find((r) => r.person === search.person)
      : undefined
  return {
    state: 'film',
    name,
    film: {
      id: film.id,
      title: card?.title ?? film.title,
      poster: card?.poster ?? null,
    },
    rating: mine?.rating ?? null,
    session: owner ? sessionPath(search.session) : null,
    taste:
      guest && !owner
        ? quickReactionTastePath(search.session, search.person, search.chave)
        : null,
  }
}

const RATING = /^(?:[1-9]|10)$/u

/** `POST /como-foi/<sessao>/<pessoa>/enviar`: her Nota (`nota`, 1 to 10)
 * or "Não vi" (`nota=nao-vi`, nothing written), back to the page; with
 * `erro=1` when it was not kept. A refused key goes back to the page,
 * which says the link expired. Only a form of this site. */
export async function quickReactionAction(
  request: QuickReactionCommand,
  session: string,
  person: string,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Result> {
  if (!fromThisSite(request, origin)) return rejected('Origem recusada', 403)
  const { token: chave = '', rating: nota = '' } = request.data
  const back = quickReactionHome(session, person, chave)
  const link = await resolve({ session, person, chave }, engine, database)
  if (link === null) return destination(back)
  if (link.film === null) return destination(`${back}&erro=1`)
  if (nota === NOT_SEEN) return destination(`${back}&${NOT_SEEN}=1`)
  if (!RATING.test(nota)) return destination(`${back}&erro=1`)
  const done = await engine.run(
    addReaction({
      session,
      person,
      film: link.film.id,
      rating: Number(nota),
      ...(link.owner && { author: person }),
    }),
  )
  if (done.exitCode === 0) return destination(back)
  logEngineError(done)
  return destination(`${back}&erro=1`)
}

/** Whether the key `search` opens Como foi's Trazer gosto for her: a
 * guest of the Session (#1356); `expired` for a refused key. */
async function quickReactionTaste(
  search: QuickReactionSearch,
  engine: Engine,
  database: string,
): Promise<'expired' | 'guest' | 'other'> {
  const link = await resolve(search, engine, database)
  if (link === null) return 'expired'
  return link.guest && !link.owner ? 'guest' : 'other'
}

/** `POST /como-foi/<sessao>/<pessoa>/gosto/enviar?chave=…`: a guest's
 * Letterboxd or Trakt after the night (#1356), as the link's import
 * (`importForGuest`), back to the Trazer gosto page; to Como foi when the
 * key or she no longer serves. Only a form of this site. */
async function quickReactionImportAction(
  request: Mutation,
  session: string,
  person: string,
  engine: Engine,
  database: string,
  origin: string | undefined,
): Promise<Result> {
  if (!fromThisSite(request, origin)) return rejected('Origem recusada', 403)
  const chave = request.search.get('chave') ?? ''
  const search = { session, person, chave }
  const home = quickReactionHome(session, person, chave)
  if ((await quickReactionTaste(search, engine, database)) !== 'guest')
    return destination(home)
  return importForGuest(request, engine, {
    session,
    guest: person,
    page: quickReactionTastePath(session, person, chave),
    gone: home,
  })
}

// --- the app's -----------------------------------------------------------------

/** The Como foi page, for the app. */
export const appQuickReactionPage = (search: QuickReactionSearch) =>
  quickReactionPage(search, appEngine(), serverEnv().AUTH_DATABASE_PATH)

/** The Como foi link of `person` in `session`, for the app. */
export const appQuickReactionLink = (session: string, person: string) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return quickReactionLink(
    session,
    person,
    appEngine(),
    AUTH_DATABASE_PATH,
    APP_ORIGIN,
  )
}

/** The film of a Como foi card (#1998): the Catálogo's title and poster
 * of `film`, as the page names it; null for a film the Catálogo does not
 * have (the card route's 404). Catálogo data alone, read with no Conta:
 * the card's address carries no key, and anyone may draw it. */
export async function appQuickReactionCardFilm(
  film: string,
): Promise<{ id: string; title: string; poster: string | null } | null> {
  const card = (await cardsById(appEngine(), [film])).get(film)
  return card ? { id: film, title: card.title, poster: card.poster } : null
}

/** Como foi's Trazer gosto check, for the app. */
export const appQuickReactionTaste = (search: QuickReactionSearch) =>
  quickReactionTaste(search, appEngine(), serverEnv().AUTH_DATABASE_PATH)

/** Como foi's Trazer gosto post, for the app: on the link's engine, with no
 * Conta, as the link's import (`appLinkEngine`). */
export const serveQuickReactionImport = (
  request: Mutation,
  session: string,
  person: string,
) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return quickReactionImportAction(
    request,
    session,
    person,
    appLinkEngine(),
    AUTH_DATABASE_PATH,
    APP_ORIGIN,
  )
}

/** The tap's route, for the app. */
export const serveQuickReaction = (
  request: QuickReactionCommand,
  session: string,
  person: string,
) => {
  const { AUTH_DATABASE_PATH, APP_ORIGIN } = serverEnv()
  return quickReactionAction(
    request,
    session,
    person,
    appEngine(),
    AUTH_DATABASE_PATH,
    APP_ORIGIN,
  )
}
