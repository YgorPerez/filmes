import { AppLink } from '#/ui/app-link'
import { filmPath } from '#/content/releases-address'
import type { ComponentProps, ReactNode } from 'react'
import type { PersonStats, StatsRanking } from '@filmes/engine'
import {
  importsPath,
  personPath,
  statsPath,
  type StatsKind,
} from '#/content/paths'
import type { StatsPage } from '#/platform/stats'
import { BarList } from './kit/bar-list'
import { buttonClass } from './ds/button-class'
import { Columns } from './kit/columns'
import { Histogram } from './kit/histogram'
import { Screen } from './ds/screen'
import { Panel } from './ds/panel'
import { StatTile } from './kit/stat-tile'
import { Alert } from './person-parts'
import { CalendarSlip } from './stats-calendar'
import { CrowdSlip } from './stats-crowd'
import { ProgressSlip } from './stats-progress'
import {
  CrewSlip,
  StatsTitles,
  RankingSlip,
  RankingViewProvider,
  RankingViewSwitch,
  type ShownRanking,
} from './stats-ranking'
import { telling } from './stats-telling'
import { hasShows } from './stats-kinds'
import { ShowsSections } from './stats-shows'
import { StatsKindTabs, StatsYearTabs } from './stats-tabs'
import { languageName, STATS } from './stats.copy'
import { useBack } from './came-from'
import { YOU_BACK } from './tab-landings.copy'

// A Pessoa's Estatísticas (#620, map #586), at `/pessoas/<slug>/estatisticas`:
// the year tabs (#621), the tiles (films, hours, directors, countries) and
// the progress on the lists right under them (#1455), the calendar, how
// her Notas spread and stand against IMDb's, the decades, each ranking
// under the page's one "Mais vistos / Maior nota" (#1289), the crew's in
// one card (#1455), and the films she saw more than once. A section the page does not know is
// skipped, so the engine can add one before the page shows it. Above the
// year tabs, "Filmes / Séries / Tudo" (#629) picks what it counts, once
// she has a Série de TV.

type StatsScreenProps = {
  slug: string
  /** Meu gosto's Dono looking at her own. */
  own: boolean
  /** Null when the engine cannot run here. */
  page: StatsPage | null
  /** What the page counts (#629); the films unless said. */
  kind?: StatsKind
}

export function StatsScreen({
  slug,
  own,
  page,
  kind = 'films',
}: StatsScreenProps) {
  const name = page?.name ?? slug
  const year = yearOf(page)
  const back = useBack({
    href: own ? YOU_BACK.href : personPath(slug, own),
    label: STATS.back(own, name),
  })
  return (
    <Screen
      title={STATS.title(own, name)}
      lead={STATS.lead(own, name, year)}
      back={back}
      wide
    >
      {page !== null && (
        <PeriodTabs
          stats={page.stats}
          kind={kind}
          kindHref={(k) => statsPath(slug, year, k)}
        >
          <StatsYearTabs
            slug={slug}
            years={page.stats.tabs.years}
            current={year}
            reviewYears={page.reviewYears}
            kind={kind}
          />
        </PeriodTabs>
      )}
      {page === null ? (
        <Alert>{STATS.unavailable}</Alert>
      ) : (
        <StatsBody
          stats={page.stats}
          year={year}
          kind={kind}
          own={own}
          name={name}
          noFilms={
            year === null ? (
              <Empty slug={slug} own={own} name={name} />
            ) : (
              <p className="text-ink-2">{STATS.emptyYear(own, name, year)}</p>
            )
          }
        />
      )}
    </Screen>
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
      <AppLink href={importsPath(slug, own)} className={buttonClass()}>
        {STATS.importLink}
      </AppLink>
    </div>
  )
}

/** The kind switch over the year tabs, once she has a Série de TV or the
 * page counts more than films. */
export function PeriodTabs({
  stats,
  kind,
  kindHref,
  children,
}: {
  stats: Pick<ShownStats, 'tabs'>
  kind: StatsKind
  kindHref: (kind: StatsKind) => string
  children: ReactNode
}) {
  const switchable = kind !== 'films' || stats.tabs.shows
  return (
    <div className="flex flex-col gap-md">
      {switchable && <StatsKindTabs current={kind} href={kindHref} />}
      {children}
    </div>
  )
}

/** The page under the tabs: the films, her Séries de TV, or both, under
 * one "Mais vistos / Maior nota" for all their rankings (#1289). */
export function StatsBody(props: Parameters<typeof KindBody>[0]) {
  return (
    <RankingViewProvider>
      <KindBody {...props} />
    </RankingViewProvider>
  )
}

function KindBody({
  stats,
  year,
  kind,
  own,
  name,
  noFilms,
}: {
  stats: ShownStats
  year: number | null
  kind: StatsKind
  own: boolean
  name: string
  /** What the films say when there are none. */
  noFilms: ReactNode
}) {
  const films = stats.totals.films > 0
  const shows = hasShows(stats.shows)
  const who = own ? null : name
  const noShows = (
    <p className="text-ink-2">{STATS.shows.empty(own, name, year)}</p>
  )
  if (kind === 'films')
    return films ? (
      <StatsSections stats={stats} year={year} who={who} switchHere />
    ) : (
      noFilms
    )
  if (kind === 'shows')
    return shows ? (
      <ShowsSections shows={stats.shows} year={year} switchHere />
    ) : (
      noShows
    )
  if (!films && !shows) return noFilms
  return (
    <AllBody
      stats={stats}
      year={year}
      who={who}
      noFilms={noFilms}
      noShows={noShows}
    />
  )
}

/** "Tudo": the tiles of both, then the films' sections and the séries'. */
function AllBody({
  stats,
  year,
  who,
  noFilms,
  noShows,
}: {
  stats: ShownStats
  year: number | null
  who: string | null
  noFilms: ReactNode
  noShows: ReactNode
}) {
  const films = stats.totals.films > 0
  const shows = hasShows(stats.shows)
  // The one switch goes above the first ranking of the page.
  const filmsSwitch = films && rankingsOf(stats).length > 0
  return (
    <>
      <AllTiles stats={stats} />
      {films ? (
        <StatsSections
          stats={stats}
          year={year}
          who={who}
          switchHere={filmsSwitch}
        />
      ) : (
        noFilms
      )}
      <h2 className="font-display text-row-title text-ink">
        {STATS.shows.title}
      </h2>
      {shows ? (
        <ShowsSections
          shows={stats.shows}
          year={year}
          switchHere={!filmsSwitch}
        />
      ) : (
        noShows
      )}
    </>
  )
}

/** "Tudo": the hours of films and episodes together. */
function AllTiles({ stats }: { stats: ShownStats }) {
  const hours = Math.round((stats.totals.minutes + stats.shows.minutes) / 60)
  const { tiles } = STATS
  return (
    <div className="grid grid-cols-3 gap-sm">
      <StatTile value={hours} label={STATS.all.hours(hours)} />
      <StatTile
        value={stats.totals.films}
        label={tiles.films(stats.totals.films)}
      />
      <StatTile
        value={stats.shows.episodes}
        label={STATS.shows.tiles.episodes(stats.shows.episodes)}
      />
    </div>
  )
}

/** The year of the page's tab; null is all time. */
const yearOf = (page: StatsPage | null) =>
  page === null || page.stats.period === 'all' ? null : page.stats.period.year

/** The sections a page shows: her own, or her Perfil's (#627), without
 * the watchlist. */
export type ShownStats = Omit<PersonStats, 'list' | 'progress' | 'kind'> & {
  readonly progress: ComponentProps<typeof ProgressSlip>['progress']
}

/** Every section of the page, in order. */
function StatsSections({
  stats,
  year,
  who,
  switchHere,
}: {
  stats: ShownStats
  year: number | null
  /** Whose page it is, by name; null is the one looking (#1428). */
  who: string | null
  /** Whether the page's one switch goes above these rankings. */
  switchHere: boolean
}) {
  const rankings = rankingsOf(stats)
  return (
    <>
      <Tiles totals={stats.totals} />
      <ProgressSlip
        progress={stats.progress}
        person={stats.person}
        year={year}
        own={who === null}
      />
      <CalendarSlip calendar={stats.calendar} year={year} />
      <Ratings ratings={stats.ratings} />
      <CrowdSlip crowd={stats.crowd} who={who} />
      <Decades decades={stats.decades} />
      {switchHere && rankings.length > 0 && <RankingViewSwitch />}
      <Rankings rankings={rankings} />
      <MostWatched films={stats.mostWatchedFilms} />
    </>
  )
}

/** Whether a ranking is a part of the crew, which share one card. */
const isCrew = (ranking: ShownRanking) => ranking.id.startsWith('crew-')

/** The rankings in order, the crew's in one card where its first was
 * (#1455); a lone part of the crew keeps its own. */
function Rankings({ rankings }: { rankings: readonly ShownRanking[] }) {
  const crew = rankings.filter(isCrew)
  return rankings.map((one) => {
    if (crew.length > 1 && isCrew(one))
      return one === crew[0] ? <CrewSlip key="crew" parts={crew} /> : null
    return (
      <RankingSlip
        key={one.id}
        id={one.id}
        title={one.title}
        ranking={one.ranking}
      />
    )
  })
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
    <Panel
      id="notas"
      title={copy.title}
      lead={
        ratings.mean === null
          ? copy.none(ratings.showRatings)
          : copy.lead(ratings.count, ratings.mean, ratings.showRatings)
      }
    >
      {ratings.count > 0 && (
        <Histogram
          caption={copy.caption}
          counts={ratings.buckets.map((bucket) => bucket.count)}
        />
      )}
    </Panel>
  )
}

function Decades({ decades }: { decades: PersonStats['decades'] }) {
  const copy = STATS.decades
  if (decades.length === 0) return null
  return (
    <Panel id="decadas" title={copy.title}>
      <Columns
        caption={copy.caption}
        head={copy.head}
        slot={48}
        items={decades.map((d) => ({
          label: String(d.decade),
          value: d.films,
          details: (
            <StatsTitles titles={d.titles} search={{ decada: d.decade }} />
          ),
        }))}
      />
    </Panel>
  )
}

function MostWatched({ films }: { films: PersonStats['mostWatchedFilms'] }) {
  const copy = STATS.mostWatchedFilms
  if (films.length === 0) return null
  return (
    <Panel id="filmes-mais-vistos" title={copy.title}>
      <BarList
        caption={copy.caption}
        items={films.map((film) => ({
          label: `${film.title ?? film.filmId}${film.year === null ? '' : ` (${film.year})`}`,
          value: film.viewings,
          href: filmPath(film.filmId),
        }))}
      />
    </Panel>
  )
}

const isRanking = (value: unknown): value is StatsRanking =>
  typeof value === 'object' &&
  value !== null &&
  Array.isArray((value as Partial<StatsRanking>).mostWatched) &&
  Array.isArray((value as Partial<StatsRanking>).highestRated)

/** The languages as one says them: "hindi", not "língua hindi" (#1044). */
const spoken = (ranking: StatsRanking): StatsRanking => {
  const say = (items: StatsRanking['mostWatched']) =>
    items.map((item) => ({ ...item, label: languageName(item.label) }))
  return {
    ...ranking,
    mostWatched: say(ranking.mostWatched),
    highestRated: say(ranking.highestRated),
  }
}

/** The rankings the copy names that the engine returned with films,
 * without those where every item has one film (#1289). */
function rankingsOf(stats: ShownStats): ShownRanking[] {
  const sections: Readonly<Record<string, unknown>> = stats
  return STATS.rankings.flatMap(({ section, part, title }) => {
    const value = sections[section]
    const ranking =
      part === undefined || typeof value !== 'object' || value === null
        ? value
        : (value as Readonly<Record<string, unknown>>)[part]
    return isRanking(ranking) && telling(ranking)
      ? [
          {
            id: part === undefined ? section : `${section}-${part}`,
            title,
            ranking: section === 'languages' ? spoken(ranking) : ranking,
          },
        ]
      : []
  })
}
