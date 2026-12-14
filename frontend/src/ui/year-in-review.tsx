import { AppLink } from './ds/button'
import { useState, useSyncExternalStore } from 'react'
import { buttonClass } from './ds/button-class'
import {
  YEAR_IN_REVIEW_CARD,
  YEAR_IN_REVIEW,
} from './year-in-review-card-films'
import {
  titlePath,
  publicYearInReviewImagePath,
  statsPath,
  yearInReviewPath,
  type StatsKind,
} from '#/content/paths'
import { FoldRow } from './ds/fold-row'
import { StatsTitles, StatsKindTabs } from './stats'
import type {
  ReviewChoice,
  ReviewViewing,
  StatsFilm,
  StatsItem,
  YearInReview,
  YearStory,
} from '@filmes/engine'
import type {
  YearInReviewPage,
  YearInReviewSoon,
} from '#/platform/year-in-review'
import { shortDate } from './dates'
import { FilmCover } from './ds/film-cover'
import { Screen } from './ds/screen'
import { Panel } from './ds/panel'
import { StatTile } from './ds/stat-tile'
import { Alert } from './person-parts'
import { hasShows, STATS } from './stats-kinds'

// Her Retrospectiva's image to share (#628): "Compartilhar" opens the
// system share sheet with the PNG itself where the browser shares files (a
// phone), else saves it as "Baixar imagem" does. "Baixar imagem" is a plain
// link, so it works before the script and without it. Dismissing the sheet
// says nothing. On her own Retrospectiva and on her Perfil's (#1044).

const noSubscription = () => () => {}

/** After hydration: the share button needs the script. */
const useHydrated = () =>
  useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  )

/** Saves the file through a link the page never shows. */
function save(file: File) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  URL.revokeObjectURL(url)
}

/** Shares the image, or saves it where the browser cannot share files;
 * false when it did not come. */
async function shareImage(
  href: string,
  fileName: string,
  title: string,
): Promise<boolean> {
  let file: File
  try {
    const response = await fetch(href)
    if (!response.ok) return false
    file = new File([await response.blob()], fileName, { type: 'image/png' })
  } catch {
    return false
  }
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title })
      return true
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError')
        return true
    }
  }
  save(file)
  return true
}

export function YearInReviewShare({
  href,
  fileName,
  title,
}: {
  /** The story image (1080×1920). */
  href: string
  fileName: string
  /** The share sheet's title. */
  title: string
}) {
  const copy = YEAR_IN_REVIEW_CARD.share
  const hydrated = useHydrated()
  const [failed, setFailed] = useState(false)
  return (
    <div className="flex flex-col gap-xs">
      <div className="flex flex-wrap gap-sm">
        {hydrated && (
          <button
            type="button"
            className={buttonClass()}
            onClick={async () =>
              setFailed(!(await shareImage(href, fileName, title)))
            }
          >
            {copy.share}
          </button>
        )}
        <AppLink
          href={href}
          download={fileName}
          className={buttonClass({ variant: 'secondary' })}
        >
          {copy.download}
        </AppLink>
      </div>
      <p role="status" className="text-meta text-ink-2 empty:hidden">
        {failed && copy.failed}
      </p>
    </div>
  )
}

// A Pessoa's Retrospectiva (#624, map #586), at
// `/pessoas/<slug>/retrospectiva/<ano>`: her year as a story read top to
// bottom in the page's column (#1044: a narrower one sat off the title), the poster as its image (DESIGN.md, Fita):
// the numbers, the first film, the milestones, her top 5, who appeared
// most, the year in numbers, her Sessions, and the last film. Her Perfil
// (#627) tells the same story without her Sessions. "Filmes / Séries /
// Tudo" (#629) picks the films, her Séries de TV of the year, or both.

type Covers = YearInReviewPage['covers']

/** Her story, with her Sessions on her own page only. */
type ShownReview = YearStory &
  Partial<Pick<YearInReview, 'sessions' | 'favouriteChoice'>>

export function YearInReviewScreen({
  slug,
  own,
  year,
  page,
  kind = 'films',
}: {
  slug: string
  /** Meu gosto's Dono looking at her own. */
  own: boolean
  year: number
  /** `soon` for a year not offered yet (#927); null when the engine cannot
   * run here. */
  page: YearInReviewPage | YearInReviewSoon | null
  /** What the story counts (#629); the films unless said. */
  kind?: StatsKind
}) {
  const name = page?.name ?? slug
  return (
    <Screen
      title={YEAR_IN_REVIEW.title(own, name, year)}
      lead={YEAR_IN_REVIEW.lead(own, name, year)}
      back={{ href: statsPath(slug, null, kind), label: YEAR_IN_REVIEW.back }}
    >
      {page === null ? (
        <Alert>{YEAR_IN_REVIEW.unavailable}</Alert>
      ) : 'soon' in page ? (
        <ReviewSoon
          text={YEAR_IN_REVIEW.soon(own, name, year)}
          statsHref={statsPath(slug, year, kind)}
        />
      ) : (
        <ReviewBody
          review={page.review}
          covers={page.covers}
          kind={kind}
          kindHref={(k) => yearInReviewPath(slug, year, k)}
          empty={(k) =>
            k === 'shows'
              ? YEAR_IN_REVIEW.shows.empty(own, name, year)
              : YEAR_IN_REVIEW.empty(own, name, year)
          }
        >
          {/* Her own story's image to share, as on her Perfil (#1044):
              the Perfil's image, which she always sees. */}
          {own && (
            <YearInReviewShare
              href={publicYearInReviewImagePath(slug, year, 'story')}
              fileName={YEAR_IN_REVIEW_CARD.share.fileName(slug, year)}
              title={YEAR_IN_REVIEW_CARD.share.title(name, year)}
            />
          )}
        </ReviewBody>
      )}
    </Screen>
  )
}

/** A year not offered yet (#927): when its Retrospectiva opens, and its
 * Estatísticas meanwhile. */
export function ReviewSoon({
  text,
  statsHref,
}: {
  text: {
    readonly title: string
    readonly body: string
    /** The words of the link to the year's Estatísticas. */
    readonly link?: string
  }
  /** The year's Estatísticas; none when there is no page for them. */
  statsHref?: string
}) {
  return (
    <section className="flex flex-col gap-sm">
      <h2 className="text-title text-ink">{text.title}</h2>
      <p className="text-ink-2">{text.body}</p>
      {statsHref !== undefined && text.link !== undefined && (
        <AppLink
          href={statsHref}
          className={buttonClass({ variant: 'quiet', className: 'self-start' })}
        >
          {text.link} →
        </AppLink>
      )}
    </section>
  )
}

/** Whether the story has anything of the kind to tell. */
const reviewHas = (review: YearStory, kind: StatsKind) =>
  kind === 'films'
    ? review.totals.viewings > 0
    : kind === 'shows'
      ? hasShows(review.shows)
      : review.totals.viewings > 0 || hasShows(review.shows)

/** The kind switch, once she has a Série de TV in the year, and the story
 * of the kind, or what it says without one. */
export function ReviewBody({
  review,
  covers,
  kind,
  kindHref,
  empty,
  children,
}: {
  review: ShownReview
  covers: Covers
  kind: StatsKind
  kindHref: (kind: StatsKind) => string
  empty: (kind: StatsKind) => string
  /** Over the story when it has one: the Perfil's share (#628). */
  children?: React.ReactNode
}) {
  const switchable = kind !== 'films' || hasShows(review.shows)
  return (
    <>
      {switchable && <StatsKindTabs current={kind} href={kindHref} />}
      {reviewHas(review, kind) ? (
        <>
          {children}
          <YearStoryView review={review} covers={covers} kind={kind} />
        </>
      ) : (
        <p className="text-ink-2">{empty(kind)}</p>
      )}
    </>
  )
}

/** The story, read top to bottom. */
function YearStoryView({
  review,
  covers,
  kind = 'films',
}: {
  review: ShownReview
  covers: Covers
  /** The films, her shows of the year (#629), or both. */
  kind?: StatsKind
}) {
  if (kind === 'shows')
    return (
      <div className="flex w-full flex-col gap-2xl">
        <ShowsChapter shows={review.shows} />
      </div>
    )
  return (
    <FilmsStory review={review} covers={covers}>
      {kind === 'all' && hasShows(review.shows) && (
        <ShowsChapter shows={review.shows} />
      )}
    </FilmsStory>
  )
}

/** Her films of the year, with her shows (#629) before the last film. */
function FilmsStory({
  review,
  covers,
  children,
}: {
  review: ShownReview
  covers: Covers
  children: React.ReactNode
}) {
  const copy = YEAR_IN_REVIEW
  return (
    <div className="flex w-full flex-col gap-2xl">
      <Tiles totals={review.totals} />
      {review.first && (
        <Chapter id="primeiro" title={copy.first}>
          <Viewed viewing={review.first} year={review.year} covers={covers} />
        </Chapter>
      )}
      {review.milestones.length > 0 && (
        <Chapter id="marcos" title={copy.milestones}>
          <ol className="flex flex-col gap-md">
            {review.milestones.map((viewing) => (
              <li key={viewing.count} className="flex flex-col gap-xs">
                <p className="font-display text-meta-strong text-ink">
                  {copy.milestone(viewing.count)}
                </p>
                <Viewed viewing={viewing} year={review.year} covers={covers} />
              </li>
            ))}
          </ol>
        </Chapter>
      )}
      {review.top.length > 0 && <Top top={review.top} covers={covers} />}
      <People director={review.director} actor={review.actor} />
      <Numbers review={review} />
      {review.sessions !== undefined && (
        <Sessions
          count={review.sessions}
          choice={review.favouriteChoice ?? null}
          covers={covers}
        />
      )}
      {children}
      {review.last && (
        <Chapter id="ultimo" title={copy.last}>
          <Viewed viewing={review.last} year={review.year} covers={covers} />
        </Chapter>
      )}
    </div>
  )
}

function Chapter({
  id,
  title,
  children,
}: {
  id: string
  title: string
  children: React.ReactNode
}) {
  return (
    <Panel id={id} title={title}>
      {children}
    </Panel>
  )
}

const titleOf = (film: { title: string | null; filmId: string }) =>
  film.title ?? film.filmId

const labelOf = (film: StatsFilm) =>
  `${titleOf(film)}${film.year === null ? '' : ` (${film.year})`}`

/** The film's tape, small, beside the words about it: the card is as
 * big as what it says (#1370), not a 200px spine in a wide panel. */
function FilmLine({
  film,
  covers,
  children,
}: {
  film: { filmId: string; title: string | null }
  covers: Covers
  children: React.ReactNode
}) {
  return (
    <div className="flex items-center gap-md">
      <FilmCover
        small
        poster={covers[film.filmId] ?? null}
        title={titleOf(film)}
        sizes="64px"
        className="w-16 shrink-0"
      />
      <p className="flex min-w-0 flex-col gap-2xs">{children}</p>
    </div>
  )
}

/** The film, its title and the day she saw it. */
function Viewed({
  viewing,
  year,
  covers,
}: {
  viewing: ReviewViewing
  year: number
  covers: Covers
}) {
  return (
    <FilmLine film={viewing} covers={covers}>
      <AppLink
        href={titlePath(viewing.filmId, 'film')}
        className="wrap-anywhere text-body text-ink underline"
      >
        {labelOf(viewing)}
      </AppLink>
      <span className="text-meta text-ink-2 tabular-nums">
        {shortDate(viewing.date, year)}
      </span>
    </FilmLine>
  )
}

function Tiles({ totals }: { totals: YearInReview['totals'] }) {
  const hours = Math.round(totals.minutes / 60)
  const { tiles } = YEAR_IN_REVIEW
  return (
    <div className="flex flex-col gap-sm">
      <div className="grid grid-cols-3 gap-sm">
        <StatTile value={totals.films} label={tiles.films(totals.films)} />
        <StatTile value={hours} label={tiles.hours(hours)} />
        <StatTile
          value={totals.viewings}
          label={tiles.viewings(totals.viewings)}
        />
      </div>
      {totals.withoutDuration > 0 && (
        <p className="text-meta text-ink-2">
          {YEAR_IN_REVIEW.withoutDuration(totals.withoutDuration)}
        </p>
      )}
    </div>
  )
}

function Top({
  top,
  covers,
}: {
  top: ReadonlyArray<StatsFilm>
  covers: Covers
}) {
  const copy = YEAR_IN_REVIEW
  return (
    <Chapter id="maiores-notas" title={copy.top.title}>
      <ol className="flex flex-col gap-md">
        {top.map((film, i) => (
          <li key={film.filmId} className="flex items-center gap-md">
            <span className="w-6 font-display text-counter-title text-ink tabular-nums">
              {i + 1}
            </span>
            <FilmCover
              small
              poster={covers[film.filmId] ?? null}
              title={titleOf(film)}
              sizes="56px"
              className="w-14"
            />
            <span className="flex min-w-0 flex-col gap-2xs">
              <AppLink
                href={titlePath(film.filmId, 'film')}
                className="wrap-anywhere text-body text-ink underline"
              >
                {labelOf(film)}
              </AppLink>
              {film.rating !== null && (
                <span className="text-meta text-ink-2 tabular-nums">
                  {copy.rating(film.rating)}
                </span>
              )}
            </span>
          </li>
        ))}
      </ol>
    </Chapter>
  )
}

function Person({ role, item }: { role: string; item: StatsItem }) {
  return (
    <div className="flex flex-col gap-2xs">
      <dt className="text-meta text-ink-2">{role}</dt>
      <dd>
        <FoldRow
          rule={false}
          summary={
            <span className="flex min-w-0 flex-col gap-2xs wrap-anywhere">
              <span className="font-display text-meta-strong text-ink">
                {item.label}
              </span>
              <span className="text-meta text-ink-2 tabular-nums">
                {YEAR_IN_REVIEW.people.films(item.films)}
              </span>
            </span>
          }
        >
          <StatsTitles titles={item.titles} search={{ com: item.key }} />
        </FoldRow>
      </dd>
    </div>
  )
}

function People({
  director,
  actor,
}: {
  director: StatsItem | null
  actor: StatsItem | null
}) {
  const copy = YEAR_IN_REVIEW.people
  if (director === null && actor === null) return null
  return (
    <Chapter id="quem-mais-apareceu" title={copy.title}>
      <dl className="grid gap-lg sm:grid-cols-2">
        {director && <Person role={copy.director} item={director} />}
        {actor && <Person role={copy.actor} item={actor} />}
      </dl>
    </Chapter>
  )
}

function Numbers({ review }: { review: YearStory }) {
  const copy = YEAR_IN_REVIEW.numbers
  const { repeats, released, streak, year } = review
  return (
    <Chapter id="em-numeros" title={copy.title}>
      <ul className="flex flex-col gap-sm text-body text-ink">
        <li>{copy.repeats(repeats.first, repeats.repeats)}</li>
        <li>{copy.released(year, released.inYear, released.earlier)}</li>
        {streak && (
          <li>
            {copy.streak(
              streak.weeks,
              shortDate(streak.start, year),
              shortDate(streak.end, year),
            )}
          </li>
        )}
      </ul>
    </Chapter>
  )
}

function Sessions({
  count,
  choice,
  covers,
}: {
  count: number
  choice: ReviewChoice | null
  covers: Covers
}) {
  const copy = YEAR_IN_REVIEW.sessions
  return (
    <Chapter id="sessoes" title={copy.title}>
      <p className="text-body text-ink">{copy.count(count)}</p>
      {choice && (
        <div className="flex flex-col gap-xs">
          <p className="font-display text-meta-strong text-ink">
            {copy.favourite}
          </p>
          <FilmLine
            film={{ filmId: choice.film, title: choice.title }}
            covers={covers}
          >
            <AppLink
              href={titlePath(choice.film, 'film')}
              className="wrap-anywhere text-body text-ink underline"
            >
              {choice.title ?? choice.film}
            </AppLink>
            <span className="text-meta text-ink-2 tabular-nums">
              {choice.rating === null
                ? copy.liked
                : YEAR_IN_REVIEW.rating(choice.rating)}
              {' · '}
              {shortDate(choice.date)}
            </span>
          </FilmLine>
        </div>
      )}
    </Chapter>
  )
}

/** Her Séries de TV of the year (#629): episodes, hours, the shows
 * started, the most watched and those she finished. */
function ShowsChapter({ shows }: { shows: YearStory['shows'] }) {
  const copy = YEAR_IN_REVIEW.shows
  const hours = Math.round(shows.minutes / 60)
  return (
    <Chapter id="series" title={copy.title}>
      <ul className="flex flex-col gap-sm text-body text-ink">
        <li>{copy.lead(shows.episodes, shows.shows)}</li>
        <li>{copy.hours(hours)}</li>
        <li>{copy.started(shows.started)}</li>
      </ul>
      {shows.mostWatched.length > 0 && (
        <div className="flex flex-col gap-xs">
          <p className="font-display text-meta-strong text-ink">{copy.most}</p>
          <ol className="flex flex-col gap-sm">
            {shows.mostWatched.slice(0, 5).map((show, i) => (
              <li key={show.showId} className="flex items-baseline gap-md">
                <span className="w-6 font-display text-counter-title text-ink tabular-nums">
                  {i + 1}
                </span>
                <span className="flex min-w-0 flex-col gap-2xs">
                  <AppLink
                    href={titlePath(show.showId, 'show')}
                    className="wrap-anywhere text-body text-ink underline"
                  >
                    {STATS.shows.label(
                      show.title ?? STATS.shows.outsideCatalog,
                      show.year,
                      show.endYear,
                    )}
                  </AppLink>
                  <span className="text-meta text-ink-2 tabular-nums">
                    {copy.episodes(show.episodes)}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {shows.finished.length > 0 && (
        <div className="flex flex-col gap-xs">
          <p className="font-display text-meta-strong text-ink">
            {copy.finished}
          </p>
          <ul className="flex flex-col gap-2xs text-body text-ink">
            {shows.finished.map((show) => (
              <li key={show.showId}>
                <AppLink
                  href={titlePath(show.showId, 'show')}
                  className="wrap-anywhere underline"
                >
                  {show.title ?? STATS.shows.outsideCatalog}
                </AppLink>
                <span className="text-meta text-ink-2 tabular-nums">
                  {' · '}
                  {shortDate(show.date, Number(show.date.slice(0, 4)))}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Chapter>
  )
}
