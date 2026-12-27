import { useEffect, useState } from 'react'
import {
  useHydrated,
  useRouteContext,
  useNavigate,
} from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  calendarDays,
  calendarKind,
  calendarPeriod,
  nextBroadcast,
} from '@filmes/finder/episode-calendar'
import { readFailed } from '@filmes/finder/failure-report'
import { readCalendar } from '#/content/gallery'
import { releasesHref, seasonPath, type ReleasesSearch } from '#/content/paths'
import { plainClick } from './plain-click'
import { weekdayDate } from './dates'
import { AppLink, Button } from './ds/button'
import { buttonClass, CHOSEN_CURRENT } from './ds/button-class'
import { cx } from './ds/cx'

type Page = NonNullable<Awaited<ReturnType<typeof readCalendar>>>
type Item = Page['items'][number]

function Choice({
  search,
  active,
  label,
}: {
  search: ReleasesSearch
  active: boolean
  label: string
}) {
  const navigate = useNavigate()
  return (
    <AppLink
      href={releasesHref(search)}
      onClick={(event) => {
        if (!plainClick(event)) return
        event.preventDefault()
        void navigate({
          to: '/explorar',
          search: { destaque: 'lancamentos', ...search },
        })
      }}
      aria-current={active ? 'page' : undefined}
      className={cx(
        buttonClass({ variant: 'secondary', size: 'compact' }),
        CHOSEN_CURRENT,
      )}
    >
      {label}
    </AppLink>
  )
}

export function ReleaseViews({
  search,
  today,
}: {
  search: ReleasesSearch
  today?: string
}) {
  const data = search.data ?? today
  const tipo = calendarKind(search)
  return (
    <nav
      aria-label="Visualização de lançamentos"
      className="my-3 flex flex-wrap gap-2"
    >
      <Choice label="Lista" active={!search.vista} search={{ tipo }} />
      <Choice
        label="Semana"
        active={search.vista === 'semana'}
        search={{ vista: 'semana', data, tipo, todas: search.todas }}
      />
      <Choice
        label="Temporada"
        active={search.vista === 'temporada'}
        search={{ vista: 'temporada', data, tipo }}
      />
    </nav>
  )
}

type OpenShow = (show: string, season?: number) => void

export function CalendarRoute({
  search,
  open,
}: {
  search: ReleasesSearch
  open: OpenShow
}) {
  const { owner } = useRouteContext({ from: '/explorar' })
  const hydrated = useHydrated()
  const timeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone
  const query = useQuery({
    queryKey: ['episode-calendar', owner?.person, search, timeZone],
    queryFn: () =>
      readCalendar({ data: { search, timeZone } }).catch(readFailed),
    enabled: hydrated,
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  })
  if (query.isPending) return <p role="status">Carregando calendário…</p>
  if (!query.data)
    return (
      <div role="alert">
        Não foi possível carregar o calendário.{' '}
        <Button variant="secondary" onClick={() => void query.refetch()}>
          Tentar de novo
        </Button>
      </div>
    )
  return (
    <Calendar
      page={query.data}
      search={search}
      personal={!!owner}
      open={open}
    />
  )
}

function Countdown({ items }: { items: Item[] }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let timer: ReturnType<typeof setInterval> | undefined
    function update() {
      clearInterval(timer)
      if (!motion.matches) timer = setInterval(() => setNow(Date.now()), 60000)
    }
    update()
    motion.addEventListener('change', update)
    return () => {
      clearInterval(timer)
      motion.removeEventListener('change', update)
    }
  }, [])
  const next = nextBroadcast(items, now)
  return (
    next && (
      <p
        role="timer"
        aria-live="off"
        className="rounded-md bg-brand-tint p-3 text-body-m"
      >
        <strong>Em {next.remaining}</strong> · {next.item.title} · Episódio{' '}
        {next.item.number}
      </p>
    )
  )
}

function Broadcast({
  item,
  personal,
  open,
}: {
  item: Item
  personal: boolean
  open?: OpenShow
}) {
  return (
    <li className="flex items-center gap-3 border-b border-line py-2">
      <AppLink
        className={cx(buttonClass({ variant: 'row' }), 'min-w-0 flex-1')}
        href={seasonPath(item.show, 'show', item.season ?? undefined)}
        onClick={(event) => {
          if (!open || !plainClick(event)) return
          event.preventDefault()
          open(item.show, item.season ?? undefined)
        }}
      >
        <span className="min-w-0 break-words">
          <strong className="block text-body-m">{item.title}</strong>
          <span className="text-body-m text-fg-2">
            {item.season !== null && `Temporada ${item.season} · `}Episódio{' '}
            {item.number} · {item.time ?? 'Horário a confirmar'}
            {personal && item.watched && ' · Já vi'}
          </span>
        </span>
      </AppLink>
      {item.url && (
        <AppLink
          className={buttonClass({ variant: 'quiet' })}
          href={item.url}
          target="_blank"
          rel="noreferrer"
        >
          {item.source === 'simkl' ? 'Simkl' : 'TMDB'}
          <span className="sr-only">
            {' '}
            · {item.title}, episódio {item.number}
          </span>
        </AppLink>
      )}
    </li>
  )
}

export function Calendar({
  page,
  search,
  personal,
  open,
}: {
  open?: OpenShow
  page: Page
  search: ReleasesSearch
  personal: boolean
}) {
  const { view, from, to, items } = page
  const period = calendarPeriod(view, from, to)
  const week = view === 'week'
  const here = { ...search, data: from }
  const move = (data: string, label: string) => (
    <AppLink
      data-route
      className={buttonClass({ variant: 'quiet' })}
      href={releasesHref({ ...here, data })}
    >
      {label}
    </AppLink>
  )
  return (
    <section
      aria-label="Calendário de episódios"
      className="mx-auto grid w-full max-w-3xl gap-4 py-2"
    >
      <header className="grid gap-1">
        <h2 aria-live="polite" className="text-center text-title-m">
          {period.label}
        </h2>
        <nav aria-label="Período" className="flex flex-wrap justify-between">
          {move(
            period.previous,
            week ? 'Semana anterior' : 'Temporada anterior',
          )}
          {move(period.next, week ? 'Próxima semana' : 'Próxima temporada')}
        </nav>
      </header>
      {week && (
        <div className="grid gap-2">
          {personal && (
            <nav aria-label="Acompanhamento" className="flex flex-wrap gap-2">
              <Choice
                label="Acompanho"
                active={!search.todas}
                search={{ ...here, todas: undefined }}
              />
              <Choice
                label="Todas"
                active={!!search.todas}
                search={{ ...here, todas: 'sim' }}
              />
            </nav>
          )}
          <nav aria-label="Tipo de série" className="flex flex-wrap gap-2">
            {(
              [
                ['Tudo', undefined],
                ['Séries', 'serie'],
                ['Anime', 'anime'],
              ] as const
            ).map(([label, tipo]) => (
              <Choice
                key={label}
                label={label}
                active={calendarKind(search) === tipo}
                search={{ ...here, tipo, 'sem-tipo': undefined }}
              />
            ))}
          </nav>
        </div>
      )}
      <p className="text-body-m text-fg-2">
        Horários no seu fuso ({page.timeZone}). Para anime, vale a exibição no
        Japão. A estreia no streaming no Brasil pode ser em outro horário.
      </p>
      {!items.length && (
        <p role="status">
          {week
            ? 'Nenhum episódio nesta semana.'
            : 'Nenhum anime nesta temporada.'}
        </p>
      )}
      {items.length > 0 && <Countdown key={releasesHref(here)} items={items} />}
      {calendarDays(items).map(([date, rows]) => (
        <section key={date} aria-label={weekdayDate(date)}>
          <h3 className="text-title-s">
            <time dateTime={date}>{weekdayDate(date)}</time>
          </h3>
          <ul>
            {rows.map((item) => (
              <Broadcast
                key={item.id}
                item={item}
                personal={personal}
                open={open}
              />
            ))}
          </ul>
        </section>
      ))}
    </section>
  )
}
