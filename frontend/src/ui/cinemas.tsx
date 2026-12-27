import { useState } from 'react'
import type { CinemaSchedule, Showtime } from '#/content/cinemas'
import { CinemaRadius, useCinemaRadius } from './cinema-radius'
import type { LocationProvider } from './trip-origin'
import { BACK_TO_EXPLORE } from './dates'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { TextField } from './ds/field'
import { Screen } from './ds/page-head'

const fold = (text: string) =>
  text.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const dateLabel = (day: string) => day.split('-').reverse().join('/')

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
  label,
}: {
  items: Showtime[]
  label: ReturnType<typeof useCinemaRadius>['label']
}) {
  const first = items[0]!
  const rooms = Map.groupBy(items, (item) =>
    JSON.stringify([
      item.day,
      item.cinema.id,
      item.room,
      item.features,
      item.preSale,
    ]),
  )
  return (
    <article className="flex flex-col gap-3 rounded-md border border-line bg-raised p-4">
      <h3 className="text-title-m">{first.title}</h3>
      {[...rooms].map(([key, times]) => {
        const { day, cinema, room, features, preSale } = times[0]!
        return (
          <div
            key={key}
            className="flex flex-col gap-2 border-t border-line pt-3"
          >
            <p className="text-body-m font-bold">{label(cinema)}</p>
            <p className="text-caption text-fg-2">
              {[dateLabel(day), room, ...features, saleLabel(preSale)].join(
                ' · ',
              )}
            </p>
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
) {
  const query = fold(search)
  return schedules
    .flatMap((schedule) => schedule.showtimes)
    .filter((item) => mode === null || item.preSale === mode)
    .filter(
      (item) =>
        matches(item.title, query) || matches(item.originalTitle, query),
    )
    .sort((a, b) => (a.day + a.time).localeCompare(b.day + b.time))
}

function matches(title: string | null, query: string) {
  return title !== null && fold(title).includes(query)
}

export function Cinemas({
  owner,
  schedules,
  location,
}: {
  location?: LocationProvider
  owner: string
  schedules: CinemaSchedule[]
}) {
  const radius = useCinemaRadius(owner)
  const [search, setSearch] = useState('')
  const [mode, setMode] = useState<boolean | null>(null)
  const items = matchingFilms(schedules, search, mode)
  return (
    <Screen
      title="Cinemas"
      back={BACK_TO_EXPLORE}
      lead="Escolha um horário para abrir a venda oficial."
    >
      <div className="flex flex-col gap-3">
        <TextField
          label="Buscar filme"
          type="search"
          icon="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <SaleModes mode={mode} setMode={setMode} schedules={schedules} />
      </div>
      <CinemaRadius
        location={location}
        radius={radius}
        cinemas={schedules.map((schedule) => schedule.cinema)}
      />
      <Coverage schedules={schedules} />
      {!schedules.every((schedule) => schedule.unavailable) && (
        <FilmResults items={items} radius={radius} />
      )}
    </Screen>
  )
}

function SaleModes({
  mode,
  setMode,
  schedules,
}: {
  mode: boolean | null
  setMode: (mode: boolean | null) => void
  schedules: CinemaSchedule[]
}) {
  return (
    <>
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
    </>
  )
}

function FilmResults({
  items,
  radius,
}: {
  items: Showtime[]
  radius: ReturnType<typeof useCinemaRadius>
}) {
  const groups = radius.groups(items)
  const { label } = radius
  return groups.every((group) => !group.films.size) ? (
    <p role="status">Nenhum horário encontrado na programação consultada.</p>
  ) : (
    groups.map(
      ({ title: heading, films }) =>
        films.size > 0 && (
          <section key={heading} className="flex flex-col gap-3">
            <h2 className="text-title-m">{heading}</h2>
            <p className="text-body-m text-fg-2">
              Assentos não verificados. Confira os lugares no site de venda.
            </p>
            <div className="grid items-start gap-4 min-[900px]:grid-cols-2">
              {[...films].map(([title, items]) => (
                <FilmTimes label={label} key={title} items={items} />
              ))}
            </div>
          </section>
        ),
    )
  )
}
