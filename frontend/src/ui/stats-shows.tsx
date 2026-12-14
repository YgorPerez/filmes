import { AppLink } from '#/ui/app-link'
import { filmPath } from '#/content/releases-address'
import type { StatsShows } from '@filmes/engine'
import { BarList } from './kit/bar-list'
import { Columns } from './kit/columns'
import { Panel } from './ds/panel'
import { StatTile } from './kit/stat-tile'
import { RankingSlip, RankingViewSwitch } from './stats-ranking'
import { telling } from './stats-telling'
import { monthName, STATS } from './stats.copy'

type ShowsSectionsProps = {
  shows: StatsShows
  /** The year of the tab; null is all time. */
  year: number | null
  /** Whether the page's one "Mais vistos / Maior nota" (#1289) goes above
   * these rankings. */
  switchHere?: boolean
}

// Her Séries de TV in the Estatísticas (#629, map #586), apart from the
// films: how many shows and episodes, the hours of episodes, the shows
// started and finished, episodes per month (a year) or per year (all
// time), the shows with the most episodes, the creators and the genres
// (a list where every count is 1 left out, #1289).
// The page shows them under "Séries" and "Tudo".

export function ShowsSections({
  shows,
  year,
  switchHere = false,
}: ShowsSectionsProps) {
  const copy = STATS.shows
  const creators = telling(shows.creators)
  const genres = telling(shows.genres)
  return (
    <>
      <ShowTiles shows={shows} year={year} />
      <Periods shows={shows} year={year} />
      {shows.mostWatched.length > 0 && (
        <Panel id="series-mais-vistas" title={copy.mostWatched}>
          <BarList
            caption={copy.mostWatchedCaption}
            items={shows.mostWatched.map((show) => ({
              label: copy.label(
                show.title ?? show.showId,
                show.year,
                show.endYear,
              ),
              value: show.episodes,
              href: filmPath(show.showId),
            }))}
          />
        </Panel>
      )}
      <Finished shows={shows} />
      {switchHere && (creators || genres) && <RankingViewSwitch />}
      {creators && (
        <RankingSlip
          id="series-criadores"
          title={copy.creators}
          ranking={shows.creators}
          unit={copy.unit}
        />
      )}
      {genres && (
        <RankingSlip
          id="series-generos"
          title={copy.genres}
          ranking={shows.genres}
          unit={copy.unit}
        />
      )}
    </>
  )
}

/** The séries she finished, each with its day. */
function Finished({ shows }: { shows: ShowsSectionsProps['shows'] }) {
  const copy = STATS.shows
  if (shows.finished.length === 0) return null
  return (
    <Panel id="series-terminadas" title={copy.finished}>
      <ul className="flex flex-col gap-sm">
        {shows.finished.map((show) => (
          <li key={show.showId} className="flex flex-col gap-2xs">
            <AppLink
              href={filmPath(show.showId)}
              className="wrap-anywhere text-body text-ink underline"
            >
              {show.title ?? show.showId}
            </AppLink>
            <span className="text-meta text-ink-2 tabular-nums">
              {copy.finishedOn(show.date)}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function ShowTiles({
  shows,
  year,
}: {
  shows: StatsShows
  year: number | null
}) {
  const { tiles } = STATS.shows
  const hours = Math.round(shows.minutes / 60)
  return (
    <div className="flex flex-col gap-sm">
      <div className="grid grid-cols-2 gap-sm sm:grid-cols-4">
        <StatTile value={shows.shows} label={tiles.shows(shows.shows)} />
        <StatTile
          value={shows.episodes}
          label={tiles.episodes(shows.episodes)}
        />
        <StatTile value={hours} label={tiles.hours(hours)} />
        <StatTile
          value={shows.finished.length}
          label={tiles.finished(shows.finished.length)}
        />
      </div>
      <p className="text-meta text-ink-2">
        {STATS.shows.started(shows.started, year)}
        {shows.withoutDuration > 0 &&
          ` ${STATS.shows.withoutDuration(shows.withoutDuration)}`}
      </p>
    </div>
  )
}

function Periods({ shows, year }: { shows: StatsShows; year: number | null }) {
  const copy = STATS.shows
  const byMonth = year !== null
  const items = byMonth
    ? shows.months.map((m) => ({
        label: monthName(m.month),
        value: m.episodes,
      }))
    : shows.years.map((y) => ({ label: String(y.year), value: y.episodes }))
  if (items.every((item) => item.value === 0)) return null
  return (
    <Panel id="episodios" title={byMonth ? copy.months : copy.years}>
      <Columns
        caption={byMonth ? copy.months : copy.years}
        head={byMonth ? copy.monthsHead : copy.yearsHead}
        items={items}
      />
    </Panel>
  )
}
