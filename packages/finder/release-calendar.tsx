import { useEffect, useState } from 'react'
import { AccessibilityInfo, Text, View } from 'react-native'
import { Choice, label } from './access'
import { weekdayDate } from './dates'
import {
  airingLabel,
  CALENDAR_WORDS,
  calendarDays,
  calendarKind,
  calendarSearch,
  calendarPeriod,
  nextBroadcast,
  watchCountdown,
  type CalendarPage,
  type CalendarSearch,
} from './episode-calendar'
import { reportFailure } from './failure-report'
import { useBroughtIn } from './use-landing'
import { SectionTitle } from './page-parts'

type Navigation = {
  search: CalendarSearch
  change: (next: CalendarSearch) => void
}

export function ReleaseViews({
  search,
  change,
  preferred,
  animeCalendar,
}: Navigation & { preferred?: boolean; animeCalendar?: boolean }) {
  const { data, vista, todas } = search
  const tipo = calendarKind(search)
  return (
    <View className="flex-row flex-wrap gap-2">
      <Choice compact selected={!vista} onPress={() => change({ tipo })}>
        <Text className={label}>Lista</Text>
      </Choice>
      <Choice
        compact
        selected={vista === 'semana'}
        preferred={preferred && vista === 'semana'}
        onPress={() => change({ vista: 'semana', data, tipo, todas })}
      >
        <Text className={label}>{CALENDAR_WORDS.week.title}</Text>
      </Choice>
      {animeCalendar && (
        <Choice
          compact
          selected={vista === 'temporada'}
          preferred={preferred && vista === 'temporada'}
          onPress={() => change({ vista: 'temporada', data, tipo })}
        >
          <Text className={label}>{CALENDAR_WORDS.season.title}</Text>
        </Choice>
      )}
    </View>
  )
}

type Actions = Navigation & {
  broadcast?: string
  open: (item: CalendarPage['items'][number]) => void
  source: (url: string) => void
}

export function CalendarRead({
  read,
  ...actions
}: Actions & { read: () => Promise<CalendarPage> }) {
  const [page, setPage] = useState<CalendarPage | null>()
  useEffect(() => {
    if (page !== undefined) return
    let current = true
    void read().then(
      (value) => {
        if (current) setPage(value)
      },
      (error: unknown) => {
        reportFailure({ operation: 'page', error })
        if (current) setPage(null)
      },
    )
    return () => {
      current = false
    }
  }, [read, page])
  if (page) return <ReleaseCalendar {...actions} page={page} />
  return (
    <>
      <ReleaseViews {...actions} preferred={page === null} />
      {page === null ? (
        <>
          <Text className={label}>Não foi possível carregar o calendário.</Text>
          <Choice
            onPress={() => {
              setPage(undefined)
            }}
          >
            <Text className={label}>Tentar de novo</Text>
          </Choice>
        </>
      ) : (
        <Text className={label}>Carregando calendário…</Text>
      )}
    </>
  )
}

function Countdown({ items }: Pick<CalendarPage, 'items'>) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(
    () =>
      watchCountdown(AccessibilityInfo, setNow, (error) =>
        reportFailure({ operation: 'page', error }),
      ),
    [],
  )
  const next = nextBroadcast(items, now)
  return (
    next && (
      <Text className={label}>
        Em {next.remaining} · {next.item.title} · Episódio {next.item.number}
      </Text>
    )
  )
}

export function ReleaseCalendar({
  page,
  search: requested,
  change,
  broadcast,
  open,
  source,
}: Actions & { page: CalendarPage }) {
  const brought = useBroughtIn()
  const animeCalendar = page.animeCalendar !== false
  const search = calendarSearch(requested, animeCalendar)
  const { view, from, to, items } = page
  const words = CALENDAR_WORDS[view]
  const period = calendarPeriod(view, from, to)
  const here = { ...search, data: from }
  const choice = (text: string, next: CalendarSearch, selected?: boolean) => (
    <Choice key={text} compact selected={selected} onPress={() => change(next)}>
      <Text className={label}>{text}</Text>
    </Choice>
  )
  return (
    <View className="gap-group">
      <ReleaseViews
        search={search}
        animeCalendar={animeCalendar}
        change={change}
        preferred={!items.some((item) => item.id === broadcast)}
      />
      <SectionTitle>{period.label}</SectionTitle>
      <View className="flex-row flex-wrap justify-between gap-2">
        {choice(words.previous, { ...here, data: period.previous })}
        {choice(words.next, { ...here, data: period.next })}
      </View>
      {view === 'week' && (
        <>
          <View className="flex-row flex-wrap gap-2">
            {choice(
              CALENDAR_WORDS.followed,
              { ...here, todas: undefined },
              !search.todas,
            )}
            {choice(
              CALENDAR_WORDS.all,
              { ...here, todas: 'sim' },
              !!search.todas,
            )}
          </View>
          {animeCalendar && (
            <View className="flex-row flex-wrap gap-2">
              {CALENDAR_WORDS.kinds.map(([text, tipo]) =>
                choice(
                  text,
                  { ...here, tipo, 'sem-tipo': undefined },
                  calendarKind(search) === tipo,
                ),
              )}
            </View>
          )}
        </>
      )}
      <Text className="text-body-m text-fg-2">
        {CALENDAR_WORDS.note(page.timeZone, animeCalendar)}
      </Text>
      {items.length ? (
        <Countdown items={items} />
      ) : (
        <Text className={label}>{words.empty}</Text>
      )}
      {calendarDays(items).map(([date, rows]) => (
        <View key={date} className="gap-2">
          <SectionTitle>{weekdayDate(date)}</SectionTitle>
          {rows.map((item) => (
            <View
              key={item.id}
              {...(item.id === broadcast ? brought : {})}
              className="flex-row items-center gap-2"
            >
              <View className="flex-1">
                <Choice
                  preferred={item.id === broadcast}
                  onPress={() => open(item)}
                >
                  <View className="shrink gap-1">
                    <Text className={label}>{item.title}</Text>
                    <Text className="text-caption text-fg-2">
                      {airingLabel(item, true)}
                    </Text>
                  </View>
                </Choice>
              </View>
              {item.url && (
                <Choice
                  quiet
                  accessibilityLabel={`${item.source === 'simkl' ? 'Simkl' : 'TMDB'} · ${item.title}, episódio ${item.number}`}
                  onPress={() => item.url && source(item.url)}
                >
                  <Text className={label}>
                    {item.source === 'simkl' ? 'Simkl' : 'TMDB'}
                  </Text>
                </Choice>
              )}
            </View>
          ))}
        </View>
      ))}
    </View>
  )
}
