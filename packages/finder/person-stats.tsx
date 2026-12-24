// The Estatísticas of one Pessoa on the phone and the TV (#3195, spec #3166, D26): the site's page, whole. What to count
// and the year, the sections (`stats-sections.tsx`), then her Retrospectiva; a whole list opens over it and Back
// closes it.
import { useState } from 'react'
import { View } from 'react-native'
import type { ReviewTarget } from './personal-stats'
import { BackLink, ListRow, PageTitle } from './page-parts'
import { StatsFrame, Waiting, type StatsLook } from './stats-frame'
import { nothingSeen, STATS_KINDS, STATS_PAGE } from './stats-page'
import { useVisit } from './stats-place'
import type { AppStatsPage, StatsPeriodAsked } from './stats-reads'
import { Chips, YearChips } from './stats-rows'
import { StatsSections } from './stats-sections'
import type { StatsVisit } from './stats-visit'
import { STATS, STATS_TITLE } from './stats-words'
import { Text } from './ui/text'

export type PersonStatsProps = {
  visit: StatsVisit<AppStatsPage>
  look: StatsLook
  back: () => void
  /** The page Voltar goes to. */
  from: string
  /** These Pessoas' side by side. */
  compare: (people: string[], year: number | null) => void
  review: (target: ReviewTarget) => void
  /** A Casa's. */
  home: (household: string) => void
}

export function PersonStats(props: PersonStatsProps) {
  const { visit, look } = props
  const { page } = useVisit(visit)
  return (
    <StatsFrame
      visit={visit}
      look={look}
      who={{ own: page?.own ?? true, name: page?.name ?? '' }}
      title={STATS_TITLE}
    >
      <Page {...props} />
    </StatsFrame>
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
      <PageTitle>
        {page ? STATS.title(page.own, page.name) : STATS_TITLE}
      </PageTitle>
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
            review({ person: page.person, year, kind: asked.kind })
          }}
        />
      )}
      {page?.households.map((one) => (
        <ListRow
          key={one.household}
          title={one.name}
          detail="Estatísticas da Casa"
          preferred={left === one.household}
          onPress={() => {
            visit.leaveAt(one.household)
            home(one.household)
          }}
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

/** Whose, what to count, then Sempre and each year. */
function Choices({
  page,
  visit,
  compare,
}: PersonStatsProps & { page: AppStatsPage }) {
  const { asked } = useVisit(visit)
  const ask = (change: Partial<StatsPeriodAsked>) =>
    void visit.open({ ...asked, ...change })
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
      <YearChips
        years={page.opening.values.periods}
        year={asked.year}
        choose={(year) => ask({ year })}
      />
    </View>
  )
}
