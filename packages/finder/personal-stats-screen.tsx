import { COMPARE, STATS } from './stats-words'
import { useEffect, useState, type ReactNode } from 'react'
import { Platform, ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import { actionColor, body, heading, surface, alert } from './cinema'
import { theme } from './theme'
import type { PersonalClient } from './personal'
import {
  barLabel,
  calendarLines,
  RANKINGS,
  rankDetails,
  ratingsLead,
  showsLine,
  statsTiles,
  totalHours,
  withoutDuration,
  type PersonalRank,
  type PersonalStats,
} from './personal-stats'

/** A read's outcome, with the request it answers: an older one is still loading. */
type Read =
  | { request: Request; kind: 'error' }
  | { request: Request; kind: 'ready'; stats: PersonalStats }

/** The year asked (null for Sempre) and the attempt, so "Tentar novamente" asks again. */
type Request = { people?: string[]; year: number | null; attempt: number }

const card = {
  gap: 6,
  padding: 12,
  borderRadius: theme.radius.md,
  backgroundColor: surface,
}

/** Rows of a label, a bar as long as its share of the largest, and the count. */
function Bars({ rows }: { rows: { label: string; value: number }[] }) {
  const most = Math.max(1, ...rows.map((row) => row.value))
  return (
    <View style={{ gap: 4 }}>
      {rows.map((row) => (
        <View
          key={row.label}
          accessibilityLabel={`${row.label}: ${row.value}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
        >
          <Text className={body} style={{ width: 48 }}>
            {row.label}
          </Text>
          <View style={{ flex: 1, height: 10 }}>
            <View
              style={{
                width: `${(row.value / most) * 100}%`,
                height: 10,
                borderRadius: theme.radius.xs,
                backgroundColor: actionColor,
              }}
            />
          </View>
          <Text className={body} style={{ minWidth: 28, textAlign: 'right' }}>
            {row.value}
          </Text>
        </View>
      ))}
    </View>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View focusable={Platform.isTV} style={card}>
      <Text accessibilityRole="header" className={label}>
        {title}
      </Text>
      {children}
    </View>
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

/** Sempre, then each year with a film or an episode, the latest first. */
function YearTabs({
  stats,
  pick,
}: {
  stats: PersonalStats
  pick: (year: number | null) => void
}) {
  return (
    <ScrollView horizontal contentContainerStyle={{ gap: 6 }}>
      {[null, ...[...stats.years].reverse()].map((year) => (
        <Choice
          key={year ?? 'sempre'}
          selected={stats.year === year}
          onPress={() => pick(year)}
        >
          <Text className={label}>{year ?? STATS.tabs.all}</Text>
        </Choice>
      ))}
    </ScrollView>
  )
}

function Summary({ stats }: { stats: PersonalStats }) {
  const lines = calendarLines(stats)
  const shows = showsLine(stats)
  return (
    <>
      <Text className={label}>{totalHours(stats)}</Text>
      <Text className={body}>Filmes: {statsTiles(stats).join(' · ')}</Text>
      {stats.totals.withoutDuration > 0 && (
        <Text className={body}>
          {withoutDuration(stats.totals.withoutDuration)}
        </Text>
      )}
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
              label: String(index + 1),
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
  if (
    stats.totals.films === 0 &&
    stats.shows.episodes === 0 &&
    stats.shows.shows === 0
  )
    return (
      <Text className={body}>
        {stats.year === null
          ? 'Nenhum filme ou episódio visto ainda.'
          : `Nenhum filme ou episódio visto em ${stats.year}.`}
      </Text>
    )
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
          Filmes escolhidos: {group.chosen.join(' · ')}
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
      <Text className={label}>
        {pages
          .map((page) => page.name)
          .filter(Boolean)
          .join(' · ')}{' '}
        · {stats.year ?? STATS.tabs.all}
      </Text>
      {stats.people && stats.people.length > 1 && (
        <>
          <Text className={body}>Selecione as Pessoas para comparar</Text>
          <ScrollView horizontal contentContainerStyle={{ gap: 6 }}>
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
                        ? selected.length === 1
                          ? selected
                          : selected.filter((p) => p !== slug)
                        : [...selected, slug],
                    )
                  }
                >
                  <Text className={label}>{name}</Text>
                </Choice>
              )
            })}
          </ScrollView>
        </>
      )}
      <YearTabs
        stats={stats}
        pick={(year) => pick(year, selected.length ? selected : undefined)}
      />
      {stats.year !== null &&
        pages.some(
          (p) => !p.totals.films && !p.shows.shows && !p.shows.episodes,
        ) && (
          <Choice
            onPress={() => pick(null, selected.length ? selected : undefined)}
          >
            <Text className={label}>Ver todos os anos</Text>
          </Choice>
        )}
      <Group stats={stats} />
      {pages.map((page, index) => (
        <View key={selected[index] ?? 'self'} style={{ gap: 10 }}>
          <Text accessibilityRole="header" className={label}>
            {page.name} · {stats.year ?? STATS.tabs.all}
          </Text>
          <StatsBody stats={page} />
        </View>
      ))}
    </>
  )
}

/** Same view on a phone and on the TV, scoped to the chosen profile. */
export function PersonalStatsArea({
  account,
  tv,
  back,
}: {
  account?: PersonalClient
  tv?: {
    person: string
    read: (
      person: string,
      year: number | null,
      people?: string[],
    ) => Promise<PersonalStats>
  }
  back: () => void
}) {
  const [request, setRequest] = useState<Request>({ year: null, attempt: 0 })
  const [read, setRead] = useState<Read | null>(null)
  const person = tv?.person
  const fetchStats = tv?.read
  useEffect(() => {
    let live = true
    const result =
      fetchStats && person
        ? fetchStats(person, request.year, request.people)
        : account!.stats(request.year, request.people)
    result.then(
      (stats) => live && setRead({ request, kind: 'ready', stats }),
      () => live && setRead({ request, kind: 'error' }),
    )
    return () => {
      live = false
    }
  }, [account, request, fetchStats, person])
  const shown = read?.request === request ? read : { kind: 'loading' as const }
  const setYear = (year: number | null, people?: string[]) =>
    setRequest({ year, people, attempt: 0 })
  return (
    <>
      <Choice quiet onPress={back}>
        <Text className={label}>Voltar</Text>
      </Choice>
      <Text accessibilityRole="header" className={heading}>
        Estatísticas
      </Text>
      {shown.kind === 'loading' && (
        <View
          accessibilityState={{ busy: true }}
          style={{ height: 160, backgroundColor: surface, borderRadius: 8 }}
        />
      )}
      {shown.kind === 'error' && (
        <>
          <Text accessibilityRole="alert" className={alert}>
            Não deu para ler as estatísticas agora. Tente de novo daqui a pouco.
          </Text>
          <Choice
            primary
            onPress={() =>
              setRequest({ ...request, attempt: request.attempt + 1 })
            }
          >
            <Text className={label}>Tentar novamente</Text>
          </Choice>
        </>
      )}
      {shown.kind === 'ready' && (
        <>
          <Results stats={shown.stats} pick={setYear} />
        </>
      )}
    </>
  )
}
