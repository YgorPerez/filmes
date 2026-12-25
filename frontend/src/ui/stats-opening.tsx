import { Button } from './ds/button'
import { CHIP_STRIP } from './ds/button-class'
import type { StatsKind } from '@filmes/finder/stats-kind'
import { useRouterState } from '@tanstack/react-router'
import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useState,
  type ReactNode,
} from 'react'
import {
  behindBar,
  nameOfBar,
  STATS_KINDS,
  STATS_PAGE,
  STATS_ROW,
  statsPage,
  statsSections,
  type StatsBar,
  type StatsChart,
  type StatsCount,
  type StatsPage,
  type StatsSection,
  type StatsView,
} from '@filmes/finder/stats-page'
import type { StatsTrend } from '@filmes/finder/stats-trend'
import type { StatsOpening } from '#/platform/stats'
import { Avatar } from './ds/avatar'
import { cx } from './ds/cx'
import { Icon } from './ds/icons'
import { Segmented } from './ds/segmented'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { ChartTable } from './ds/stat-tile'
import { TapChart } from './ds/tap-chart'
import { TmdbImage } from './ds/tmdb-image'
import { useKeptChoice } from './kept-choice'
import { AllTitles, Behind } from './stats-behind'
import { Most, Progress, Rankings } from './stats-lists'
import { useTitles, type StatsSource } from './stats-titles'
import { Seat, YearChoice } from './stats-years'

// The Estatísticas (#3193, #3194, spec #3166, D26): what to count and the year, the time she spent over her own
// posters, the counts, when she watched, her Notas, who and what appears most (`stats-lists.tsx`), her Notas against
// IMDb's, what she saw most and her progress. One gesture everywhere: choosing a number, a bar or a day
// shows the posters behind it right there, and "Ver todos" opens the whole list. What is on the page and its words
// come from `packages/finder/stats-page.ts`, which the app reads too; this file only draws it.

/** The time in front of the screen, over the posters she liked most;
 * opens everything she saw. */
export function Time({
  time,
  source,
  of = 'total',
  caption = STATS_PAGE.everything,
}: {
  time: StatsPage['time']
  source: StatsSource
  /** What it opens, and its name. */
  of?: string
  caption?: string
}) {
  const [all, setAll] = useState(false)
  const { titles } = useTitles(source, of)
  const wall = titles
    .flatMap(({ id, poster }) => (poster ? [{ id, poster }] : []))
    .slice(0, STATS_ROW)
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="cover"
        aria-haspopup="dialog"
        onClick={() => setAll(true)}
        data-theme="dark"
      >
        <span className="relative isolate flex min-h-44 w-full flex-col items-start justify-end overflow-hidden rounded-md bg-raised p-4 min-[900px]:min-h-60">
          {wall.length > 0 && <Wall titles={wall} />}
          <span className="text-display-wide tabular-nums">{time.value}</span>
          <span className="flex w-full items-center justify-between gap-3 text-body-l">
            {time.label}
            <span className="text-control-m">{STATS_PAGE.all}</span>
          </span>
        </span>
      </Button>
      {time.note !== null && (
        <p className="text-caption text-fg-2">{time.note}</p>
      )}
      <AllTitles
        source={source}
        of={of}
        caption={caption}
        open={all}
        onClose={() => setAll(false)}
      />
    </div>
  )
}

/** Her posters behind the time, and the shade its words stand on. */
function Wall({
  titles,
}: {
  titles: readonly { id: string; poster: string }[]
}) {
  return (
    <>
      <span
        aria-hidden="true"
        className="absolute inset-0 -z-2 flex justify-start"
      >
        {titles.map(({ id, poster }) => (
          <TmdbImage
            key={id}
            src={poster}
            alt=""
            kind="poster"
            sizes="160px"
            load="eager"
            className="h-full min-w-20 flex-1 object-cover min-[900px]:min-w-0"
          />
        ))}
      </span>
      <span aria-hidden="true" className="wall-shade absolute inset-0 -z-1" />
    </>
  )
}

/** Numbers as tiles, and what is behind the chosen one under them; the
 * same one again closes it. */
export function Counts({
  label,
  counts,
  source,
  wide = false,
}: {
  label: string
  counts: readonly StatsCount[]
  source: StatsSource
  /** Two to a line on a phone, for the longer words. */
  wide?: boolean
}) {
  const [chosen, setChosen] = useKeptChoice<string | null>(label, null)
  const open = counts.find(({ key }) => key === chosen)
  if (counts.length === 0) return null
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div
        role="group"
        aria-label={label}
        className={cx(
          'grid gap-2 font-ui',
          wide
            ? 'grid-cols-2 min-[600px]:grid-cols-4 min-[900px]:grid-cols-2'
            : 'auto-cols-fr grid-flow-col',
        )}
      >
        {counts.map((count) =>
          count.still ? (
            <div
              key={count.key}
              className={cx(
                tileClass(wide),
                'min-h-14 rounded-md border-(length:--border-width-stroke) border-line bg-raised text-fg',
              )}
            >
              <CountWords count={count} on={false} />
            </div>
          ) : (
            <CountTile
              key={count.key}
              count={count}
              wide={wide}
              on={count.key === chosen}
              onToggle={() =>
                setChosen(count.key === chosen ? null : count.key)
              }
            />
          ),
        )}
      </div>
      {open && (
        <Behind
          source={source}
          of={open.key}
          caption={open.caption}
          detail={open.detail}
        />
      )}
    </div>
  )
}

const tileClass = (wide: boolean) =>
  cx(
    'flex w-full min-w-0 px-1.5 py-2',
    wide
      ? 'items-center gap-2 px-3 text-left'
      : 'flex-col items-center justify-center gap-0.5 text-center',
  )

function CountWords({ count, on }: { count: StatsCount; on: boolean }) {
  return (
    <>
      <span className="text-title-m tabular-nums">{count.value}</span>
      <span
        className={cx(
          'flex min-w-0 items-center gap-1 text-caption',
          on ? 'font-bold' : 'text-fg-2',
        )}
      >
        {count.label}
        {on && (
          <Icon name="chevronDown" size={14} className="shrink-0 rotate-180" />
        )}
      </span>
    </>
  )
}

function CountTile({
  count,
  wide,
  on,
  onToggle,
}: {
  count: StatsCount
  wide: boolean
  on: boolean
  onToggle: () => void
}) {
  return (
    <Button
      variant="card"
      aria-expanded={on}
      aria-label={count.caption}
      onClick={onToggle}
      className="min-h-14"
    >
      <span className={tileClass(wide)}>
        <CountWords count={count} on={on} />
      </span>
    </Button>
  )
}

/** The view shown and the part chosen in it; each view keeps its own. */
function useChart(id: string, chart: StatsChart) {
  const [shown, show] = useKeptChoice<string | null>(`${id} view`, null)
  const [picked, setPicked] = useKeptChoice<Readonly<Record<string, string>>>(
    id,
    {},
  )
  const view = chart.views.find((one) => one.id === shown) ?? chart.views[0]
  const chosen = picked[view.id] ?? view.chosen
  return {
    view,
    chosen,
    bar: view.bars.find(({ key }) => key === chosen),
    show,
    pick: (key: string) => setPicked({ ...picked, [view.id]: key }),
  }
}

function ChartHead({
  id,
  chart,
}: {
  id: string
  chart: Pick<StatsChart, 'title' | 'lead'>
}) {
  return (
    <div className="flex flex-col gap-1">
      <h2 id={id} className="text-title-m text-fg">
        {chart.title}
      </h2>
      {chart.lead !== null && (
        <p className="text-caption text-fg-2">{chart.lead}</p>
      )}
    </div>
  )
}

/** A chart, its ways to look at it, and what is behind the chosen part. */
export function Chart({
  id,
  chart,
  source,
  children,
}: {
  id: string
  chart: StatsChart
  source: StatsSource
  children?: ReactNode
}) {
  const titleId = useId()
  const { view, chosen, bar, show, pick } = useChart(id, chart)
  return (
    <section
      id={id}
      aria-labelledby={titleId}
      className="flex min-w-0 scroll-mt-4 flex-col gap-group"
    >
      <ChartHead id={titleId} chart={chart} />
      {chart.views.length > 1 && (
        <div className="max-w-md">
          <Segmented
            label={STATS_PAGE.views}
            options={chart.views.map((one) => ({
              value: one.id,
              label: one.label,
            }))}
            value={view.id}
            onChange={show}
          />
        </div>
      )}
      <TapChart
        key={view.id}
        view={view}
        name={
          chart.views.length > 1 ? `${chart.title}: ${view.label}` : chart.title
        }
        chosen={chosen}
        onChoose={pick}
      />
      {bar && view.people && <Said people={view.people} bar={bar} />}
      {bar &&
        behindBar(bar).map(({ of, caption }) => (
          <Behind
            key={of}
            source={source}
            of={of}
            caption={caption}
            detail={bar.detail}
          />
        ))}
      {children}
    </section>
  )
}

/** Whose bars they are and what each has in the chosen one; a screen reader
 * has it in the bar's name. */
function Said({
  people,
  bar,
}: {
  people: NonNullable<StatsView['people']>
  bar: StatsBar
}) {
  return (
    <div
      aria-hidden="true"
      className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-body-m text-fg"
    >
      <span className="font-bold">{nameOfBar(bar)}</span>
      {people.map((person, i) => (
        <span key={person.key} className="flex items-center gap-1.5">
          <Avatar person={person} named />
          {person.name}
          <span className="font-bold tabular-nums">{bar.parts?.[i]?.said}</span>
        </span>
      ))}
    </div>
  )
}

const TrendLine = lazy(() => import('./ds/trend-line'))

/** Whether the element the ref is on has been on screen. */
function useSeen() {
  const [node, setNode] = useState<Element | null>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    if (!node || seen) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setSeen(true)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [node, seen])
  return [setNode, seen] as const
}

/** The month's words, the names of the lines, the drawing, the slider and the
 * months under it, each as tall as in `trend-line.tsx`. A screen reader has the
 * table meanwhile. */
function TrendSkeleton() {
  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex flex-col gap-1.5">
        <SkeletonText width="70%" className="min-h-11 text-body-m" />
        <SkeletonText width="40%" className="text-caption" />
        <Skeleton shape="md" className="h-36" />
      </div>
      <div className="min-h-control" />
      <SkeletonText width="100%" className="text-caption" />
    </div>
  )
}

/** The line of each month (#3494), drawn by a file that loads once it is on
 * screen; its table is there from the start. */
function Trend({ id, trend }: { id: string; trend: StatsTrend }) {
  const titleId = useId()
  const [box, seen] = useSeen()
  const [at, choose] = useKeptChoice(id, trend.months.length - 1)
  return (
    <section
      id={id}
      aria-labelledby={titleId}
      className="flex min-w-0 scroll-mt-4 flex-col gap-group"
    >
      <ChartHead id={titleId} chart={trend} />
      <figure
        ref={box}
        data-chart
        className="m-0 flex min-w-0 flex-col gap-1.5"
      >
        {seen ? (
          <Suspense fallback={<TrendSkeleton />}>
            <TrendLine
              trend={trend}
              name={trend.title}
              at={at}
              onChoose={choose}
            />
          </Suspense>
        ) : (
          <TrendSkeleton />
        )}
        <ChartTable caption={trend.title} head={trend.head} rows={trend.rows} />
      </figure>
    </section>
  )
}

/** Every section of the page, in its order. */
export function StatsSections({
  opening,
  subject,
  ...asking
}: {
  opening: StatsOpening
  /** Tells one page's lists from another's: a Pessoa's own from her
   * Perfil's. */
  subject: string
} & Pick<StatsSource, 'scope' | 'readTitles' | 'readEntries'>) {
  const { scope } = asking
  const page = statsPage(opening.values, scope)
  const source: StatsSource = {
    ...asking,
    key: [subject, scope.kind, String(scope.year)],
    first: opening,
  }
  return (
    <>
      <Opening page={page} source={source} />
      <Sections sections={statsSections(page)} page={page} source={source} />
    </>
  )
}

/** The time over her posters, and the counts under it. */
export function Opening({
  page,
  source,
}: {
  page: StatsPage
  source: StatsSource
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Time time={page.time} source={source} />
      <Counts label={STATS_PAGE.counts} counts={page.counts} source={source} />
    </div>
  )
}

/** Charts and what she saw most stand two to a line on a wide page; the
 * lists and the progress take the whole of it. */
const isHalf = ({ section }: StatsSection) =>
  section === 'chart' || section === 'most'

/** The sections in their order, the halves next to each other in pairs. */
export function Sections({
  sections,
  page,
  source,
}: {
  sections: readonly StatsSection[]
  page: StatsPage
  source: StatsSource
}) {
  const lines: StatsSection[][] = []
  for (const one of sections) {
    const line = lines.at(-1)
    if (line?.[0] && isHalf(line[0]) && isHalf(one)) line.push(one)
    else lines.push([one])
  }
  return lines.map((line) => {
    const drawn = line.map((one) => (
      <OneSection key={one.id} one={one} page={page} source={source} />
    ))
    const [first] = line
    return first && isHalf(first) ? (
      <div key={first.id} className={SIDE_BY_SIDE}>
        {drawn}
      </div>
    ) : (
      drawn
    )
  })
}

function OneSection({
  one,
  page,
  source,
}: {
  one: StatsSection
  page: StatsPage
  source: StatsSource
}) {
  if (one.section === 'rankings')
    return <Rankings page={page} source={source} />
  if (one.section === 'most') return <Most most={page.most} source={source} />
  if (one.section === 'progress') return <Progress source={source} />
  if (one.section === 'trend') return <Trend id={one.id} trend={one.trend} />
  return (
    <Chart id={one.id} chart={one.chart} source={source}>
      <Counts wide label={one.label} counts={one.counts} source={source} />
    </Chart>
  )
}

export const SIDE_BY_SIDE =
  'grid min-w-0 grid-cols-1 items-start gap-section min-[900px]:grid-cols-2'

/** Tudo, Filmes, Séries and Anime, then the years, each its own address. */
export function StatsChoice({
  kind,
  year,
  years,
  hrefOf,
}: {
  kind: StatsKind
  year: number | null
  /** What the page offers, in order; null is Sempre. */
  years: readonly (number | null)[]
  hrefOf: (year: number | null, kind: StatsKind) => string
}) {
  // The page before stays while the next one comes: a choice made meanwhile
  // goes with the one on its way.
  const going = useRouterState({
    select: ({ isLoading, location }) => (isLoading ? location.href : null),
  })
  const asked = STATS_KINDS.flatMap((one) =>
    years.map((of) => ({ kind: one.kind, year: of })),
  ).find((cut) => hrefOf(cut.year, cut.kind) === going) ?? { kind, year }
  return (
    <div className="flex flex-col gap-2">
      <nav aria-label={STATS_PAGE.kinds} className={CHIP_STRIP}>
        {STATS_KINDS.map((one) => (
          <Seat
            key={one.kind}
            href={hrefOf(asked.year, one.kind)}
            on={one.kind === kind}
          >
            {one.label}
          </Seat>
        ))}
      </nav>
      <YearChoice
        year={year}
        years={years}
        hrefOf={(one) => hrefOf(one, asked.kind)}
      />
    </div>
  )
}
