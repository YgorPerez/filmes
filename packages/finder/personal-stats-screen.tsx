import {
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react'
import { BackHandler, ScrollView, View } from 'react-native'
import { AnnualReview } from './annual-review'
import { listRead } from './app-openings'
import type { Filters } from './discovery'
import { NotOpened } from './not-opened'
import { BackLink, ListRow, PageTitle, SectionTitle } from './page-parts'
import type { PersonalClient } from './personal'
import type {
  HouseholdStats,
  PersonalStats,
  Review,
  ReviewTarget,
} from './personal-stats'
import { PersonStats } from './person-stats'
import type { OpenTitle } from './social-parts'
import {
  keptArea,
  statsArea,
  type AreaReads,
  type AreaScreen,
  type HouseholdPage,
  type SeveralPage,
  type StatsArea,
} from './stats-area'
import { StatsFrame, Waiting, type StatsLook } from './stats-frame'
import { GROUP_STATS } from './stats-group'
import { useVisit } from './stats-place'
import type { StatsReads } from './stats-reads'
import { YearChips } from './stats-rows'
import { PartsPage } from './stats-together'
import type { StatsVisit } from './stats-visit'
import { STATS_TITLE } from './stats-words'
import { Button } from './ui/button'
import { Text } from './ui/text'

/** Whose numbers these are not: several Pessoas' or a Casa's. */
const NO_ONE = { own: false, name: '' }

/** The Pessoas side by side; taking one off leaves the others. */
function PeopleChips({
  people,
  selected,
  choose,
}: {
  people: NonNullable<PersonalStats['people']>
  selected: readonly string[]
  choose: (people: string[]) => void
}) {
  return (
    <View className="gap-1">
      <Text className="text-fg-2">Selecione as Pessoas para comparar</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        role="group"
        accessibilityLabel="Pessoas"
        className="m-[-3px]"
        contentContainerClassName="gap-2 p-[3px]"
      >
        {people.map(({ slug, name }) => {
          const on = selected.includes(slug)
          return (
            <Button
              key={slug}
              size="seat"
              focusable
              selected={on}
              accessibilityState={{ selected: on }}
              onPress={() =>
                choose(
                  on
                    ? selected.filter((one) => one !== slug)
                    : [...selected, slug],
                )
              }
            >
              <Text>
                {on ? '✓ ' : ''}
                {name}
              </Text>
            </Button>
          )
        })}
      </ScrollView>
    </View>
  )
}

type Placed<Page extends SeveralPage | HouseholdPage> = {
  visit: StatsVisit<Page>
  look: StatsLook
  from: string
  back: () => void
}

/** Two or more side by side, then the Sessões they shared. */
function Several({
  visit,
  look,
  from,
  back,
  people,
  select,
}: Placed<SeveralPage> & {
  people: readonly string[]
  select: StatsArea['select']
}) {
  const { asked, page, status } = useVisit(visit)
  const [left] = useState(() => visit.get().left)
  return (
    <StatsFrame visit={visit} look={look} who={NO_ONE} title={STATS_TITLE}>
      <BackLink label={from} preferred={left === null} onPress={back} />
      <PageTitle>{STATS_TITLE}</PageTitle>
      {page && (
        <View className="gap-3">
          <PeopleChips
            people={page.stats.people ?? []}
            selected={people}
            choose={(next) => select(next, asked.year)}
          />
          <YearChips
            years={page.stats.years}
            year={asked.year}
            choose={(year) => void visit.open({ ...asked, year })}
          />
        </View>
      )}
      {page && status === 'ready' ? (
        <View className="gap-section">
          <PartsPage page={page.compare} />
          <View className="gap-4">
            <SectionTitle>Sessões do grupo</SectionTitle>
            {page.sessions === 0 ? (
              <Text className="text-fg-2">
                {GROUP_STATS.empty(
                  page.group.people.map(({ name }) => name),
                  asked.year,
                )}
              </Text>
            ) : (
              <PartsPage page={page.group} />
            )}
          </View>
        </View>
      ) : (
        <Waiting />
      )}
    </StatsFrame>
  )
}

/** A Casa's, over the Sessões that left it. */
function Household({
  visit,
  look,
  from,
  back,
  review,
}: Placed<HouseholdPage> & { review: StatsArea['review'] }) {
  const { asked, page, status } = useVisit(visit)
  const [left] = useState(() => visit.get().left)
  const stats = page?.stats
  const year = stats && (asked.year ?? stats.years[0])
  return (
    <StatsFrame visit={visit} look={look} who={NO_ONE} title={STATS_TITLE}>
      <BackLink label={from} preferred={left === null} onPress={back} />
      <PageTitle>{stats ? stats.name : STATS_TITLE}</PageTitle>
      {stats && (
        <YearChips
          years={stats.years}
          year={asked.year}
          choose={(next) => void visit.open({ ...asked, year: next })}
        />
      )}
      {page && status === 'ready' ? (
        page.stats.sessions === 0 ? (
          <Text className="text-fg-2">
            {asked.year === null
              ? 'Nenhuma Sessão nesta Casa.'
              : `Nenhuma Sessão saiu desta Casa em ${asked.year}.`}
          </Text>
        ) : (
          <PartsPage page={page.view} />
        )
      ) : (
        <Waiting />
      )}
      {stats && year !== undefined && (
        <ListRow
          title={`Retrospectiva de ${year}`}
          preferred={left === 'review'}
          onPress={() => {
            visit.leaveAt('review')
            review({ household: stats.household, year })
          }}
        />
      )}
    </StatsFrame>
  )
}

/** The Retrospectiva of her latest year, on its way. */
function Latest({ find }: { find: StatsArea['findLatest'] }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (failed) return
    let live = true
    const leave = listRead(
      find().catch(() => {
        if (live) setFailed(true)
      }),
    )
    return () => {
      live = false
      leave()
    }
  }, [failed, find])
  return failed ? <NotOpened again={() => setFailed(false)} /> : <Waiting />
}

type Tv = {
  person: string
  /** The whole page of one Pessoa (#3195). */
  pages: (person: string) => StatsReads
  review: (person: string, target: ReviewTarget) => Promise<Review>
  householdStats: (
    person: string,
    household: string,
    year: number | null,
  ) => Promise<HouseholdStats>
  read: (
    person: string,
    year: number | null,
    people?: string[],
  ) => Promise<PersonalStats>
}

const tvReads = ({ person, ...tv }: Tv): AreaReads => ({
  pages: tv.pages(person),
  stats: (year, people) => tv.read(person, year, people),
  household: (household, year) => tv.householdStats(person, household, year),
  review: (target) => tv.review(person, target),
})

const phoneReads = (account: PersonalClient): AreaReads => ({
  pages: account.statsPages,
  stats: account.stats,
  household: account.householdStats,
  review: account.review,
})

/** Same view on a phone and on the TV, scoped to the chosen profile: one Pessoa's page whole (`person-stats.tsx`),
 * several side by side, a Casa's, and each Retrospectiva (`annual-review.tsx`). */
export function PersonalStatsArea({
  account,
  shortcut = false,
  tv,
  back,
  from = 'Você',
  openTitle,
  explore,
  place,
}: {
  account?: PersonalClient
  /** Você's Retrospectiva row: straight to her latest year's. */
  shortcut?: boolean
  tv?: Tv
  back: () => void
  /** The page Voltar goes to. */
  from?: string
  openTitle?: OpenTitle
  /** Opens Explorar with these filters. */
  explore?: (filters: Filters) => void
  /** The screen it is on: the TV draws it again when she is back from a title, and finds what she had open. */
  place?: object
}) {
  const [area] = useState(() =>
    keptArea(place, () =>
      statsArea(tv ? tvReads(tv) : phoneReads(account!), shortcut),
    ),
  )
  const { screens } = useSyncExternalStore(area.subscribe, area.get, area.get)
  const depth = screens.length
  const leave = () => (depth > 1 ? area.back() : back())
  const close = useEffectEvent(area.back)
  useEffect(() => {
    if (depth < 2) return
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      close()
      return true
    })
    return () => handler.remove()
  }, [depth])
  const onTv = !!tv
  const look = useMemo(
    () => ({ tv: onTv, openTitle, explore }),
    [onTv, openTitle, explore],
  )
  const screen = screens.at(-1)
  if (!screen) return null
  return (
    <Screen
      key={depth}
      area={area}
      screen={screen}
      look={look}
      from={depth > 1 ? STATS_TITLE : from}
      back={leave}
    />
  )
}

function Screen({
  area,
  screen,
  ...placed
}: {
  area: StatsArea
  screen: AreaScreen
  look: StatsLook
  from: string
  back: () => void
}) {
  switch (screen.kind) {
    case 'latest':
      return <Latest find={area.findLatest} />
    case 'whole':
      return (
        <PersonStats
          {...placed}
          visit={area.own}
          compare={area.select}
          review={area.review}
          home={(household) =>
            area.household(household, area.own.get().asked.year)
          }
        />
      )
    case 'several':
      return (
        <Several
          key={screen.people.join()}
          {...placed}
          visit={screen.visit}
          people={screen.people}
          select={area.select}
        />
      )
    case 'household':
      return <Household {...placed} visit={screen.visit} review={area.review} />
    case 'review':
      return <AnnualReview {...placed} visit={screen.visit} />
  }
}
