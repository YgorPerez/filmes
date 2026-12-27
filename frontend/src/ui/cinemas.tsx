import { useState } from 'react'
import type { CinemaSchedule, Showtime } from '#/content/cinemas'
import { BACK_TO_EXPLORE } from './dates'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { TextField } from './ds/field'
import { filterShowtimes, dateLabel, ticketPrice } from './cinema-features'
import { useShowtimeFilters } from './use-showtime-filters'
import { Exclusions, ShowtimeFilters } from './showtime-filters'
import { Screen } from './ds/page-head'

const fold = (text: string) =>
  text.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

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

const modes = [
  { label: 'Todos', value: null },
  { label: 'Em cartaz', value: false },
  { label: 'Pré-venda', value: true },
]

const saleLabel = (sale: boolean | null) =>
  sale === null ? 'Pré-venda não informada' : sale ? 'Pré-venda' : 'Em cartaz'

function FilmTimes({
  items,
  blocks,
  missing,
}: {
  items: Showtime[]
  blocks: ReturnType<typeof filterShowtimes>['blocks']
  missing: Map<Showtime, string[]>
}) {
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
      item.seatMap && item.id,
    ]),
  )
  return (
    <article className="flex flex-col gap-3 rounded-md border border-line bg-raised p-4">
      <h3 className="text-title-m">{first.title}</h3>
      {[...rooms].map(([key, times]) => {
        const { day, cinema, room, features, preSale } = times[0]!
        const block = blocks.get(times[0]!)
        return (
          <div
            key={key}
            className="flex flex-col gap-2 border-t border-line pt-3"
          >
            <p className="text-body-m font-bold">{cinema.name}</p>
            <p className="text-caption text-fg-2">
              {[dateLabel(day), room, ...features, saleLabel(preSale)].join(
                ' · ',
              )}
            </p>
            <p className="text-caption text-fg-2">{ticketPrice(times[0]!)}</p>
            {block && (
              <p className="text-body-m font-bold">
                {block.labels.join(', ')} · {block.row}ª fileira · Verificado em{' '}
                {block.checkedAt}
              </p>
            )}
            {!!missing.get(times[0]!)?.length && (
              <p className="text-caption">
                Conferir: {missing.get(times[0]!)?.join(', ')}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {times.map((item) => (
                <ShowtimeLink key={item.id} showtime={item} />
              ))}
            </div>
          </div>
        )
      })}
    </article>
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
) {
  const query = fold(search)
  const items = schedules
    .flatMap((schedule) => schedule.showtimes)
    .filter((item) => mode === null || item.preSale === mode)
    .filter(
      (item) =>
        matches(item.title, query) || matches(item.originalTitle, query),
    )
    .filter(filters.matches)
    .filter(() => !filters.seats.invalid)
    .sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time))
  return filterShowtimes(items, filters.choices, filters.seats)
}

function matches(title: string | null, query: string) {
  return title !== null && fold(title).includes(query)
}

export function Cinemas({
  owner,
  schedules,
}: {
  owner: string
  schedules: CinemaSchedule[]
}) {
  const [search, setSearch] = useState('')
  const [mode, setMode] = useState<boolean | null>(null)
  const filters = useShowtimeFilters(owner)
  const { results, missing, excluded, blocks } = matchingFilms(
    schedules,
    search,
    mode,
    filters,
  )
  const groups = Map.groupBy(results, (item) =>
    blocks.get(item) && !missing.get(item)?.length
      ? 'Assentos disponíveis'
      : 'A conferir',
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
      <ShowtimeFilters schedules={schedules} filters={filters} />
      <Coverage schedules={schedules} />
      <Exclusions excluded={excluded} />
      {!filters.invalid &&
        !filters.seats.invalid &&
        !schedules.every((schedule) => schedule.unavailable) &&
        (groups.size > 0 || !excluded.length) &&
        (groups.size ? (
          [...groups].map(([heading, items]) => (
            <FilmResults
              heading={heading}
              key={heading}
              blocks={blocks}
              films={Map.groupBy(items, (item) => item.title)}
              missing={missing}
            />
          ))
        ) : (
          <p role="status">
            Nenhum horário encontrado na programação consultada.
          </p>
        ))}
    </Screen>
  )
}

function FilmResults({
  heading,
  blocks,
  films,
  missing,
}: {
  blocks: ReturnType<typeof filterShowtimes>['blocks']
  heading: string
  films: Map<string, Showtime[]>
  missing: Map<Showtime, string[]>
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-title-m">{heading}</h2>
      {heading === 'A conferir' && (
        <p className="text-body-m text-fg-2">
          Assentos não verificados. Confira os lugares no site de venda.
        </p>
      )}
      <div className="grid items-start gap-4 min-[900px]:grid-cols-2">
        {[...films].map(([title, items]) => (
          <FilmTimes
            blocks={blocks}
            key={title}
            items={items}
            missing={missing}
          />
        ))}
      </div>
    </section>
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
