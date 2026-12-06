import type { ComponentProps } from 'react'
import type { PersonStats, StatsRanking } from '@filmes/engine'
import { importsPath, personPath } from '#/content/paths'
import type { StatsPage } from '#/platform/stats'
import { ImportsFrame } from './imports'
import { BarList } from './kit/bar-list'
import { buttonVariants } from './kit/button-variants'
import { Columns } from './kit/columns'
import { Histogram } from './kit/histogram'
import { PageHead } from './kit/page-head'
import { Slip } from './kit/slip'
import { StatTile } from './kit/stat-tile'
import { Alert } from './person-parts'
import { CalendarSlip } from './stats-calendar'
import { CrowdSlip } from './stats-crowd'
import { ProgressSlip } from './stats-progress'
import { RankingSlip } from './stats-ranking'
import { StatsYearTabs } from './stats-tabs'
import { STATS } from './stats.copy'

// A Pessoa's Estatísticas (#620, map #586), at `/pessoas/<slug>/estatisticas`:
// the year tabs (#621), the tiles (films, hours, directors, countries), the
// calendar, how her Notas spread and stand against IMDb's, the decades,
// each ranking with "Mais vistos / Maior nota", the films she saw more than
// once and the progress on the lists. A section the page does not know is
// skipped, so the engine can add one before the page shows it.

export function StatsScreen({
  slug,
  own,
  page,
}: {
  slug: string
  /** Meu gosto's Dono looking at her own. */
  own: boolean
  /** Null when the engine cannot run here. */
  page: StatsPage | null
}) {
  const name = page?.name ?? slug
  const year = yearOf(page)
  return (
    <ImportsFrame back={STATS.back(own, name)} backTo={personPath(slug, own)}>
      <PageHead
        title={STATS.title(own, name)}
        lead={STATS.lead(own, name, year)}
      />
      {page !== null && (
        <StatsYearTabs
          slug={slug}
          years={page.stats.calendar.years}
          current={year}
          reviewYears={page.reviewYears}
        />
      )}
      {page === null ? (
        <Alert>{STATS.unavailable}</Alert>
      ) : page.stats.totals.films > 0 ? (
        <StatsSections stats={page.stats} year={year} />
      ) : year === null ? (
        <Empty slug={slug} own={own} name={name} />
      ) : (
        <p className="text-ink-2">{STATS.emptyYear(own, name, year)}</p>
      )}
    </ImportsFrame>
  )
}

function Empty({
  slug,
  own,
  name,
}: {
  slug: string
  own: boolean
  name: string
}) {
  return (
    <div className="flex flex-col items-start gap-md">
      <p className="text-ink-2">{STATS.empty(own, name)}</p>
      <a href={importsPath(slug, own)} className={buttonVariants()}>
        {STATS.importLink}
      </a>
    </div>
  )
}

/** The year of the page's tab; null is all time. */
const yearOf = (page: StatsPage | null) =>
  page === null || page.stats.period === 'all' ? null : page.stats.period.year

/** The sections a page shows: her own, or her Perfil's (#627), without
 * the watchlist. */
export type ShownStats = Omit<PersonStats, 'list' | 'progress'> & {
  readonly progress: ComponentProps<typeof ProgressSlip>['progress']
}

/** Every section of the page, in order. */
export function StatsSections({
  stats,
  year,
}: {
  stats: ShownStats
  year: number | null
}) {
  return (
    <>
      <Tiles totals={stats.totals} />
      <CalendarSlip calendar={stats.calendar} year={year} />
      <Ratings ratings={stats.ratings} />
      <CrowdSlip crowd={stats.crowd} />
      <Decades decades={stats.decades} />
      {rankingsOf(stats).map(({ id, title, ranking }) => (
        <RankingSlip key={id} id={id} title={title} ranking={ranking} />
      ))}
      <MostWatched films={stats.mostWatchedFilms} />
      <ProgressSlip
        progress={stats.progress}
        person={stats.person}
        year={year}
      />
    </>
  )
}

function Tiles({ totals }: { totals: ShownStats['totals'] }) {
  const hours = Math.round(totals.minutes / 60)
  const { tiles } = STATS
  return (
    <div className="flex flex-col gap-sm">
      <div className="grid grid-cols-2 gap-sm sm:grid-cols-4">
        <StatTile value={totals.films} label={tiles.films(totals.films)} />
        <StatTile value={hours} label={tiles.hours(hours)} />
        <StatTile
          value={totals.directors}
          label={tiles.directors(totals.directors)}
        />
        <StatTile
          value={totals.countries}
          label={tiles.countries(totals.countries)}
        />
      </div>
      {totals.withoutDuration > 0 && (
        <p className="text-meta text-ink-2">
          {STATS.withoutDuration(totals.withoutDuration)}
        </p>
      )}
    </div>
  )
}

function Ratings({ ratings }: { ratings: PersonStats['ratings'] }) {
  const copy = STATS.ratings
  return (
    <Slip
      id="notas"
      title={copy.title}
      lead={
        ratings.mean === null
          ? copy.none
          : copy.lead(ratings.count, ratings.mean)
      }
    >
      {ratings.count > 0 && (
        <Histogram
          caption={copy.caption}
          counts={ratings.buckets.map((bucket) => bucket.count)}
        />
      )}
    </Slip>
  )
}

function Decades({ decades }: { decades: PersonStats['decades'] }) {
  const copy = STATS.decades
  if (decades.length === 0) return null
  return (
    <Slip id="decadas" title={copy.title}>
      <Columns
        caption={copy.caption}
        head={copy.head}
        items={decades.map((d) => ({
          label: String(d.decade),
          value: d.films,
        }))}
      />
    </Slip>
  )
}

function MostWatched({ films }: { films: PersonStats['mostWatchedFilms'] }) {
  const copy = STATS.mostWatchedFilms
  if (films.length === 0) return null
  return (
    <Slip id="filmes-mais-vistos" title={copy.title}>
      <BarList
        caption={copy.caption}
        items={films.map((film) => ({
          label: `${film.title ?? film.filmId}${film.year === null ? '' : ` (${film.year})`}`,
          value: film.viewings,
        }))}
      />
    </Slip>
  )
}

const isRanking = (value: unknown): value is StatsRanking =>
  typeof value === 'object' &&
  value !== null &&
  Array.isArray((value as Partial<StatsRanking>).mostWatched) &&
  Array.isArray((value as Partial<StatsRanking>).highestRated)

/** The rankings the copy names that the engine returned with films. */
function rankingsOf(stats: ShownStats) {
  const sections: Readonly<Record<string, unknown>> = stats
  return STATS.rankings.flatMap(({ section, part, title }) => {
    const value = sections[section]
    const ranking =
      part === undefined || typeof value !== 'object' || value === null
        ? value
        : (value as Readonly<Record<string, unknown>>)[part]
    return isRanking(ranking) && ranking.mostWatched.length > 0
      ? [
          {
            id: part === undefined ? section : `${section}-${part}`,
            title,
            ranking,
          },
        ]
      : []
  })
}
