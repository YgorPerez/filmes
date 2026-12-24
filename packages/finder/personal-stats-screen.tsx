import { NotOpened } from './not-opened'
import { listRead } from './app-openings'
import type { Filters } from './discovery'
import { PersonStats } from './person-stats'
import type { OpenTitle } from './social-parts'
import { keptVisit } from './stats-visits'
import type { StatsReads } from './stats-reads'
import { ReviewStory, HouseholdTotals } from './annual-review'
import {
  BackLink,
  ListRow,
  PageTitle,
  ReadingRow,
  SectionTitle,
} from './page-parts'
import { starsLabel, starsText } from './stars'
import { COMPARE, STATS } from './stats-words'
import { useEffect, useState, type ReactNode } from 'react'
import { BackHandler, ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import type { PersonalClient } from './personal'
import {
  chosenLine,
  barLabel,
  calendarLines,
  RANKINGS,
  rankDetails,
  ratingsLead,
  showsLine,
  statsTiles,
  viewingsLine,
  totalHours,
  withoutDuration,
  type Review,
  type ReviewTarget,
  type HouseholdStats,
  type PersonalRank,
  type PersonalStats,
} from './personal-stats'

/** A read's outcome, with the request it answers: an older one is still loading. */
type Read =
  | { request: Request; kind: 'review'; review: Review }
  | { request: Request; kind: 'household'; stats: HouseholdStats }
  | { request: Request; kind: 'error' }
  | { request: Request; kind: 'ready'; stats: PersonalStats }

/** The year asked (null for Sempre) and the attempt, so "Tentar novamente" asks again. */
type Request = {
  household?: string
  review?: ReviewTarget
  shortcut?: boolean
  returning?: boolean
  people?: string[]
  year: number | null
  attempt: number
}

/** One Pessoa's page, not a Casa's, a Retrospectiva or several of them. */
const isWhole = ({ review, household, shortcut, people = [] }: Request) =>
  !review && !household && !shortcut && people.length < 2

/** Rows of a label, a bar as long as its share of the largest, and the count. `name` is the label said whole. */
function Bars({
  rows,
}: {
  rows: { label: string; name?: string; value: number }[]
}) {
  const most = Math.max(1, ...rows.map((row) => row.value))
  return (
    <View className="gap-1">
      {rows.map((row) => (
        <View
          key={row.label}
          accessibilityLabel={`${row.name ?? row.label}: ${row.value}`}
          className="flex-row items-center gap-2"
        >
          <Text className={body + ' w-12'}>{row.label}</Text>
          <View className="flex-1 h-2.5">
            <View
              className="h-2.5 rounded-xs bg-brand"
              style={{
                width: `${(row.value / most) * 100}%`,
              }}
            />
          </View>
          <Text className={body + ' min-w-7 text-right'}>{row.value}</Text>
        </View>
      ))}
    </View>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ReadingRow accessible={false} className="gap-1.5 p-[9px] bg-sunken">
      <Text accessibilityRole="header" className={label}>
        {title}
      </Text>
      {children}
    </ReadingRow>
  )
}

function Ranking({ title, items }: { title: string; items: PersonalRank[] }) {
  if (items.length === 0) return null
  return (
    <Section title={title}>
      {items.map((item) => (
        <Text key={item.label} className={body}>
          {item.label} · {rankDetails(item)}
        </Text>
      ))}
    </Section>
  )
}

/** The period, apart from the Pessoas above it: Sempre, then each year with a film or an episode, the latest first. */
function YearTabs({
  stats,
  pick,
}: {
  stats: Pick<PersonalStats, 'year' | 'years'>
  pick: (year: number | null) => void
}) {
  // One period is no choice (#2990).
  if (stats.years.length === 0 && stats.year === null) return null
  return (
    <View className="gap-2">
      <Text className={body}>Período</Text>
      <ScrollView
        horizontal
        className="m-[-3px]"
        contentContainerClassName="gap-1.5 p-[3px]"
      >
        {[
          null,
          ...new Set(
            [...stats.years, ...(stats.year === null ? [] : [stats.year])].sort(
              (a, b) => b - a,
            ),
          ),
        ].map((year) => (
          <Choice
            key={year ?? 'sempre'}
            selected={stats.year === year}
            onPress={() => pick(year)}
          >
            <Text className={label}>
              {stats.year === year ? '✓ ' : ''}
              {year ?? STATS.tabs.all}
            </Text>
          </Choice>
        ))}
      </ScrollView>
    </View>
  )
}

const isEmpty = ({ totals, shows }: PersonalStats) =>
  totals.films === 0 && shows.episodes === 0 && shows.shows === 0

/** Whose numbers and of when, then the hours, the one that leads. */
function Lead({ stats, year }: { stats: PersonalStats; year: number | null }) {
  return (
    <View className="gap-2">
      <SectionTitle>
        {stats.name} · {year ?? STATS.tabs.all}
      </SectionTitle>
      {isEmpty(stats) ? (
        <Text className={body}>
          {year === null
            ? 'Nenhum filme ou episódio visto ainda.'
            : `Nenhum filme ou episódio visto em ${year}.`}
        </Text>
      ) : (
        <>
          <Text className="text-title-l text-fg">{totalHours(stats)}</Text>
          <Text className={body}>Filmes: {statsTiles(stats).join(' · ')}</Text>
          {stats.totals.films > 0 && (
            <Text className={body}>{viewingsLine(stats)}</Text>
          )}
          {stats.totals.withoutDuration > 0 && (
            <Text className={body}>
              {withoutDuration(stats.totals.withoutDuration)}
            </Text>
          )}
        </>
      )}
    </View>
  )
}

function Summary({ stats }: { stats: PersonalStats }) {
  const lines = calendarLines(stats)
  const shows = showsLine(stats)
  return (
    <>
      {shows !== '' && (
        <Section title={STATS.shows.title}>
          <Text className={body}>{shows}</Text>
          {Boolean(stats.shows.started) && (
            <Text className={body}>Iniciadas: {stats.shows.started}</Text>
          )}
          {Boolean(stats.shows.withoutDuration) && (
            <Text className={body}>
              Episódios sem duração conhecida: {stats.shows.withoutDuration}
            </Text>
          )}
          {stats.shows.mostWatched?.map((show, index) => (
            <Text key={String(index) + show.title} className={body}>
              {show.title ?? 'Fora do catálogo'} · {show.episodes}{' '}
              {show.episodes === 1 ? 'episódio' : 'episódios'}
            </Text>
          ))}
        </Section>
      )}
      <Section title={STATS.ratings.title}>
        <Text className={body}>{ratingsLead(stats)}</Text>
        {stats.ratings.count > 0 && (
          <Bars
            rows={stats.ratings.buckets.map((value, index) => ({
              label: starsText(index + 1),
              name: starsLabel(index + 1),
              value,
            }))}
          />
        )}
      </Section>
      {(lines.length > 0 || stats.calendar.bars.length > 0) && (
        <Section title={STATS.calendar.title}>
          {lines.map((line) => (
            <Text key={line} className={body}>
              {line}
            </Text>
          ))}
          <Bars
            rows={stats.calendar.bars.map((bar) => ({
              label: barLabel(bar.key),
              value: bar.viewings,
            }))}
          />
        </Section>
      )}
    </>
  )
}

function StatsBody({ stats }: { stats: PersonalStats }) {
  if (isEmpty(stats)) return null
  return (
    <>
      <Summary stats={stats} />
      {stats.decades.length > 0 && (
        <Section title={STATS.decades.title}>
          <Bars
            rows={stats.decades.map((decade) => ({
              label: String(decade.decade),
              value: decade.films,
            }))}
          />
        </Section>
      )}
      {RANKINGS.map(({ key, title }) => (
        <Ranking key={key} title={title} items={stats.rankings[key] ?? []} />
      ))}
    </>
  )
}

function Group({ stats }: { stats: PersonalStats }) {
  const { group, comparison } = stats
  if (!group) return null
  return (
    <Section title="Sessões do grupo">
      <Text className={body}>
        {group.sessions} no período · {group.withFeedback} com Feedback ·{' '}
        {group.versionsPerSession.toLocaleString('pt-BR')} versões por Sessão
      </Text>
      {group.chosen.length > 0 && (
        <Text className={body}>
          Filmes escolhidos: {chosenLine(group.chosen)}
        </Text>
      )}
      {(
        [
          ['Climas', group.moods],
          ['Restrições', group.constraints],
          ['Mais trocados', group.mostSwapped],
          ['Puxou a escolha', group.pickedBy],
        ] as const
      ).map(
        ([title, items]) =>
          items.length > 0 && (
            <Text key={title} className={body}>
              {title}:{' '}
              {items.map((i) => i.name + ' (' + i.count + ')').join(' · ')}
            </Text>
          ),
      )}
      {group.bets.map((b) => (
        <Text key={b.name} className={body}>
          Apostas de {b.name}: {b.successes} acertos · {b.failures} fracassos
        </Text>
      ))}
      {group.satisfaction.map((point) => (
        <Text key={point.session} className={body}>
          Satisfação em {point.date}:{' '}
          {point.people
            .map(
              (p) =>
                p.name +
                ' ' +
                (p.satisfaction === null
                  ? '–'
                  : COMPARE.percent(p.satisfaction)),
            )
            .join(' · ')}
        </Text>
      ))}
      {comparison && (
        <Text className={body}>
          {comparison.bothSeen} {COMPARE.tiles.bothSeen(comparison.bothSeen)} ·{' '}
          {comparison.shared} {COMPARE.tiles.shared(comparison.shared)} ·{' '}
          {comparison.agreement === null
            ? 'Compatibilidade a partir de ' +
              comparison.minShared +
              ' filmes com Nota dos dois'
            : 'Compatibilidade de ' + COMPARE.percent(comparison.agreement)}
        </Text>
      )}
    </Section>
  )
}

function Results({
  stats,
  pick,
}: {
  stats: PersonalStats
  pick: (year: number | null, people?: string[]) => void
}) {
  const selected = stats.selected ?? []
  const pages = [stats, ...(stats.others ?? [])]
  return (
    <>
      {stats.people && stats.people.length > 1 && (
        <View className="gap-2">
          <Text className={body}>Selecione as Pessoas para comparar</Text>
          <ScrollView
            horizontal
            className="m-[-3px]"
            contentContainerClassName="gap-1.5 p-[3px]"
          >
            {stats.people.map(({ slug, name }) => {
              const active = selected.includes(slug)
              return (
                <Choice
                  key={slug}
                  selected={active}
                  onPress={() =>
                    pick(
                      stats.year,
                      active
                        ? selected.filter((p) => p !== slug)
                        : [...selected, slug],
                    )
                  }
                >
                  <Text className={label}>
                    {active ? '✓ ' : ''}
                    {name}
                  </Text>
                </Choice>
              )
            })}
          </ScrollView>
        </View>
      )}
      <YearTabs stats={stats} pick={(year) => pick(year, selected)} />
      {stats.year !== null &&
        pages.some(
          (p) => !p.totals.films && !p.shows.shows && !p.shows.episodes,
        ) && (
          <Choice onPress={() => pick(null, selected)}>
            <Text className={label}>Ver todos os anos</Text>
          </Choice>
        )}
      <Group stats={stats} />
      {pages.map((page, index) => (
        <View key={selected[index] ?? 'self'} className="gap-2.5">
          <Lead stats={page} year={stats.year} />
          <StatsBody stats={page} />
        </View>
      ))}
    </>
  )
}

/** Same view on a phone and on the TV, scoped to the chosen profile: one Pessoa's page whole (`person-stats.tsx`), and
 * several side by side, a Casa's and a Retrospectiva from the compact read. */
export function PersonalStatsArea({
  account,
  shortcut,
  tv,
  back,
  from = 'Você',
  openTitle,
  explore,
  place,
}: {
  account?: PersonalClient
  shortcut?: boolean
  tv?: {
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
  back: () => void
  /** The page Voltar goes to. */
  from?: string
  openTitle?: OpenTitle
  /** Opens Explorar with these filters. */
  explore?: (filters: Filters) => void
  /** The screen it is on: the TV draws it again when she is back from a title, and finds what she had open. */
  place?: object
}) {
  const [visit] = useState(() =>
    keptVisit(place, () => (tv ? tv.pages(tv.person) : account!.statsPages)),
  )
  const [request, setRequest] = useState<Request>({
    year: null,
    attempt: 0,
    shortcut,
  })
  const [read, setRead] = useState<Read | null>(null)
  const person = tv?.person
  const fetchStats = tv?.read
  const fetchReview = tv?.review
  const fetchHousehold = tv?.householdStats
  const whole = isWhole(request)
  useEffect(() => {
    if (whole) return
    let live = true
    async function load(): Promise<Read> {
      const { review, household, year, people } = request
      if (review)
        return {
          request,
          kind: 'review',
          review: await (fetchReview && person
            ? fetchReview(person, review)
            : account!.review(review)),
        }
      if (household)
        return {
          request,
          kind: 'household',
          stats: await (fetchHousehold && person
            ? fetchHousehold(person, household, year)
            : account!.householdStats(household, year)),
        }
      const stats = await (fetchStats && person
        ? fetchStats(person, year, people)
        : account!.stats(year, people))
      return { request, kind: 'ready', stats }
    }
    const asked = load()
    const leave = listRead(asked)
    asked.then(
      (next) => {
        if (!live) return
        if (request.shortcut && next.kind === 'ready') {
          const year = next.stats.reviewYears?.[0] ?? next.stats.years.at(-1)
          const slug = next.stats.selected?.[0] ?? person
          if (year && slug)
            return setRequest({
              year,
              attempt: 0,
              review: { person: slug, year },
              shortcut: true,
            })
          // Nothing to look back on yet: the page, which says so.
          return setRequest({ year: null, attempt: 0 })
        }
        setRead(next)
      },
      () => live && setRead({ request, kind: 'error' }),
    )
    return () => {
      live = false
      leave()
    }
  }, [account, request, whole, fetchStats, fetchReview, fetchHousehold, person])
  // Você's Retrospectiva row opens the review itself, so Voltar goes there.
  const direct = Boolean(request.review && request.shortcut)
  const leave = () => {
    if (direct) back()
    else if (request.review)
      setRequest({ ...request, review: undefined, returning: true, attempt: 0 })
    else if (request.household)
      setRequest({ ...request, household: undefined, attempt: 0 })
    else back()
  }
  useEffect(() => {
    if (!request.review && !request.household) return
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      leave()
      return true
    })
    return () => handler.remove()
  })
  const open = (review: ReviewTarget) =>
    setRequest({
      ...request,
      year: review.year,
      review,
      shortcut: false,
      attempt: 0,
    })
  const shown = read?.request === request ? read : { kind: 'loading' as const }
  /** Several stand side by side; one has her whole page. */
  const pick = (year: number | null, people?: string[]) => {
    const [only, second] = people ?? []
    if (only && !second)
      void visit.open({ kind: visit.get().asked.kind, person: only, year })
    setRequest({ year, people, attempt: 0 })
  }
  const home = (household: string) =>
    setRequest({ year: visit.get().asked.year, household, attempt: 0 })
  if (whole)
    return (
      <PersonStats
        visit={visit}
        tv={!!tv}
        back={back}
        from={from}
        openTitle={openTitle}
        explore={explore}
        compare={(people, year) => pick(year, people)}
        review={open}
        home={home}
      />
    )
  if (shown.kind === 'error')
    return (
      <NotOpened
        again={() => setRequest({ ...request, attempt: request.attempt + 1 })}
      />
    )
  return (
    <>
      <BackLink
        label={
          !direct && (request.review || request.household)
            ? 'Estatísticas'
            : from
        }
        preferred={!request.returning}
        onPress={leave}
      />
      {!request.review && <PageTitle>Estatísticas</PageTitle>}
      {shown.kind === 'review' && <ReviewStory review={shown.review} />}
      {shown.kind === 'household' && (
        <>
          <YearTabs
            stats={shown.stats}
            pick={(year) => setRequest({ ...request, year, attempt: 0 })}
          />
          {(shown.stats.year ?? shown.stats.years[0]) !== undefined && (
            <ListRow
              title={`Retrospectiva de ${shown.stats.year ?? shown.stats.years[0]}`}
              preferred={request.returning}
              onPress={() =>
                open({
                  household: shown.stats.household,
                  year: shown.stats.year ?? shown.stats.years[0]!,
                })
              }
            />
          )}
          <SectionTitle>
            {shown.stats.name} · {shown.stats.year ?? STATS.tabs.all}
          </SectionTitle>
          <HouseholdTotals stats={shown.stats} />
        </>
      )}
      {shown.kind === 'loading' && (
        <View
          accessibilityState={{ busy: true }}
          className="h-40 bg-sunken rounded-md"
        />
      )}
      {shown.kind === 'ready' && <Results stats={shown.stats} pick={pick} />}
    </>
  )
}
