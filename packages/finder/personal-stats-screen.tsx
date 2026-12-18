import { useEffect, useState, type ReactNode } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import { actionColor, body, heading, surface, alert } from './cinema'
import { theme } from './theme'
import type { PersonalClient } from './personal'
import {
  barLabel,
  calendarLines,
  progressGroups,
  RANKINGS,
  rankDetails,
  ratingsLead,
  showsLine,
  statsTiles,
  withoutDuration,
  type PersonalRank,
  type PersonalStats,
} from './personal-stats'

/** A read's outcome, with the request it answers: an older one is still loading. */
type Read =
  | { request: Request; kind: 'error' }
  | { request: Request; kind: 'ready'; stats: PersonalStats }

/** The year asked (null for Sempre) and the attempt, so "Tentar novamente" asks again. */
type Request = { year: number | null; attempt: number }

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
    <View style={card}>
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

/** The site's Progresso, in short: each group with a film seen, then the watchlist. */
function Progress({ stats }: { stats: PersonalStats }) {
  const groups = progressGroups(stats)
  if (groups.length === 0) return null
  return (
    <Section title="Progresso">
      {groups.map((group) => (
        <View key={group.title} className="gap-0.5">
          <Text className={label}>{group.title}</Text>
          {group.lines.map((line) => (
            <Text key={line} className={body}>
              {line}
            </Text>
          ))}
        </View>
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
          <Text className={label}>{year ?? 'Sempre'}</Text>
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
      <Text className={label}>{statsTiles(stats).join(' · ')}</Text>
      {stats.totals.withoutDuration > 0 && (
        <Text className={body}>
          {withoutDuration(stats.totals.withoutDuration)}
        </Text>
      )}
      {shows !== '' && <Text className={body}>Séries: {shows}</Text>}
      <Section title="Notas">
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
        <Section title="Calendário">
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
  if (stats.totals.films === 0 && stats.shows.episodes === 0)
    return (
      <Text className={body}>
        {stats.year === null
          ? 'Você ainda não tem nenhum filme visto. Importe seu Letterboxd ou dê Notas no site, e as estatísticas aparecem aqui.'
          : `Você não tem nenhum filme visto com data em ${stats.year}.`}
      </Text>
    )
  return (
    <>
      <Summary stats={stats} />
      {stats.decades.length > 0 && (
        <Section title="Décadas">
          <Bars
            rows={stats.decades.map((decade) => ({
              label: String(decade.decade),
              value: decade.films,
            }))}
          />
        </Section>
      )}
      {RANKINGS.map(({ key, title }) => (
        <Ranking key={key} title={title} items={stats.rankings[key]} />
      ))}
      <Progress stats={stats} />
      <Text className={body}>
        O resto da equipe e a Retrospectiva estão nas Estatísticas do site.
      </Text>
    </>
  )
}

/** Her Estatísticas on a phone (#2113): the site's own page, in short, of all
 * time or of a year. */
export function PersonalStatsArea({
  account,
  back,
}: {
  account: PersonalClient
  back: () => void
}) {
  const [request, setRequest] = useState<Request>({ year: null, attempt: 0 })
  const [read, setRead] = useState<Read | null>(null)
  useEffect(() => {
    let live = true
    account.stats(request.year).then(
      (stats) => live && setRead({ request, kind: 'ready', stats }),
      () => live && setRead({ request, kind: 'error' }),
    )
    return () => {
      live = false
    }
  }, [account, request])
  const shown = read?.request === request ? read : { kind: 'loading' as const }
  const setYear = (year: number | null) => setRequest({ year, attempt: 0 })
  return (
    <>
      <Choice quiet onPress={back}>
        <Text className={label}>Voltar</Text>
      </Choice>
      <Text accessibilityRole="header" className={heading}>
        Suas estatísticas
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
          <YearTabs stats={shown.stats} pick={setYear} />
          <StatsBody stats={shown.stats} />
        </>
      )}
    </>
  )
}
