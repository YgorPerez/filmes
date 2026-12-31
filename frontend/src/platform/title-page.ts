import type { ShowPartsView } from '@filmes/finder/show-parts'
import type { TitleCard } from '@filmes/finder/title-card'
import { onOwnList, seenBy } from '#/ui/film-marks'
import { createHash } from 'node:crypto'
import { filmVersion } from '@filmes/finder/edits'
import {
  animeTagsOf,
  audioProfile,
  favoritedBy,
  filmPage,
  filmReleases,
  friendsWatched,
  listsWithFilm,
  outsideReviewsOffered,
  predictionBreakdown,
  showParts,
  titleWriteups,
  watchProviders,
  type Engine,
  type FilmDetails,
  type FilmPage,
  type FilmPageViewer,
  type Outcome,
} from '@filmes/engine'
import { evidenceInStars } from '@filmes/engine/star-wording'
import type { FacetKind } from '@filmes/finder/facet-page'
import type {
  FichaRow,
  FriendsWatchedView,
  PredictionBreakdownView,
  TitleAbout,
  TitleAction,
  TitleHeaderFacts,
  TitlePage,
  TitleSocial,
  TitleWriteupsPage,
  TitleWriteupsView,
  TitleYou,
} from '@filmes/finder/title-page'
import type { SagaFilm } from '@filmes/finder/sagas'
import type { WatchOffers } from '@filmes/finder/watch-offers'
import { titlePrizes, titleScores } from '@filmes/finder/prizes'
import { firstNames, TITLE_PAGE } from '@filmes/finder/title-page'
import { brazilLine } from '@filmes/finder/release-dates'
import { titlesElsewhere } from './other-titles'
import { ownSourceText } from '#/ui/account-labels'
import {
  CREW_ROLES,
  FILM_DETAILS,
  foreignRating,
  hasCrew,
  isFaceRole,
  ratingCountry,
} from '#/ui/ficha-words'
import {
  FILM_PAGE,
  viewerFacts,
  viewerReasons,
  whyTitle,
} from '#/ui/film-declared'
import { seenElsewhereText, titleCards, type CardSource } from './title-cards'
import { newsOffered } from './title-news'

// The title page's view model (#2153, ADR 0017): the one place the server
// says what the page of a film or a series shows beside its header. The
// web's `/filme` and `/serie` (and the Galeria's sheet) and the app's
// `titulo` return what this builds, so the web, the phone and the TV show
// the same sections. Server only.

/** What says why the engine refused a read. */
export type Log = (outcome: Exclude<Outcome<never>, { exitCode: 0 }>) => void

/** The ids of `ids` the reader may see (a child's limit on the TV);
 * absent, all of them. */
export type Allowed = (ids: readonly string[]) => Promise<readonly string[]>

type Reader = { person: string; name: string }

function progressOf(page: FilmPage, owner: Reader) {
  if (page.viewer?.person === owner.person)
    return withOwner(owner, projectProgress(page))
}

function withOwner(
  { person, name }: Reader,
  progress: ReturnType<typeof projectProgress>,
) {
  if (progress) return { person, name, ...progress }
}

/** The parts with the profile's own ratings, after the host checks access. */
export async function readShowPartsView(
  engine: Engine,
  show: string,
  person: string,
  log: Log,
): Promise<ShowPartsView | null> {
  return outputOf(
    await engine.run(showParts({ show, person }), { owner: person }),
    log,
  )
}

export async function readShowProgressView(
  engine: Engine,
  id: string,
  person: string,
) {
  const result = await engine.run(filmPage({ id, viewer: person }), {
    owner: person,
  })
  if (result.exitCode === 0 && result.output.viewer?.person === person)
    return projectProgress(result.output)
}

export async function personalShowProgress(
  engine: Engine,
  id: string,
  owner: Reader,
) {
  return withOwner(owner, await readShowProgressView(engine, id, owner.person))
}

type Options = {
  readonly attendees?: readonly string[]
  readonly owner?: Reader | null
  /** "Amigos que viram": the web's film page and the app's film ask. */
  readonly friends: boolean
  readonly log: Log
  readonly allowed?: Allowed
  /** Onde assistir, when the caller asked `watchOf` beside the page. */
  readonly watch?: WatchOffers | null
}

/** The output, or null when the engine refused (logged). */
const outputOf = <A>(outcome: Outcome<A>, log: Log): A | null => {
  if (outcome.exitCode === 0) return outcome.output
  log(outcome)
  return null
}

/** How many Listas the page names before "Ver todas" (#1174). */
const PAGE_LISTS = 5

/** "Em N Listas" and "Nos Favoritos de" of the title, as `viewer` may see
 * them; null when the engine failed (logged). */
async function socialOf(
  engine: Engine,
  id: string,
  viewer: string | null,
  log: Log,
): Promise<TitleSocial | null> {
  const [lists, favorites] = await Promise.all([
    engine.run(listsWithFilm({ film: id, viewer, pageSize: PAGE_LISTS })),
    engine.run(favoritedBy({ film: id, viewer })),
  ])
  const shown = outputOf(lists, log)
  const people = shown && outputOf(favorites, log)
  // Nothing to say: the page leaves the section out, as the web does.
  if (!shown || !people || shown.total + people.total === 0) return null
  return { lists: shown, favorites: people }
}

/** Onde assistir (#990); none when TMDB is off or does not know it. A caller
 * starts it with the read of the page, whose sources it does not wait for. */
export async function watchOf(
  engine: Engine,
  id: string,
  log: Log,
): Promise<WatchOffers | null> {
  const outcome = await engine.run(watchProviders({ film: id }))
  if (outcome.exitCode === 0) return outcome.output.watchProviders
  if (outcome.output.error.code !== 'unknown_target') log(outcome)
  return null
}

/** When film `id` opens in every country (#3812), for the section that asks
 * when it comes near; `unknown` out of the Catálogo, null when the engine failed
 * (logged). */
export async function releasesEverywhere(engine: Engine, id: string, log: Log) {
  const outcome = await engine.run(filmReleases({ film: id }))
  if (outcome.exitCode === 0) return outcome.output.releases
  if (outcome.output.error.code === 'unknown_target') return 'unknown'
  log(outcome)
  return null
}

/** When a film opens (#3812): Brazil's dates in words, and whether other
 * countries have any. Nothing for a series, nor when the engine failed
 * (logged). */
async function releasesOf(engine: Engine, page: FilmPage, log: Log) {
  if (page.kind === 'show') return {}
  const found = outputOf(await engine.run(filmReleases({ film: page.id })), log)
  if (!found) return {}
  return {
    brazil: brazilLine(found.brazil),
    foreignReleases: found.releases.some(({ code }) => code !== 'BR')
      ? (true as const)
      : null,
  }
}

async function friendsOf(
  engine: Engine,
  id: string,
  viewer: string,
  log: Log,
): Promise<FriendsWatchedView | null> {
  return outputOf(await engine.run(friendsWatched({ film: id, viewer })), log)
}

/** How many Resenhas the page has in sight before she asks for the rest. */
const FIRST_WRITEUPS = 3

/** A page of the Finder's Resenhas of the title (#3832), as `viewer` may see
 * them; null when the engine failed (logged). */
export async function titleWriteupsPage(
  engine: Engine,
  id: string,
  viewer: string | null,
  { log, cursor, limit }: { log: Log; cursor?: string; limit?: number },
): Promise<TitleWriteupsPage | null> {
  const page = outputOf(
    await engine.run(
      titleWriteups({
        film: id,
        viewer,
        ...(cursor !== undefined && { cursor }),
        ...(limit !== undefined && { limit }),
      }),
    ),
    log,
  )
  if (!page) return null
  const { total, next, canReact } = page
  // To anyone else, her initial (#1951).
  const avatar =
    viewer !== null &&
    page.items.some(({ person }) => person.handle === viewer) &&
    outputOf(
      await engine.run(audioProfile({ person: viewer }), { owner: viewer }),
      log,
    )?.avatar
  return {
    total,
    next,
    canReact,
    items: page.items.map(({ person, entry, hidden, ...given }) => ({
      id: entry.id,
      target: entry.target,
      person: {
        ...person,
        ...(avatar && person.handle === viewer && { avatar }),
      },
      watched: entry.watched,
      rating: entry.rating,
      rewatched: entry.rewatched,
      text: entry.writeup,
      spoiler: entry.spoiler,
      counts: {
        hearts: given.hearts,
        comments: given.comments,
        // No one hearts her own.
        ...(canReact && person.handle !== viewer && { hearted: given.hearted }),
      },
      ...(hidden && { hidden }),
    })),
  }
}

/** The first few, for the title's page; null with none. */
async function firstWriteups(
  engine: Engine,
  id: string,
  viewer: string | null,
  log: Log,
): Promise<TitleWriteupsView | null> {
  const page = await titleWriteupsPage(engine, id, viewer, {
    log,
    limit: FIRST_WRITEUPS,
  })
  if (!page?.total) return null
  const { next: _, ...first } = page
  return first
}

/** Whether the page has the rail of the reviews from Trakt
 * (#3833). Asking takes none of Trakt's time. */
const outsideOf = async (
  engine: Engine,
  film: string,
  viewer: string | null,
  log: Log,
) =>
  outputOf(await engine.run(outsideReviewsOffered({ film, viewer })), log) ||
  null

async function breakdownOf(
  engine: Engine,
  person: string,
  film: string,
  log: Log,
): Promise<PredictionBreakdownView | null> {
  return outputOf(await engine.run(predictionBreakdown({ person, film })), log)
}

/** The rating in words: "Livre", "14 anos", another country's "12
 * (Alemanha)" (#1369). */
function ageRatingOf(details: FilmDetails) {
  if (details.ageRating !== null)
    return details.ageRating === 'L' ? 'Livre' : `${details.ageRating} anos`
  const converted = details.convertedRating
  return converted
    ? foreignRating(converted.rating, ratingCountry(converted.from))
    : undefined
}

const names = (list: readonly { readonly name: string }[]) =>
  list.map(({ name }) => name).join(', ')

const row = (
  [one, many]: readonly [string, string],
  list: readonly { readonly name: string }[],
): FichaRow[] =>
  list.length
    ? [{ label: list.length > 1 ? many : one, value: names(list) }]
    : []

/** A role of more people than its row shows names each of them (#2975). */
const withNames = (
  rows: FichaRow[],
  list: readonly { readonly name: string }[],
): FichaRow[] =>
  firstNames(list).more > 0
    ? rows.map((r) => ({ ...r, names: list.map(({ name }) => name) }))
    : rows

/** Countries, languages or studios, each with its page, which the app opens
 * (#3818). */
const facetRow = (
  kind: FacetKind,
  words: readonly [string, string],
  list: FilmDetails['countries'],
  look?: { look: FichaRow['look']; logos?: Readonly<Record<string, string>> },
): FichaRow[] =>
  row(words, list).map((r) => ({
    ...r,
    ...(look && { look: look.look }),
    ...((look || list.some(({ id }) => id !== null)) && {
      links: list.map(({ id, name, code }) => ({
        name,
        ...(look?.look === 'countries' && code && { code }),
        ...(id !== null && look?.logos?.[id] && { logo: look.logos[id] }),
        ...(id !== null && { facet: { kind, id } }),
      })),
    }),
  }))

/** The Ficha técnica in words, as the web's lays it out, the cast and
 * the rating apart. */
function fichaOf(details: FilmDetails): FichaRow[] {
  return [
    ...(details.runtime
      ? [{ label: FILM_DETAILS.runtime, value: details.runtime }]
      : []),
    ...facetRow('country', FILM_DETAILS.countries, details.countries, {
      look: 'countries',
    }),
    ...facetRow('language', FILM_DETAILS.languages, details.originalLanguages),
    ...CREW_ROLES.flatMap((role) =>
      withNames(
        row(
          [FILM_DETAILS.crew[role], FILM_DETAILS.crew[role]],
          details.crew[role],
        ),
        details.crew[role],
      ).map((r) =>
        isFaceRole(role) || details.crew[role].some((member) => member.id)
          ? {
              ...r,
              ...(isFaceRole(role) && { look: 'faces' as const }),
              credits: details.crew[role].map(({ id, name }) => ({
                name,
                ...(id && { id }),
                ...(isFaceRole(role) &&
                  id &&
                  present({ photo: details.pictures?.people[id] })),
              })),
            }
          : r,
      ),
    ),
    ...facetRow('studio', FILM_DETAILS.studios, details.studios, {
      look: 'studios',
      logos: details.pictures?.studios,
    }),
    ...row(FILM_DETAILS.distributors, details.distributors),
  ]
}

/** `fields` without the empty ones: a page leaves out what a title lacks. */
function present<T extends object>(fields: T) {
  return Object.fromEntries(
    Object.entries(fields).filter(
      ([, value]) =>
        value != null && !(Array.isArray(value) && value.length === 0),
    ),
  ) as { [K in keyof T]?: NonNullable<T[K]> }
}

/** Its series and its TMDB collection, with the heading of each. */
const sagaGroups = (page: FilmPage) => [
  ...page.series.map((s) => ({ ...s, heading: FILM_PAGE.series(s.name) })),
  ...(page.tmdbCollection
    ? [
        {
          ...page.tmdbCollection,
          id: 'tmdb',
          heading: FILM_PAGE.tmdbCollection(page.tmdbCollection.name),
        },
      ]
    : []),
]

/** The films of its series and of its TMDB collection, as cards: the sagas
 * of the page (#4535), and the rows of an app from before them. */
async function relatedOf(
  engine: Engine,
  page: FilmPage,
  person: string | null,
  allowed: Allowed | undefined,
) {
  const groups = sagaGroups(page)
  const ids = [...new Set(groups.flatMap((g) => g.films.map(({ id }) => id)))]
  if (ids.length === 0) return {}
  const kept = new Set(allowed ? await allowed(ids) : ids)
  const sources: CardSource[] = groups
    .flatMap((g) => g.films)
    .filter((film, i, all) => kept.has(film.id) && all.indexOf(film) === i)
    .map(({ id, title, year }) => ({
      id,
      known: { kind: 'film', title, year, imdbRating: null },
    }))
  const cards = new Map(
    (await titleCards(engine, person, sources)).map((card) => [card.id, card]),
  )
  const shown = groups.flatMap(({ id, name, heading, films }) => {
    const own = films.flatMap(({ id: film, current }, at): SagaFilm[] => {
      const card = cards.get(film)
      if (!card) return []
      return [{ ...card, place: at + 1, ...(current && { current }) }]
    })
    const others = films.flatMap((film) =>
      film.id === page.id ? [] : (cards.get(film.id) ?? []),
    )
    // A saga of this title alone goes with nothing.
    return own.some(({ current }) => !current)
      ? [{ heading, others, whole: films, saga: { id, name, films: own } }]
      : []
  })
  return {
    related: shown.map(({ heading, others }) => ({ heading, films: others })),
    // Of two as short, the series come by name, and before the collection.
    sagas: shown
      .toSorted((a, b) => a.whole.length - b.whole.length)
      // The same films under two names, as a series and TMDB's collection of
      // it, are one saga: the first.
      .filter(
        ({ whole }, at, all) =>
          all.findIndex((other) => sameFilms(other.whole, whole)) === at,
      )
      .map(({ saga }) => saga),
  }
}

/** Every part gets a say: one spoiler warning hides the tag everywhere on this page. */
function animeFicha(
  details: FilmDetails,
  anime?: Pick<FilmPage, 'animeFacts' | 'aniList'>,
) {
  const facts = anime?.animeFacts
  const tags = animeTagsOf(anime?.aniList ?? [])
  const extra =
    facts?.studios.filter(
      (studio) => !details.studios.some((other) => other.id === studio.id),
    ) ?? []
  return {
    studios: [...details.studios, ...extra],
    animeTags: tags.map(({ tag, label, spoiler }) => ({
      tag,
      label,
      spoiler,
    })),
    sourceWorks: facts?.sourceWorks.map(({ kind, name, authors }) => {
      const prefix =
        kind === 'manga'
          ? 'Do mangá'
          : kind === 'novel'
            ? 'Do romance'
            : kind === 'light novel'
              ? 'Da light novel'
              : 'Da obra'
      return (
        prefix +
        ' ' +
        name +
        (authors?.length ? ', de ' + authors.join(', ') : '')
      )
    }),
  }
}

type Films = readonly { readonly id: string }[]

const sameFilms = (some: Films, others: Films) =>
  some.length === others.length &&
  some.every(({ id }) => others.some((film) => film.id === id))

/** The Catálogo's part of the page, the same for anyone who looks. */
export function catalogDetails(
  details: FilmDetails,
  anime?: Pick<FilmPage, 'animeFacts' | 'aniList'>,
) {
  const { studios, sourceWorks, animeTags } = animeFicha(details, anime)
  const facts = anime?.animeFacts
  return present({
    ageRating: ageRatingOf(details),
    brazilianRating: details.ageRating,
    backdrop: details.backdrop,
    logo: details.logo,
    sourceWorks,
    animeTags,
    voices: facts?.voices.map(({ id, name, characters }) => ({
      id,
      name,
      character: characters.join(', '),
    })),
    ficha: [
      ...fichaOf({ ...details, studios }),
      ...row(
        [TITLE_PAGE.demographic, TITLE_PAGE.demographic],
        facts?.demographics ?? [],
      ),
    ],
    cast: details.cast.map((member) =>
      present({
        id: member.id,
        name: member.name,
        photo: member.photo,
        character: member.character,
      }),
    ) as TitleAbout['cast'],
  })
}

/** The link to the work's other release, unless a limite de idade keeps it out. */
async function otherReleaseOf(
  engine: Engine,
  page: FilmPage,
  person: string | null,
  allowed: Allowed | undefined,
): Promise<TitleAbout['otherRelease']> {
  const other = page.otherRelease
  if (!other || (allowed && !(await allowed([other.id])).includes(other.id)))
    return
  const [card] = await titleCards(engine, person, [
    {
      id: other.id,
      known: {
        kind: page.kind,
        title: other.title,
        year: other.year,
        imdbRating: null,
      },
    },
  ])
  return card && { words: TITLE_PAGE.otherRelease(other), card }
}

function scoresOf(page: FilmPage) {
  if (!page.animeScores?.length) return
  const visible = page.imdbRatingText
    ? [{ label: 'IMDb · ' + page.imdbRatingText + '/10', url: page.imdbUrl }]
    : []
  const more = []
  const shown = new Set<string>()
  for (const { source, value, scale, url, part } of page.animeScores) {
    const label =
      source +
      ' · ' +
      value.toLocaleString('pt-BR') +
      '/' +
      scale +
      (part ? ' · ' + part : '')
    if (visible.length < 3 && !shown.has(source)) {
      visible.push({ label, url })
      shown.add(source)
    } else more.push({ label, url })
  }
  return { visible, more }
}

function themesOf(themes: FilmPage['animeThemes']) {
  const several = new Set(themes?.map((theme) => theme.part)).size > 1
  return themes?.map(
    ({ part, type, title, artists, episodes, video, song }) => ({
      label: [
        several && part,
        type === 'OP' ? 'Abertura' : 'Encerramento',
        episodes && 'Ep. ' + episodes,
      ]
        .filter(Boolean)
        .join(' · '),
      name:
        title === null
          ? 'Música oculta para evitar spoilers'
          : title || 'Música sem título',
      artist: artists.join(', '),
      video,
      song,
    }),
  )
}

async function watchOrderOf(page: FilmPage, allowed: Allowed | undefined) {
  if (!page.watchOrder) return []
  const ids = page.watchOrder.map(({ id }) => id)
  const kept = new Set(allowed ? await allowed(ids) : ids)
  const steps = page.watchOrder.filter(({ id }) => kept.has(id))
  if (steps.length < 2) return []
  const first = steps.find((step) => !step.seen && step.role === 'main')
  return steps.map((step, index) => {
    const { id, title, role, kind, seen, simkl } = step
    const next = step === first
    const card: TitleCard = { id, title, anime: true }
    if (kind === 'show') card.kind = kind
    const label = [
      String(index + 1) + '. ' + title,
      next && 'Próximo',
      seen && 'Já vi',
      role === 'side' && 'História paralela',
      role === 'recap' && 'Resumo',
    ]
      .filter(Boolean)
      .join(' · ')
    return { card, label, next, ...(simkl && { simkl }) }
  })
}

async function aboutOf(
  engine: Engine,
  page: FilmPage,
  person: string | null,
  allowed: Allowed | undefined,
  log: Log,
): Promise<TitleAbout> {
  const { details } = page
  const [releases, titles, related] = await Promise.all([
    releasesOf(engine, page, log),
    titlesElsewhere(engine, page.id, log),
    relatedOf(engine, page, person, allowed),
  ])
  return {
    imdbUrl: page.imdbUrl,
    ...present({
      ...catalogDetails(details, page),
      originalLanguages: details.originalLanguages,
      votes: page.votes > 0 ? FILM_PAGE.votes(page.votesText) : null,
      trailer: page.trailer,
      services: page.viewer?.services,
      otherVideos: page.otherVideos,
      animeScores: scoresOf(page),
      watchOrder: await watchOrderOf(page, allowed),
      animeThemes: themesOf(page.animeThemes),
      ...releases,
      otherTitles:
        Array.isArray(titles) && titles.length > 0 ? (true as const) : null,
      ...related,
      otherRelease: await otherReleaseOf(engine, page, person, allowed),
      prizes: titlePrizes(page),
      scores: titleScores(page),
      distinctions: [...page.awards, ...page.curatedLists].map(
        ({ text }) => text,
      ),
      critics: page.critics.map(({ text }) => text),
      fullCrew: hasCrew(details) ? (true as const) : null,
    }),
  }
}

/** What she may do from the page: put it on Minha lista or take it off, Nunca
 * mais or Tirar o Veto. */
function actionsOf(viewer: FilmPageViewer): TitleAction[] {
  const vetoes = viewer.vetoes.filter((veto) => veto.onFilm)
  const list: TitleAction[] = onOwnList(viewer)
    ? [{ kind: 'unwant' }]
    : viewer.watchlist === null
      ? [{ kind: 'want' }]
      : []
  return [
    ...list,
    ...(vetoes.length
      ? vetoes.map((veto) => ({
          kind: 'unveto' as const,
          id: veto.id,
          text: veto.text,
        }))
      : [{ kind: 'veto' as const }]),
  ]
}

/** Her part of the page. */
function youOf(
  viewer: FilmPageViewer,
  breakdown: PredictionBreakdownView | null,
): TitleYou {
  const { predicted } = viewer
  return {
    version: createHash('sha256').update(filmVersion(viewer)).digest('hex'),
    watched: seenBy(viewer),
    whyTitle: whyTitle(viewer),
    why: viewer.lines.map((line) => ({
      text: evidenceInStars(line.text),
      ...present({
        against: line.against ? (true as const) : null,
        source: ownSourceText(line.source),
      }),
    })),
    reasons: viewerReasons(viewer),
    actions: actionsOf(viewer),
    // Not in `actions`: an app from before #4225 draws a blank button for a
    // kind it does not know, and the site refuses it.
    ...(viewer.progress?.skipFiller !== undefined && {
      skipsFiller: viewer.progress.skipFiller,
    }),
    // No place in a film.
    ...(viewer.progress && { showState: viewer.showState?.state ?? null }),
    ...present({
      seenElsewhere: seenElsewhereText(viewer.seenElsewhere),
      predicted: predicted && {
        value: predicted.value,
        confidence: predicted.confidence,
        caption: FILM_PAGE.predicted(
          predicted.value,
          predicted.raters,
          predicted.confidence,
        ),
      },
      breakdown,
      rating: viewer.rating?.value,
      ...(viewer.rating?.id.startsWith('notas_de_episodios:') && {
        derived: true,
      }),
      facts: viewerFacts(viewer),
    }),
  }
}

function projectProgress(page: FilmPage) {
  const progress = page.viewer?.progress
  if (!progress) return
  return { watched: progress.watched, next: progress.next?.code ?? null }
}

/** The view model of `page`, read for its viewer (none: a visitor). */
export async function titlePageOf(
  engine: Engine,
  page: FilmPage,
  { friends, log, allowed, owner, watch: read }: Options,
): Promise<TitlePage> {
  const person = page.viewer?.person ?? null
  const [about, watch, social, watched, writeups, outside, news, breakdown] =
    await Promise.all([
      aboutOf(engine, page, person, allowed, log),
      read === undefined ? watchOf(engine, page.id, log) : read,
      socialOf(engine, page.id, person, log),
      friends && person !== null
        ? friendsOf(engine, page.id, person, log)
        : null,
      firstWriteups(engine, page.id, person, log),
      outsideOf(engine, page.id, person, log),
      page.kind === 'film' ? newsOffered(engine, page.id, person, log) : null,
      person !== null && page.viewer?.predicted
        ? breakdownOf(engine, person, page.id, log)
        : null,
    ])
  return {
    id: page.id,
    ...(page.kind === 'show' && { kind: 'show' as const }),
    ...(page.anime && { anime: true }),
    title: page.title,
    year: page.year,
    about,
    ...present({
      watch,
      social,
      friends: watched,
      writeups,
      outside,
      news,
      viewerProgress: projectProgress(page),
      progress: owner && progressOf(page, owner),
    }),
    ...(page.viewer && { you: youOf(page.viewer, breakdown) }),
  }
}

/** What the app's header shows, for a page a link opens with no card. */
const headerOf = (page: FilmPage): TitleHeaderFacts =>
  present({
    poster: page.poster,
    originalTitle: page.originalTitle,
    secondTitle: page.secondTitle,
    seasons: page.seasons.length || null,
    runtimeMinutes: page.runtime,
    imdbRating: page.imdbRating,
    genres: page.genres,
    synopsis: page.synopsis,
  })

/** The page of title `id` as `person` sees it on the app: `unknown` out of
 * the Catálogo or out of what `allowed` lets her see, null when the engine
 * failed (logged). */
export async function titlePage(
  engine: Engine,
  id: string,
  person: string,
  options: Pick<Options, 'log' | 'allowed' | 'attendees'>,
): Promise<TitlePage | 'unknown' | null> {
  if (options.allowed && !(await options.allowed([id])).includes(id))
    return 'unknown'
  const [outcome, watch] = await Promise.all([
    engine.run(filmPage({ id, viewer: person, attendees: options.attendees }), {
      owner: person,
    }),
    watchOf(engine, id, options.log),
  ])
  if (outcome.exitCode !== 0) {
    if (outcome.output.error.code === 'unknown_target') return 'unknown'
    options.log(outcome)
    return null
  }
  const page = outcome.output
  return {
    ...(await titlePageOf(engine, page, {
      ...options,
      watch,
      friends: page.kind === 'film',
    })),
    header: headerOf(page),
  }
}
