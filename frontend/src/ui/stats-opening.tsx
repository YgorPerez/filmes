import { useInfiniteQuery } from '@tanstack/react-query'
import { useCallback, useId, useState, type ReactNode } from 'react'
import { shortDate } from '@filmes/finder/dates'
import { seenStamp } from '@filmes/finder/title-card'
import {
  STATS_KINDS,
  STATS_PAGE,
  statsPage,
  type StatsChart,
  type StatsCount,
  type StatsKind,
  type StatsPage,
  type StatsScope,
} from '@filmes/finder/stats-page'
import { titlePath } from '#/content/paths'
import type { StatsOpening, StatsPoster, StatsPosters } from '#/platform/stats'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { cx } from './ds/cx'
import { CARD_LINK, SeenSeal } from './ds/finder-card'
import { Icon } from './ds/icons'
import { Poster } from './ds/poster'
import { Segmented } from './ds/segmented'
import { Sheet } from './ds/sheet'
import { Skeleton } from './ds/skeleton'
import { TapChart } from './ds/tap-chart'
import { TmdbImage } from './ds/tmdb-image'
import { LoadMore, useNearEnd } from './ds/virtual-grid'
import { usePosterImage } from './poster-grid'
import { HEAD_ACTION } from './profile-top'

// The top of the Estatísticas (#3193, spec #3166, D26): what to count and the year, the time she spent over her own
// posters, the counts, when she watched and her Notas. One gesture everywhere: choosing a number, a bar or a day
// shows the posters behind it right there, and "Ver todos" opens the whole list. What is on the page and its words
// come from `packages/finder/stats-page.ts`, which the app reads too; this file only draws it.

/** Where the titles behind a value come from: the ones that came with the
 * page, then the server, a page at a time. */
export interface TitlesSource {
  /** Whose they are, the kind and the year. */
  readonly key: readonly string[]
  readonly first: StatsOpening['titles']
  readonly read: (of: string, offset: number) => Promise<StatsPosters | null>
}

function useTitles({ key, first, read }: TitlesSource, of: string) {
  const here = first[of]
  const query = useInfiniteQuery({
    queryKey: ['stats-titles', ...key, of],
    queryFn: async ({ pageParam }) => {
      const page = await read(of, pageParam)
      if (page === null) throw new Error('titles unavailable')
      return page
    },
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const read = pages.reduce((sum, page) => sum + page.titles.length, 0)
      return last.titles.length > 0 && read < last.total ? read : undefined
    },
    initialData: here && { pages: [here], pageParams: [0] },
    // A page that did not wait for its posters asks for them once.
    staleTime: here?.late ? 0 : Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
    retry: 1,
  })
  return {
    query,
    total: query.data?.pages[0]?.total ?? null,
    titles: query.data?.pages.flatMap((page) => page.titles) ?? [],
  }
}

const nameOf = (title: StatsPoster) =>
  [
    title.title ?? STATS_PAGE.outside,
    title.rating === null ? null : seenStamp(title.rating),
    title.day === null ? null : shortDate(title.day),
  ]
    .filter((part) => part !== null)
    .join(', ')

function TitlePoster({
  title,
  sizes,
  day = false,
}: {
  title: StatsPoster
  sizes: string
  /** Says the day under the poster. */
  day?: boolean
}) {
  return (
    <AppLink
      href={titlePath(title.id, title.kind)}
      aria-label={nameOf(title)}
      className={CARD_LINK}
    >
      <span aria-hidden="true" className="@container relative block">
        <Poster
          src={title.poster}
          title={title.title ?? STATS_PAGE.outside}
          sizes={sizes}
        />
        {title.rating !== null && (
          <span className="absolute bottom-1.5 left-1.5 flex">
            <SeenSeal mark={title.rating} />
          </span>
        )}
      </span>
      {day && title.day !== null && (
        <span
          aria-hidden="true"
          className="mt-1.5 block text-caption text-fg-2 tabular-nums"
        >
          {shortDate(title.day)}
        </span>
      )}
    </AppLink>
  )
}

/** How many posters stand in a row before "Ver todos". */
const ROW = 12
/** What a phone shows of the row at once. */
const IN_SIGHT = 3
const TILE = 'w-20 shrink-0 min-[600px]:w-24'

/** The posters behind the value chosen, its name over them. */
function Behind({
  source,
  of,
  caption,
  detail,
}: {
  source: TitlesSource
  of: string
  caption: string
  detail: string | null
}) {
  const [all, setAll] = useState(false)
  const { query, total, titles } = useTitles(source, of)
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <p aria-live="polite" className="text-body-m text-fg">
          {caption}
          {detail !== null && (
            <span className="block text-caption text-fg-2">{detail}</span>
          )}
        </p>
        {total !== null && total > IN_SIGHT && (
          <Button
            variant="quiet"
            aria-haspopup="dialog"
            aria-label={STATS_PAGE.allOf(caption)}
            onClick={() => setAll(true)}
            className={HEAD_ACTION}
          >
            {STATS_PAGE.all}
          </Button>
        )}
      </div>
      {query.isError && titles.length === 0 ? (
        <p className="flex flex-wrap items-center gap-x-3 text-body-m text-fg-2">
          {STATS_PAGE.pages.failed}
          <Button variant="quiet" onClick={() => void query.refetch()}>
            {STATS_PAGE.pages.retry}
          </Button>
        </p>
      ) : (
        <ul
          key={of}
          aria-label={caption}
          aria-busy={query.isPending}
          className="scrollbar-pointer -mx-1 -my-1 flex gap-2 overflow-x-auto p-1"
        >
          {query.isPending
            ? [0, 1, 2, 3].map((n) => (
                <li key={n} className={TILE}>
                  <Skeleton shape="md" className="aspect-[2/3] w-full" />
                </li>
              ))
            : titles.slice(0, ROW).map((title) => (
                <li key={title.id} className={TILE}>
                  <TitlePoster
                    title={title}
                    sizes="(min-width: 600px) 96px, 80px"
                  />
                </li>
              ))}
        </ul>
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

/** The whole list behind a value, as posters with the day under each. */
function AllTitles({
  source,
  of,
  caption,
  open,
  onClose,
}: {
  source: TitlesSource
  of: string
  caption: string
  open: boolean
  onClose: () => void
}) {
  return (
    <Sheet open={open} onClose={onClose} title={caption} size="tall">
      {open && <AllList source={source} of={of} caption={caption} />}
    </Sheet>
  )
}

function AllList({
  source,
  of,
  caption,
}: {
  source: TitlesSource
  of: string
  caption: string
}) {
  const { query, titles } = useTitles(source, of)
  const { hasNextPage, isError, fetchNextPage } = query
  const more = useCallback(() => void fetchNextPage(), [fetchNextPage])
  const end = useNearEnd(hasNextPage && !isError ? more : undefined)
  const sizes = usePosterImage()
  return (
    <div className="flex flex-col gap-4 pb-4">
      <ul
        aria-label={caption}
        className="grid grid-cols-3 gap-3 min-[560px]:grid-cols-4"
      >
        {titles.map((title) => (
          <li key={title.id} className="min-w-0">
            <TitlePoster title={title} sizes={sizes} day />
          </li>
        ))}
      </ul>
      {(hasNextPage || isError) && (
        // Another end after each page: one still near then calls the next.
        <div key={titles.length} ref={end}>
          <LoadMore
            loading={query.isFetchingNextPage}
            failed={isError}
            words={STATS_PAGE.pages}
            onMore={more}
          />
        </div>
      )}
    </div>
  )
}

/** The time in front of the screen, over the posters she liked most;
 * opens everything she saw. */
function Time({
  time,
  source,
}: {
  time: StatsPage['time']
  source: TitlesSource
}) {
  const [all, setAll] = useState(false)
  const { titles } = useTitles(source, 'total')
  const wall = titles.flatMap(({ poster }) => poster ?? []).slice(0, ROW)
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setAll(true)}
        data-theme="dark"
        className="relative isolate flex min-h-44 w-full cursor-pointer flex-col items-start justify-end overflow-hidden rounded-md bg-raised p-4 text-left font-ui text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink min-[900px]:min-h-60"
      >
        {wall.length > 0 && (
          <>
            <span
              aria-hidden="true"
              className="absolute inset-0 -z-2 flex justify-start"
            >
              {wall.map((poster) => (
                <TmdbImage
                  key={poster}
                  src={poster}
                  alt=""
                  kind="poster"
                  sizes="160px"
                  load="eager"
                  className="h-full min-w-20 flex-1 object-cover min-[900px]:min-w-0"
                />
              ))}
            </span>
            <span
              aria-hidden="true"
              className="wall-shade absolute inset-0 -z-1"
            />
          </>
        )}
        <span className="text-display-wide tabular-nums">{time.value}</span>
        <span className="flex w-full items-center justify-between gap-3 text-body-l">
          {time.label}
          <span className="text-control-m">{STATS_PAGE.all}</span>
        </span>
      </button>
      {time.note !== null && (
        <p className="text-caption text-fg-2">{time.note}</p>
      )}
      <AllTitles
        source={source}
        of="total"
        caption={STATS_PAGE.everything}
        open={all}
        onClose={() => setAll(false)}
      />
    </div>
  )
}

/** Numbers as tiles, and what is behind the chosen one under them; the
 * same one again closes it. */
function Counts({
  label,
  counts,
  source,
  wide = false,
}: {
  label: string
  counts: readonly StatsCount[]
  source: TitlesSource
  /** Two to a line on a phone, for the longer words. */
  wide?: boolean
}) {
  const [chosen, setChosen] = useState<string | null>(null)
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
        {counts.map((count) => (
          <button
            key={count.key}
            type="button"
            aria-expanded={count.key === chosen}
            aria-label={count.caption}
            onClick={() => setChosen(count.key === chosen ? null : count.key)}
            className={cx(
              'flex min-h-14 min-w-0 cursor-pointer rounded-md border-(length:--border-width-stroke) border-line bg-raised px-1.5 py-2 text-fg hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink aria-expanded:border-brand aria-expanded:bg-brand-tint',
              wide
                ? 'items-center gap-2 px-3 text-left'
                : 'flex-col items-center justify-center gap-0.5 text-center',
            )}
          >
            <span className="text-title-m tabular-nums">{count.value}</span>
            <span
              className={cx(
                'flex min-w-0 items-center gap-1 text-caption',
                count.key === chosen ? 'font-bold' : 'text-fg-2',
              )}
            >
              {count.label}
              {count.key === chosen && (
                <Icon
                  name="chevronDown"
                  size={14}
                  className="shrink-0 rotate-180"
                />
              )}
            </span>
          </button>
        ))}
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

/** A chart, its ways to look at it, and what is behind the chosen part. */
function Chart({
  id,
  chart,
  source,
  children,
}: {
  id: string
  chart: StatsChart
  source: TitlesSource
  children?: ReactNode
}) {
  const titleId = useId()
  const [shown, setShown] = useState(chart.views[0].id)
  const [picked, setPicked] = useState<Readonly<Record<string, string>>>({})
  const view = chart.views.find((one) => one.id === shown) ?? chart.views[0]
  const chosen = picked[view.id] ?? view.chosen
  const bar = view.bars.find(({ key }) => key === chosen)
  return (
    <section
      id={id}
      aria-labelledby={titleId}
      className="flex min-w-0 scroll-mt-4 flex-col gap-group"
    >
      <div className="flex flex-col gap-1">
        <h2 id={titleId} className="text-title-m text-fg">
          {chart.title}
        </h2>
        {chart.lead !== null && (
          <p className="text-caption text-fg-2">{chart.lead}</p>
        )}
      </div>
      {chart.views.length > 1 && (
        <div className="max-w-md">
          <Segmented
            label={STATS_PAGE.views}
            options={chart.views.map((one) => ({
              value: one.id,
              label: one.label,
            }))}
            value={view.id}
            onChange={setShown}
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
        onChoose={(key) => setPicked({ ...picked, [view.id]: key })}
      />
      {bar && (
        <Behind
          source={source}
          of={bar.key}
          caption={bar.caption}
          detail={bar.detail}
        />
      )}
      {children}
    </section>
  )
}

/** The time, the counts, the calendar and the Notas. */
export function StatsTop({
  opening,
  scope,
  read,
  subject,
}: {
  opening: StatsOpening
  scope: StatsScope
  read: TitlesSource['read']
  /** Tells one page's lists from another's: a Pessoa's own from her
   * Perfil's. */
  subject: string
}) {
  const page = statsPage(opening.values, scope)
  const source: TitlesSource = {
    key: [subject, scope.kind, String(scope.year)],
    first: opening.titles,
    read,
  }
  return (
    <>
      <div className="flex min-w-0 flex-col gap-2">
        <Time time={page.time} source={source} />
        <Counts
          label={STATS_PAGE.counts}
          counts={page.counts}
          source={source}
        />
      </div>
      <div className="grid min-w-0 grid-cols-1 items-start gap-section min-[900px]:grid-cols-2">
        {page.calendar && (
          <Chart id="calendario" chart={page.calendar} source={source}>
            <Counts
              wide
              label={STATS_PAGE.facts}
              counts={page.facts}
              source={source}
            />
          </Chart>
        )}
        {page.ratings && (
          <Chart id="notas" chart={page.ratings} source={source} />
        )}
      </div>
    </>
  )
}

function Seat({
  href,
  on,
  children,
}: {
  href: string
  on: boolean
  children: ReactNode
}) {
  return (
    <AppLink
      href={href}
      data-route
      aria-current={on ? 'page' : undefined}
      className={buttonClass({
        size: 'seat',
        selected: on,
        className: 'shrink-0',
      })}
    >
      {on && <Icon name="check" size={16} />}
      {children}
    </AppLink>
  )
}

/** Tudo, Filmes, Séries and Anime, then Sempre and each year, each its
 * own address. More years than the width holds scroll sideways. */
export function StatsChoice({
  kind,
  year,
  years,
  hrefOf,
}: {
  kind: StatsKind
  year: number | null
  /** Her years with something seen, in any order. */
  years: readonly number[]
  hrefOf: (year: number | null, kind: StatsKind) => string
}) {
  const shown = [...new Set([...years, ...(year === null ? [] : [year])])]
  const line =
    'scrollbar-pointer -mx-gutter -my-1 flex gap-2 overflow-x-auto px-gutter py-1'
  return (
    <div className="flex flex-col gap-2">
      <nav aria-label={STATS_PAGE.kinds} className={line}>
        {STATS_KINDS.map((one) => (
          <Seat
            key={one.kind}
            href={hrefOf(year, one.kind)}
            on={one.kind === kind}
          >
            {one.label}
          </Seat>
        ))}
      </nav>
      {/* One period is no choice (#2990). */}
      {shown.length > 0 && (
        <nav aria-label={STATS_PAGE.years} className={line}>
          <Seat href={hrefOf(null, kind)} on={year === null}>
            {STATS_PAGE.always}
          </Seat>
          {shown
            .toSorted((a, b) => b - a)
            .map((one) => (
              <Seat key={one} href={hrefOf(one, kind)} on={one === year}>
                {String(one)}
              </Seat>
            ))}
        </nav>
      )}
    </div>
  )
}
