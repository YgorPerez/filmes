import {
  filmPage,
  friendsWatched,
  listsWithFilm,
  predictionBreakdown,
  watchProviders,
  type Engine,
  type FilmDetails,
  type FilmPage,
  type FilmPageViewer,
  type FriendsWatched,
  type ListsWithFilm,
  type Outcome,
  type PredictionBreakdown,
  type WatchProviders,
} from '@filmes/engine'
import type { CardPrediction, TitleCard } from '@filmes/finder/title-card'
import { titleFacts } from '@filmes/finder/title-facts'
import {
  breakdownLines,
  type TitleCastMember,
  type TitlePage,
  type TitleViewer,
  type TitleWatch,
} from '@filmes/finder/title-page'
import {
  FILM_DETAILS,
  FILM_PAGE,
  FILM_SOCIAL,
  ageRatingLabel,
  foreignRating,
  foreignRatingPrefix,
  ratingCountry,
} from '#/ui/film-declared'
import { WATCH, providerGroups } from '#/ui/service-ids'
import { FEED, excerpt } from '#/ui/social-labels'
import { dayAndMonth, shortDate } from '#/ui/dates'
import { ratingText } from '#/ui/ds/nota'
import { titleCards } from './title-cards'

// The title page's view model (#2153, ADR 0017): the one place the server
// says what the page of a film or a series shows. The web's `/filme` and
// `/serie`, and the phone's and the TV's title page through the paired
// device's `titulo`, read what this builds. Server only.

/** What the engine gave for the page: the builder only maps it. */
type TitleParts = {
  page: FilmPage
  friends: FriendsWatched | null
  providers: WatchProviders | null
  lists: ListsWithFilm | null
  breakdown: PredictionBreakdown | null
}

/** What says why the engine refused a part. */
type Log = (outcome: Exclude<Outcome<never>, { exitCode: 0 }>) => void

/** How many Listas the page names. */
const PAGE_LISTS = 5

/** A part, or null when the engine refused it (`log` says why). */
const okOr = <A>(outcome: Outcome<A>, log: Log | undefined): A | null => {
  if (outcome.exitCode === 0) return outcome.output
  log?.(outcome)
  return null
}

/** Her own reads of title `id`: friends who watched and the breakdown
 * of her Nota prevista; none for a visitor. */
async function viewerReads(engine: Engine, id: string, viewer: string | null) {
  if (viewer === null) return { friends: null, breakdown: null }
  const [friends, breakdown] = await Promise.all([
    engine.run(friendsWatched({ film: id, viewer })),
    engine.run(predictionBreakdown({ person: viewer, film: id })),
  ])
  return { friends, breakdown }
}

/** What the engine knows of title `id` for `viewer` (null: a visitor);
 * `unknown` out of the Catálogo, null when the page itself failed. */
async function readTitleParts(
  engine: Engine,
  id: string,
  viewer: string | null,
  log?: Log,
): Promise<TitleParts | 'unknown' | null> {
  const as = viewer === null ? {} : { owner: viewer }
  const [page, providers, lists, own] = await Promise.all([
    engine.run(filmPage(viewer === null ? { id } : { id, viewer }), as),
    engine.run(watchProviders({ film: id })),
    engine.run(listsWithFilm({ film: id, viewer, pageSize: PAGE_LISTS })),
    viewerReads(engine, id, viewer),
  ])
  if (page.exitCode !== 0)
    return page.output.error.code === 'unknown_target' ? 'unknown' : null
  return {
    page: page.output,
    friends: own.friends && okOr(own.friends, log),
    providers: okOr(providers, undefined)?.watchProviders ?? null,
    lists: okOr(lists, log),
    breakdown: own.breakdown && okOr(own.breakdown, log),
  }
}

/** The page of title `id` as `viewer` sees it (null: a visitor), the same
 * for the web, the phone and the TV; `unknown` out of the Catálogo, null
 * when the engine failed. */
export async function titlePage(
  engine: Engine,
  id: string,
  viewer: string | null,
  log?: Log,
): Promise<TitlePage | 'unknown' | null> {
  const parts = await readTitleParts(engine, id, viewer, log)
  if (parts === null || parts === 'unknown') return parts
  return buildTitlePage(engine, viewer, parts, log)
}

/** The view model of what the engine gave: the cards of the title and of
 * the films it is related to come from the card's builder (#2151). */
export async function buildTitlePage(
  engine: Engine,
  viewer: string | null,
  parts: TitleParts,
  log?: Log,
): Promise<TitlePage> {
  const { page } = parts
  const related = relatedOf(page)
  const predicted = predictionOf(page.viewer)
  const cards = await titleCards(
    engine,
    viewer,
    [
      { id: page.id, ...(predicted && { predicted }), known: knownOf(page) },
      ...related.flatMap((group) => group.films.map((film) => ({ id: film }))),
    ],
    log,
  )
  const cardOf = new Map(cards.map((card) => [card.id, card]))
  return present({
    card: cardOf.get(page.id) ?? { id: page.id, title: page.title },
    ...catalogPart(page),
    related: nonEmpty(groupsOf(related, cardOf)),
    watch: parts.providers && watchOf(parts.providers),
    lists: parts.lists && listsOf(parts.lists),
    friends: page.kind === 'film' ? friendsOf(parts.friends) : null,
    you: page.viewer && viewerOf(page.viewer, parts.breakdown),
  }) as TitlePage
}

/** What the Catálogo says of the title, the same for anyone. */
function catalogPart(page: FilmPage) {
  return {
    originalTitle: page.originalTitle,
    facts: factsOf(page),
    ageRating: ageRatingOf(page.details),
    synopsis: page.synopsis,
    backdrop: page.details.backdrop,
    cast: nonEmpty(page.details.cast.map(castMemberOf)),
    crew: nonEmpty(crewOf(page.details)),
    distinctions: nonEmpty([...page.awards, ...page.curatedLists]),
    critics: nonEmpty([...page.critics]),
  }
}

const knownOf = (page: FilmPage) => ({
  kind: page.kind,
  title: page.title,
  year: page.year,
  imdbRating: page.imdbRating,
})

/** "Série · 2015 · 3 temporadas · 1h44 · IMDb 7,4 · Drama, Crime". */
function factsOf(page: FilmPage) {
  const seasons = page.seasons.filter((season) => season.number > 0).length
  return [
    titleFacts({
      kind: page.kind,
      year: page.year,
      seasons,
      runtimeMinutes: page.kind === 'film' ? page.runtime : null,
      imdbRating: page.imdbRating,
    }),
    page.genres.join(', '),
  ]
    .filter(Boolean)
    .join(' · ')
}

function ageRatingOf(details: FilmDetails): TitlePage['ageRating'] | null {
  if (details.ageRating !== null)
    return {
      text: details.ageRating,
      label: ageRatingLabel(details.ageRating),
    }
  const converted = details.convertedRating
  if (!converted) return null
  const text = foreignRating(converted.rating, ratingCountry(converted.from))
  return { text, label: foreignRatingPrefix + text, foreign: true }
}

const castMemberOf = (member: FilmDetails['cast'][number]): TitleCastMember =>
  present({
    id: member.id,
    name: member.name,
    photo: member.photo,
    character: member.character,
  }) as TitleCastMember

/** One row a role of the crew that has someone. */
function crewOf(details: FilmDetails) {
  const roles = Object.entries(FILM_DETAILS.crew) as [
    keyof FilmDetails['crew'],
    string,
  ][]
  return roles.flatMap(([role, label]) => {
    const names = details.crew[role].map((entity) => entity.name)
    return names.length ? [{ label, names }] : []
  })
}

type Related = { heading: string; films: string[] }

/** Its film series and its TMDB collection, without the title itself. */
function relatedOf(page: FilmPage): Related[] {
  const others = (films: readonly { id: string }[]) =>
    films.filter((film) => film.id !== page.id).map((film) => film.id)
  const collection = page.tmdbCollection
  return [
    ...page.series.map((series) => ({
      heading: FILM_PAGE.series(series.name),
      films: others(series.films),
    })),
    ...(collection
      ? [
          {
            heading: FILM_PAGE.tmdbCollection(collection.name),
            films: others(collection.films),
          },
        ]
      : []),
  ].filter((group) => group.films.length > 0)
}

const groupsOf = (related: Related[], cardOf: Map<string, TitleCard>) =>
  related.flatMap(({ heading, films }) => {
    const cards = films.flatMap((film) => cardOf.get(film) ?? [])
    return cards.length ? [{ heading, films: cards }] : []
  })

function watchOf(providers: WatchProviders): TitleWatch {
  return present({
    groups: providerGroups(providers).map(({ label, offers }) => ({
      label,
      offers: offers.map(
        ({ id, name, logo }) => present({ id, name, logo }) as never,
      ),
    })),
    link: providers.link,
    checked:
      providers.checkedOn && WATCH.checked(dayAndMonth(providers.checkedOn)),
  }) as TitleWatch
}

function listsOf(lists: ListsWithFilm): TitlePage['lists'] | null {
  if (lists.total === 0) return null
  return {
    heading: FILM_SOCIAL.lists.title(lists.total),
    items: lists.lists.map((list) => ({
      id: list.id,
      title: list.title,
      owner: FILM_SOCIAL.lists.by(list.owner.name),
    })),
  }
}

function friendsOf(
  friends: FriendsWatched | null,
): TitlePage['friends'] | null {
  if (friends === null) return null
  return present({
    items: friends.friends.map(({ person, entry }) => {
      const verb = entry.rewatched ? FEED.rewatched : FEED.watched
      const line = [
        verb(person.name),
        entry.watched && shortDate(entry.watched),
      ]
      return present({
        handle: person.handle,
        line: line.filter(Boolean).join(' · '),
        rating: entry.rating,
        excerpt: entry.writeup && excerpt(entry.writeup),
        spoiler: entry.spoiler && entry.writeup ? true : null,
      }) as never
    }),
    average: friends.average === null ? null : ratingText(friends.average),
  }) as TitlePage['friends']
}

/** Her Nota prevista as the card shows it. */
const predictionOf = (viewer: FilmPageViewer | null): CardPrediction | null =>
  viewer?.predicted
    ? { value: viewer.predicted.value, confidence: viewer.predicted.confidence }
    : null

/** "O que o Finder sabe" on a title she saw or that a line weighs against. */
const whyTitle = (viewer: FilmPageViewer) =>
  viewer.seen || viewer.rating || viewer.lines.some((line) => line.against)
    ? FILM_PAGE.whyNeutral
    : FILM_PAGE.why

function viewerOf(
  viewer: FilmPageViewer,
  breakdown: PredictionBreakdown | null,
): TitleViewer {
  const { predicted, rating, watchlist } = viewer
  const vetoes = viewer.vetoes.filter((veto) => veto.onFilm)
  return present({
    predicted: predicted && {
      text: predicted.text,
      caption: FILM_PAGE.predicted(
        predicted.text,
        predicted.raters,
        predicted.confidence,
      ),
      breakdown: breakdown ? breakdownLines(breakdown, 'Você') : [],
    },
    why: {
      title: whyTitle(viewer),
      lines: viewer.lines.map((line) =>
        line.against
          ? { text: line.text, against: true as const }
          : { text: line.text },
      ),
    },
    want:
      watchlist &&
      (/^filmes(?:,|$)/.test(watchlist.source) ? 'own' : 'imported'),
    rating: rating && { value: rating.value, id: rating.id },
    seen: viewer.seen ? true : null,
    vetoes: nonEmpty(vetoes.map(({ id, text }) => ({ id, text }))),
  }) as TitleViewer
}

const nonEmpty = <T>(items: readonly T[]) => (items.length ? items : null)

/** `fields` without the ones that are null or absent: the page leaves out
 * what a title lacks. */
function present<T extends object>(fields: T) {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value != null && value !== ''),
  ) as { [K in keyof T]?: NonNullable<T[K]> }
}
