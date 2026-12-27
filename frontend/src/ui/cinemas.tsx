import { reportFailure } from '@filmes/finder/failure-report'
import type { Inventory } from './cinema-checkout'
import { lazy, Suspense, useRef, useState } from 'react'
import type {
  CinemaSchedule,
  Showtime,
  SeatMap,
} from '@filmes/finder/cinema-schedules'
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
  showtimeKey,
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
    await inventory.check(showtimeKey(item)).finally(() => setPending(false))
  }
  return (
    <div className="flex flex-wrap gap-2">
      {item.canCheckSeats && (
        <Button variant="secondary" onClick={check} disabled={pending}>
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
      item.seatMap !== undefined && item.id,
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
      {item.seatMap === null && (
        <p role="status" className="text-caption">
          Não foi possível verificar os assentos. Confira no site de venda.
        </p>
      )}
      {block ? (
        <Suspense fallback={null}>
          <CinemaCheckout
            key={inventory.criteria}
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
  exact: boolean,
) {
  const query = fold(search)
  const items = schedules
    .flatMap((schedule) => schedule.showtimes)
    .filter((item) => mode === null || item.preSale === mode)
    .filter((item) =>
      exact
        ? item.title === search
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
  refresh?: (id: string) => Promise<SeatMap | null>
  initialTitle?: string
  location?: LocationProvider
  owner: string
  schedules: CinemaSchedule[]
}

function useInventory(
  schedules: CinemaSchedule[],
  filters: ReturnType<typeof useShowtimeFilters>,
  refresh: CinemasProps['refresh'] = async () => null,
) {
  const [maps, setMaps] = useState(() => new Map<string, SeatMap | null>())
  const requests = useRef(new Map<string, Promise<SeatMap | null>>())
  const inventory = {
    async check(id: string) {
      // Reuse an in-flight check when the user changes filters and returns.
      const pending =
        requests.current.get(id) ??
        refresh(id).catch((error: unknown) => {
          reportFailure({
            operation: 'action',
            code:
              error instanceof TypeError
                ? 'cinema_seats_network'
                : 'cinema_seats_failed',
          })
          return null
        })
      requests.current.set(id, pending)
      const map = await pending
      requests.current.delete(id)
      setMaps((current) => new Map(current).set(id, map))
    },
    criteria: JSON.stringify([
      filters.choices,
      filters.seats.partySize,
      filters.seats.minimumRow,
    ]),
  }
  const updated = schedules.map((schedule) => ({
    ...schedule,
    showtimes: schedule.showtimes.map((item) => {
      const map = maps.get(showtimeKey(item))
      return map === undefined ? item : { ...item, seatMap: map }
    }),
  }))
  return { inventory, updated }
}

export function Cinemas({
  refresh,
  initialTitle,
  owner,
  schedules,
  location,
}: CinemasProps) {
  const radius = useCinemaRadius(owner)
  const [search, setSearch] = useState(initialTitle ?? '')
  const [mode, setMode] = useState<boolean | null>(initialTitle ? false : null)
  const filters = useShowtimeFilters(owner)
  const { inventory, updated } = useInventory(schedules, filters, refresh)
  const { results, missing, excluded, blocks } = matchingFilms(
    updated,
    search,
    mode,
    filters,
    radius,
    search === initialTitle,
  )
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
      <CinemaRadius
        location={location}
        radius={radius}
        cinemas={schedules.map((schedule) => schedule.cinema)}
      />
      <ShowtimeFilters schedules={schedules} filters={filters} />
      <Coverage schedules={schedules} />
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
