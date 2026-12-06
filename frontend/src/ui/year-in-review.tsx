import type {
  ReviewChoice,
  ReviewViewing,
  StatsFilm,
  StatsItem,
  YearInReview,
  YearStory,
} from '@filmes/engine'
import { statsPath } from '#/content/paths'
import type { YearInReviewPage } from '#/platform/year-in-review'
import { shortDate } from './dates'
import { ImportsFrame } from './imports'
import { FilmCover } from './kit/film-cover'
import { PageHead } from './kit/page-head'
import { Slip } from './kit/slip'
import { StatTile } from './kit/stat-tile'
import { Alert } from './person-parts'
import { YEAR_IN_REVIEW } from './year-in-review.copy'

// A Pessoa's Retrospectiva (#624, map #586), at
// `/pessoas/<slug>/retrospectiva/<ano>`: her year as a story read top to
// bottom in one narrow column, the poster as its image (DESIGN.md, Fita):
// the numbers, the first film, the milestones, her top 5, who appeared
// most, the year in numbers, her Sessions, and the last film. Her Perfil
// (#627) tells the same story without her Sessions.

type Covers = YearInReviewPage['covers']

/** Her story, with her Sessions on her own page only. */
export type ShownReview = YearStory &
  Partial<Pick<YearInReview, 'sessions' | 'favouriteChoice'>>

export function YearInReviewScreen({
  slug,
  own,
  year,
  page,
}: {
  slug: string
  /** Meu gosto's Dono looking at her own. */
  own: boolean
  year: number
  /** Null when the engine cannot run here. */
  page: YearInReviewPage | null
}) {
  const name = page?.name ?? slug
  return (
    <ImportsFrame back={YEAR_IN_REVIEW.back} backTo={statsPath(slug)}>
      <PageHead
        title={YEAR_IN_REVIEW.title(own, name, year)}
        lead={YEAR_IN_REVIEW.lead(own, name, year)}
      />
      {page === null ? (
        <Alert>{YEAR_IN_REVIEW.unavailable}</Alert>
      ) : page.review.totals.viewings === 0 ? (
        <p className="text-ink-2">{YEAR_IN_REVIEW.empty(own, name, year)}</p>
      ) : (
        <YearStoryView review={page.review} covers={page.covers} />
      )}
    </ImportsFrame>
  )
}

/** The story, read top to bottom. */
export function YearStoryView({
  review,
  covers,
}: {
  review: ShownReview
  covers: Covers
}) {
  const copy = YEAR_IN_REVIEW
  return (
    <div className="mx-auto flex w-full max-w-[480px] flex-col gap-2xl">
      <Tiles totals={review.totals} />
      {review.first && (
        <Chapter id="primeiro" title={copy.first}>
          <Poster film={review.first} covers={covers} />
          <Seen viewing={review.first} year={review.year} />
        </Chapter>
      )}
      {review.milestones.length > 0 && (
        <Chapter id="marcos" title={copy.milestones}>
          <ol className="grid grid-cols-2 gap-lg">
            {review.milestones.map((viewing) => (
              <li key={viewing.count} className="flex flex-col gap-xs">
                <p className="font-display text-meta-strong text-ink">
                  {copy.milestone(viewing.count)}
                </p>
                <Poster film={viewing} covers={covers} />
                <Seen viewing={viewing} year={review.year} />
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
      {review.last && (
        <Chapter id="ultimo" title={copy.last}>
          <Poster film={review.last} covers={covers} />
          <Seen viewing={review.last} year={review.year} />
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
    <Slip id={id} title={title}>
      {children}
    </Slip>
  )
}

const titleOf = (film: { title: string | null; filmId: string }) =>
  film.title ?? film.filmId

const labelOf = (film: StatsFilm) =>
  `${titleOf(film)}${film.year === null ? '' : ` (${film.year})`}`

/** The film's tape, the story's image. */
function Poster({
  film,
  covers,
}: {
  film: { filmId: string; title: string | null }
  covers: Covers
}) {
  return (
    <FilmCover
      poster={covers[film.filmId] ?? null}
      title={titleOf(film)}
      className="w-full max-w-[200px]"
    />
  )
}

/** The film's title and the day she saw it. */
function Seen({ viewing, year }: { viewing: ReviewViewing; year: number }) {
  return (
    <p className="flex flex-col gap-2xs">
      <span className="text-body text-ink">{labelOf(viewing)}</span>
      <span className="text-meta text-ink-2 tabular-nums">
        {shortDate(viewing.date, year)}
      </span>
    </p>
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
              className="w-14"
            />
            <span className="flex min-w-0 flex-col gap-2xs">
              <span className="text-body text-ink">{labelOf(film)}</span>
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
      <dd className="flex flex-col gap-2xs">
        <span className="font-display text-meta-strong text-ink">
          {item.label}
        </span>
        <span className="text-meta text-ink-2 tabular-nums">
          {YEAR_IN_REVIEW.people.films(item.films)}
        </span>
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
      <dl className="grid grid-cols-2 gap-lg">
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
          <Poster
            film={{ filmId: choice.film, title: choice.title }}
            covers={covers}
          />
          <p className="flex flex-col gap-2xs">
            <span className="text-body text-ink">
              {choice.title ?? choice.film}
            </span>
            <span className="text-meta text-ink-2 tabular-nums">
              {choice.rating === null
                ? copy.liked
                : YEAR_IN_REVIEW.rating(choice.rating)}
              {' · '}
              {shortDate(choice.date)}
            </span>
          </p>
        </div>
      )}
    </Chapter>
  )
}
