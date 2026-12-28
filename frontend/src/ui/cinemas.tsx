import { seatCheckKey } from '#/content/seat-checks'
import { SeatComparison, useInventory, type Refresh } from './cinema-comparison'
import type { Inventory } from './cinema-checkout'
import { lazy, Suspense, useState } from 'react'
import type { CinemaSchedule, Showtime } from '@filmes/finder/cinema-schedules'
import { CinemaRadius, useCinemaRadius } from './cinema-radius'
import type { LocationProvider } from './trip-origin'
import { BACK_TO_EXPLORE } from './dates'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { TextField } from './ds/field'
import { filterShowtimes } from './cinema-features'
import {
  dateLabel,
  ticketPrice,
  modes,
  saleLabel,
} from '@filmes/finder/cinema-schedules'
import { useShowtimeFilters } from './use-showtime-filters'
import { Exclusions, ShowtimeFilters } from './showtime-filters'
import { Screen } from './ds/page-head'

const CinemaCheckout = lazy(() => import('./cinema-checkout'))

const fold = (text: string) =>
  text.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function CheckSeats({
  item,
  inventory,
}: {
  item: Showtime
  inventory: Inventory
}) {
  const [pending, setPending] = useState(false)
  async function check() {
    setPending(true)
    await inventory
      .check({ ids: [seatCheckKey(item)], purchase: false })
      .finally(() => setPending(false))
  }
  return (
    <div className="flex flex-wrap gap-2">
      {item.canCheckSeats && (
        <Button
          variant="secondary"
          onClick={check}
          disabled={!!inventory.pending}
        >
          {pending ? 'Verificando assentos' : 'Verificar assentos'} ·{' '}
          {item.time}
        </Button>
      )}
      <ShowtimeLink showtime={item} />
    </div>
  )
}

function ShowtimeLink({ showtime }: { showtime: Showtime }) {
  const { checkout, cinema, time, room, day } = showtime
  return (
    <AppLink
      href={checkout ?? cinema.url}
      target="_blank"
      rel="noreferrer"
      className={buttonClass({
        variant: 'secondary',
        className: 'tabular-nums',
      })}
      aria-label={[
        time,
        showtime.title,
        room,
        dateLabel(day),
        cinema.name,
        checkout ? 'Abrir venda oficial' : 'Ver cinema',
      ].join(' · ')}
    >
      {time}
      {!checkout && ' · Ver cinema'}
    </AppLink>
  )
}

type FilmTimesProps = {
  items: Showtime[]
  inventory: Inventory
  blocks: ReturnType<typeof filterShowtimes>['blocks']
  label: ReturnType<typeof useCinemaRadius>['label']
  missing: Map<Showtime, string[]>
}

function FilmTimes(props: FilmTimesProps) {
  const { items } = props
  const first = items[0]!
  const rooms = Map.groupBy(items, (item) =>
    JSON.stringify([
      item.day,
      item.cinema.id,
      item.room,
      item.features,
      item.preSale,
      item.price,
      item.fee,
      item.seatMap !== undefined && seatCheckKey(item),
    ]),
  )
  return (
    <article className="flex flex-col gap-3 rounded-md border border-line bg-raised p-4">
      <h3 className="text-title-m">{first.title}</h3>
      {[...rooms].map(([key, times]) => (
        <RoomTimes key={key} {...props} items={times} />
      ))}
    </article>
  )
}

function RoomTimes({
  items: times,
  blocks,
  inventory,
  label,
  missing,
}: FilmTimesProps) {
  const item = times[0]!
  const { day, cinema, room, features, preSale } = item
  const block = blocks.get(item)
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      <p className="text-body-m font-bold">{label(cinema)}</p>
      <p className="text-caption text-fg-2">
        {[dateLabel(day), room, ...features, saleLabel(preSale)].join(' · ')}
      </p>
      <p className="text-caption text-fg-2">{ticketPrice(item)}</p>
      {!!missing.get(item)?.length && (
        <p className="text-caption">
          Conferir: {missing.get(item)?.join(', ')}
        </p>
      )}
      {item.seatMap && !block && (
        <p className="text-caption">
          Mapa inconclusivo em {item.seatMap.checkedAt}. Confira na venda
          oficial.
        </p>
      )}
      {item.seatMap === null && (
        <p role="status" className="text-caption">
          Não foi possível verificar os assentos. Confira no site de venda.
        </p>
      )}
      {block ? (
        <Suspense fallback={null}>
          <CinemaCheckout
            key={seatCheckKey(item) + inventory.criteria}
            item={item}
            block={block}
            inventory={inventory}
          />
        </Suspense>
      ) : (
        <div className="flex flex-wrap gap-2">
          {times.map((item) => (
            <CheckSeats key={item.id} item={item} inventory={inventory} />
          ))}
        </div>
      )}
    </div>
  )
}

function Coverage({ schedules }: { schedules: CinemaSchedule[] }) {
  const missing = schedules.filter(
    (schedule) => schedule.unavailable || schedule.failedDays.length > 0,
  )
  return (
    <div className="flex flex-col gap-1 text-caption text-fg-2">
      {missing.length > 0 && (
        <p className="font-bold text-fg">
          {schedules.every((schedule) => schedule.unavailable)
            ? 'Programação indisponível'
            : 'Programação parcial'}
        </p>
      )}
      {missing.map(({ cinema, failedDays, unavailable }) => (
        <p key={cinema.id}>
          {cinema.name} ·{' '}
          {unavailable
            ? 'Não foi possível consultar os horários.'
            : 'Sem resposta em ' + failedDays.map(dateLabel).join(', ') + '.'}
        </p>
      ))}
      <details>
        <summary className="min-h-11 cursor-pointer py-3 font-bold text-brand-ink">
          Dias consultados e sites oficiais
        </summary>
        {schedules.map(({ cinema, days }) => (
          <div key={cinema.id}>
            <AppLink
              href={cinema.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center underline"
            >
              {cinema.name}
            </AppLink>
            {days.length > 0 && <p>{days.map(dateLabel).join(' · ')}</p>}
          </div>
        ))}
      </details>
    </div>
  )
}

function matchingFilms(
  schedules: CinemaSchedule[],
  search: string,
  mode: boolean | null,
  filters: ReturnType<typeof useShowtimeFilters>,
  radius: ReturnType<typeof useCinemaRadius>,
  exact: ReadonlySet<string> | undefined,
) {
  const query = fold(search)
  const items = schedules
    .flatMap((schedule) => schedule.showtimes)
    .filter((item) => mode === null || item.preSale === mode)
    .filter((item) =>
      exact
        ? exact.has(item.title)
        : matches(item.title, query) || matches(item.originalTitle, query),
    )
    .sort(
      (a, b) =>
        radius.proximity(a.cinema) - radius.proximity(b.cinema) ||
        (a.day + a.time).localeCompare(b.day + b.time),
    )
  return filterShowtimes(
    filters.invalid || filters.seats.invalid ? [] : items,
    filters.choices,
    filters.seats,
    (item) => {
      const reasons = filters.exclusions(item)
      if (
        radius.outsideRadius(item.cinema) &&
        !radius.favorites.has(item.cinema.id)
      )
        reasons.push('Fora do raio')
      return reasons
    },
  )
}

function matches(title: string | null, query: string) {
  return title !== null && fold(title).includes(query)
}

type CinemasProps = {
  refresh?: Refresh
  filmTitles?: string[]
  initialTitles?: string[]
  initialTitle?: string
  allShowtimes?: boolean
  location?: LocationProvider
  owner: string
  schedules: CinemaSchedule[]
}

export function Cinemas({
  refresh,
  initialTitle,
  initialTitles,
  filmTitles,
  allShowtimes = false,
  owner,
  schedules,
  location,
}: CinemasProps) {
  const radius = useCinemaRadius(owner)
  const [search, setSearch] = useState(initialTitle ?? '')
  const [mode, setMode] = useState<boolean | null>(
    initialTitle && !allShowtimes ? false : null,
  )
  const filters = useShowtimeFilters(owner)
  const { inventory, updated } = useInventory(schedules, filters, refresh)
  const exact =
    filmTitles ??
    (search === initialTitle ? (initialTitles ?? [search]) : undefined)
  const { results, missing, excluded, blocks } = matchingFilms(
    updated,
    search,
    mode,
    filters,
    radius,
    exact && new Set(exact),
  )
  const programme = (
    <>
      <CinemaRadius
        location={location}
        radius={radius}
        cinemas={schedules.map((schedule) => schedule.cinema)}
      />
      <ShowtimeFilters schedules={schedules} filters={filters} />
      <Coverage schedules={schedules} />
      <SeatComparison items={results} inventory={inventory} />
      <Exclusions excluded={excluded} />
      {!filters.invalid &&
        !filters.seats.invalid &&
        !schedules.every((schedule) => schedule.unavailable) &&
        (results.length > 0 || !excluded.length) && (
          <FilmResults
            inventory={inventory}
            blocks={blocks}
            items={results}
            radius={radius}
            missing={missing}
          />
        )}
    </>
  )
  if (filmTitles) return <div className="flex flex-col gap-4">{programme}</div>
  return (
    <Screen
      title="Cinemas"
      back={BACK_TO_EXPLORE}
      lead="Escolha um horário para abrir a venda oficial."
    >
      <CinemaSearch
        search={search}
        setSearch={setSearch}
        mode={mode}
        setMode={setMode}
        schedules={schedules}
      />
      {programme}
    </Screen>
  )
}

function FilmResults({
  inventory,
  blocks,
  missing,
  items,
  radius,
}: {
  items: Showtime[]
  inventory: Inventory
  blocks: ReturnType<typeof filterShowtimes>['blocks']
  missing: Map<Showtime, string[]>
  radius: ReturnType<typeof useCinemaRadius>
}) {
  const groups = radius.groups(
    items,
    (item) => !!blocks.get(item) && !missing.get(item)?.length,
  )
  const { label } = radius
  return groups.every((group) => !group.films.size) ? (
    <p role="status">Nenhum horário encontrado na programação consultada.</p>
  ) : (
    groups.map(
      ({ title: heading, films }) =>
        films.size > 0 && (
          <section key={heading} className="flex flex-col gap-3">
            <h2 className="text-title-m">{heading}</h2>
            {[...films.values()].some((times) =>
              times.some((item) => !blocks.get(item)),
            ) && (
              <p className="text-body-m text-fg-2">
                Assentos não verificados nos horários sem indicação de lugares.
                Confira no site de venda.
              </p>
            )}
            <div className="grid items-start gap-4 min-[900px]:grid-cols-2">
              {[...films].map(([title, items]) => (
                <FilmTimes
                  inventory={inventory}
                  blocks={blocks}
                  missing={missing}
                  label={label}
                  key={title}
                  items={items}
                />
              ))}
            </div>
          </section>
        ),
    )
  )
}

function CinemaSearch({
  search,
  setSearch,
  mode,
  setMode,
  schedules,
}: {
  search: string
  setSearch: (value: string) => void
  mode: boolean | null
  setMode: (mode: boolean | null) => void
  schedules: CinemaSchedule[]
}) {
  return (
    <div className="flex flex-col gap-3">
      <TextField
        label="Buscar filme"
        type="search"
        icon="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        {modes.map(({ value, label }) => (
          <Button
            key={label}
            size="seat"
            selected={mode === value}
            aria-pressed={mode === value}
            onClick={() => setMode(value)}
          >
            {label}
          </Button>
        ))}
      </div>
      {mode !== null &&
        schedules.some((schedule) =>
          schedule.showtimes.some((item) => item.preSale === null),
        ) && (
          <p className="text-caption text-fg-2">
            Os horários sem informação de pré-venda aparecem só em Todos.
          </p>
        )}
    </div>
  )
}
