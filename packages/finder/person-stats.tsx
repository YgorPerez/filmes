// The Estatísticas of one Pessoa on the phone and the TV (#3195, spec #3166, D26): the site's page, whole. What to count
// and the year, the sections (`stats-sections.tsx`), then her Retrospectiva; a whole list opens over it and Back
// closes it.
import {
  use,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { BackHandler, View } from 'react-native'
import type { ReviewTarget } from './personal-stats'
import type { ViewNode } from './native-refs'
import { NotOpened } from './not-opened'
import { BackLink, ListRow, PageTitle } from './page-parts'
import { listRead } from './app-openings'
import { nothingSeen, STATS_KINDS, STATS_PAGE } from './stats-page'
import { StatsPlaceProvider, useVisit, type StatsPlace } from './stats-place'
import type { AppStatsPage, StatsPeriodAsked } from './stats-reads'
import { Chips } from './stats-rows'
import { StatsSections } from './stats-sections'
import type { StatsVisit } from './stats-visit'
import { titleOf, Whole } from './stats-whole'
import { STATS } from './stats-words'
import { Skeleton } from './ui/skeleton'
import { Text } from './ui/text'
import { PageFrameContext } from './use-landing'

const TITLE = 'Estatísticas'

export type PersonStatsProps = Pick<
  StatsPlace,
  'visit' | 'tv' | 'openTitle' | 'explore'
> & {
  back: () => void
  /** The page Voltar goes to. */
  from: string
  /** These Pessoas' side by side. */
  compare: (people: string[], year: number | null) => void
  review: (target: ReviewTarget) => void
  /** A Casa's. */
  home: (household: string) => void
}

/** Reads the page once; one she comes back to is as she left it. */
function useOpened(visit: StatsVisit) {
  useEffect(() => {
    if (visit.get().status !== 'idle') return
    return listRead(visit.open(visit.get().asked))
  }, [visit])
}

export function PersonStats(props: PersonStatsProps) {
  const { visit, tv, openTitle, explore } = props
  const { asked, status, page, levels } = useVisit(visit)
  useOpened(visit)
  const place = useMemo(
    () => ({
      visit,
      tv,
      openTitle,
      explore,
      scope: {
        own: page?.own ?? true,
        name: page?.name ?? '',
        kind: asked.kind,
        year: asked.year,
      },
    }),
    [visit, tv, openTitle, explore, page, asked],
  )
  if (status === 'failed')
    return <NotOpened again={() => void visit.open(asked)} />
  const under = levels.at(-2)
  const whole = levels.at(-1)
  return (
    <StatsPlaceProvider value={place}>
      <Levels depth={levels.length} leave={visit.leave}>
        {whole ? (
          <Whole
            whole={whole}
            from={under ? titleOf(under, place.scope) : TITLE}
          />
        ) : (
          <Page {...props} />
        )}
      </Levels>
    </StatsPlaceProvider>
  )
}

/** The page, or the whole list over it: each opens at its top, and Back finds the one under it where it was. */
function Levels({
  depth,
  leave,
  children,
}: {
  depth: number
  leave: () => void
  children: ReactNode
}) {
  const frame = use(PageFrameContext)
  const box = useRef<ViewNode>(null)
  /** Where each level was scrolled to; the last is the one she sees. */
  const offsets = useRef<number[]>([])
  const settled = useRef(depth)
  useEffect(
    () =>
      frame?.watch((offset) => {
        // The scroll of a level that is not laid out yet is the other's.
        if (settled.current === depth) offsets.current[depth] = offset
      }),
    [frame, depth],
  )
  const close = useEffectEvent(leave)
  useEffect(() => {
    if (depth === 0) return
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      close()
      return true
    })
    return () => handler.remove()
  }, [depth])
  return (
    <View
      key={depth}
      ref={box}
      className="gap-4"
      onLayout={() => {
        if (settled.current === depth || !box.current) return
        const to = depth > settled.current ? 0 : (offsets.current[depth] ?? 0)
        settled.current = depth
        frame?.keep(box.current, () => to)
      }}
    >
      {children}
    </View>
  )
}

function Page(props: PersonStatsProps) {
  const { visit, back, from, review, home } = props
  const { status, page, asked } = useVisit(visit)
  // Where the remote starts: the way back, or the piece she left by.
  const [left] = useState(() => visit.get().left)
  const year = page && reviewYear(page, asked.year)
  return (
    <>
      <BackLink label={from} preferred={left === null} onPress={back} />
      <PageTitle>{page ? STATS.title(page.own, page.name) : TITLE}</PageTitle>
      {page && <Choices {...props} page={page} />}
      {page && status === 'ready' ? (
        <Body page={page} asked={asked} />
      ) : (
        <Waiting />
      )}
      {page && year !== null && (
        <ListRow
          title={`Retrospectiva de ${year}`}
          preferred={left === 'review'}
          onPress={() => {
            visit.leaveAt('review')
            review({ person: page.person, year })
          }}
        />
      )}
      {page?.households.map((one) => (
        <ListRow
          key={one.household}
          title={one.name}
          detail="Estatísticas da Casa"
          onPress={() => home(one.household)}
        />
      ))}
    </>
  )
}

/** The Retrospectiva the page links to: the year's, or the latest. */
const reviewYear = ({ reviewYears }: AppStatsPage, year: number | null) =>
  year === null
    ? (reviewYears[0] ?? null)
    : reviewYears.includes(year)
      ? year
      : null

function Waiting() {
  return (
    <View accessibilityState={{ busy: true }} className="gap-4">
      <Skeleton className="h-44 w-full" />
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-60 w-full" />
    </View>
  )
}

function Body({
  page,
  asked,
}: {
  page: AppStatsPage
  asked: StatsPeriodAsked
}) {
  const { values } = page.opening
  return values.titles === 0 ? (
    <Text variant="lead">{nothingSeen({ ...page, ...asked })}</Text>
  ) : (
    <StatsSections values={values} />
  )
}

const ALWAYS = 'sempre'

/** Whose, what to count, then Sempre and each year. */
function Choices({
  page,
  visit,
  compare,
}: PersonStatsProps & { page: AppStatsPage }) {
  const { asked } = useVisit(visit)
  const ask = (change: Partial<StatsPeriodAsked>) =>
    void visit.open({ ...asked, ...change })
  const years = [
    ...new Set([
      ...page.opening.values.periods,
      ...(asked.year === null ? [] : [asked.year]),
    ]),
  ].sort((a, b) => b - a)
  return (
    <View className="gap-3">
      {page.people.length > 1 && (
        <View className="gap-1">
          <Text className="text-fg-2">Selecione as Pessoas para comparar</Text>
          <Chips
            label="Pessoas"
            options={page.people.map(({ slug, name }) => ({
              id: slug,
              label: name,
            }))}
            value={page.person}
            choose={(slug) => {
              if (slug !== page.person) compare([page.person, slug], asked.year)
            }}
          />
        </View>
      )}
      <Chips
        label={STATS_PAGE.kinds}
        options={STATS_KINDS.map(({ kind, label }) => ({ id: kind, label }))}
        value={asked.kind}
        choose={(kind) => ask({ kind })}
      />
      {/* One period is no choice (#2990). */}
      {years.length > 0 && (
        <Chips
          label={STATS_PAGE.years}
          options={[
            { id: ALWAYS, label: STATS_PAGE.always },
            ...years.map((year) => ({ id: String(year), label: String(year) })),
          ]}
          value={asked.year === null ? ALWAYS : String(asked.year)}
          choose={(id) => ask({ year: id === ALWAYS ? null : Number(id) })}
        />
      )}
    </View>
  )
}
