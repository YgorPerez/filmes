import { seatCheckKey } from '#/content/seat-checks'
import {
  SeatComparison,
  useInventory,
  type Refresh,
  useChecks,
} from './cinema-comparison'
import type { Inventory } from './cinema-checkout'
import {
  lazy,
  Suspense,
  useState,
  type ReactNode,
  useLayoutEffect,
  useRef,
} from 'react'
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
import { FilmShowtimeFilters } from './film-showtime-filters'
import { Screen } from './ds/page-head'

const CinemaCheckout = lazy(() => import('./cinema-checkout'))

const fold = (text: string) =>
  text.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

type TimeProps = { item: Showtime; inventory: Inventory }

function CheckSeats({ item, inventory }: TimeProps) {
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
          aria-busy={pending}
        >
          {pending ? 'Verificando assentos' : 'Verificar assentos'} ·{' '}
          {item.time}
        </Button>
      )}
      <ShowtimeLink showtime={item} />
    </div>
  )
}

function checkingTime({ pending }: Inventory, id: string) {
  return !!pending && !pending.purchase && pending.ids[0] === id
}

function FilmTime({
  item,
  inventory,
}: {
  item: Showtime
  inventory: FilmInventory
}) {
  const time = useRef<HTMLButtonElement>(null)
  const id = seatCheckKey(item)
  const selected = inventory.selected === id
  const pending = selected && checkingTime(inventory, id)
  // Make room on tap after reserving the result slot, never on a slow response.
  useLayoutEffect(() => {
    const target = time.current
    if (
      pending &&
      target === document.activeElement &&
      target &&
      target.getBoundingClientRect().bottom > window.innerHeight * 0.42
    )
      target.scrollIntoView({ block: 'start' })
  }, [pending])
  return (
    <div className="flex flex-col">
      {item.canCheckSeats && (
        <Button
          variant="secondary"
          aria-label={[
            item.time,
            pending ? 'Verificando assentos' : 'Verificar assentos',
            item.title,
            dateLabel(item.day),
            item.room,
            item.cinema.name,
          ].join(' · ')}
          ref={time}
          className="scroll-mt-[20svh]"
          onClick={() => !inventory.pending && inventory.choose?.(id)}
          aria-disabled={!!inventory.pending}
          aria-pressed={selected}
          selected={selected}
          aria-busy={pending}
        >
          <strong className="tabular-nums">
            {item.time}
            {pending && (
              <span className="absolute" aria-hidden="true">
                …
              </span>
            )}
          </strong>
        </Button>
      )}
      <ShowtimeLink showtime={item} fallback={item.canCheckSeats} compact />
    </div>
  )
}

function ShowtimeLink({
  showtime,
  fallback,
  compact,
}: {
  showtime: Showtime
  fallback?: boolean
  compact?: boolean
}) {
  const { checkout, cinema, time, room, day } = showtime
  return (
    <AppLink
      href={checkout ?? cinema.url}
      target="_blank"
      rel="noreferrer"
      className={buttonClass({
        variant: fallback ? 'quiet' : 'secondary',
        className: fallback
          ? 'text-caption text-fg-2 underline'
          : 'tabular-nums',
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
      {!fallback && time}
      {compact
        ? checkout
          ? 'Venda oficial ↗'
          : 'Ver cinema'
        : !checkout && ' · Ver cinema'}
    </AppLink>
  )
}

type FilmInventory = Inventory & {
  selected?: string
  choose?: (id: string) => void
  detail?: (item: Showtime) => ReactNode
}

type FilmTimesProps = {
  compact?: boolean
  items: Showtime[]
  inventory: FilmInventory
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
      item.title,
      item.features,
      item.preSale,
      item.price,
      item.fee,
      item.canCheckSeats,
      item.seatMap !== undefined && seatCheckKey(item),
    ]),
  )
  return (
    <article className="flex flex-col gap-3 rounded-md border border-line bg-raised p-4">
      <h3 className="text-title-m">
        {props.compact ? props.label(first.cinema) : first.title}
      </h3>
      {props.compact &&
        items.some((item) => item.canCheckSeats && !props.blocks.get(item)) && (
          <p className="text-caption text-fg-2">
            Escolha um horário para ver os assentos.
          </p>
        )}
      {[...rooms].map(([key, times]) => (
        <RoomTimes key={key} {...props} items={times} />
      ))}
    </article>
  )
}

function shortTag(feature: string) {
  if (feature === 'Dublado') return 'Dub'
  if (feature === 'Legendado') return 'Leg'
  return feature
}

function RoomTags({ item }: { item: Showtime }) {
  const { day, room, features, preSale } = item
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-caption">
      {[...new Set(features)].map((feature) => (
        <span
          key={feature}
          className="rounded-sm bg-sunken px-2 py-1 font-bold"
        >
          <span aria-hidden="true">{shortTag(feature)}</span>
          <span className="sr-only">{feature}</span>
        </span>
      ))}
      <span className="text-fg-2">
        {[dateLabel(day).slice(0, 5), room, saleLabel(preSale)].join(' · ')}
      </span>
    </div>
  )
}

function RoomTimes({
  compact,
  items: times,
  blocks,
  inventory,
  label,
  missing,
}: FilmTimesProps) {
  const item = times[0]!
  const { day, cinema, room, features, preSale } = item
  const block = blocks.get(item)
  const unknown = missing.get(item)
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      {!compact && <p className="text-body-m font-bold">{label(cinema)}</p>}
      {compact ? (
        <RoomTags item={item} />
      ) : (
        <p className="text-caption text-fg-2">
          {[dateLabel(day), room, ...features, saleLabel(preSale)].join(' · ')}
        </p>
      )}
      <p className="text-caption text-fg-2">{ticketPrice(item)}</p>
      {!!unknown?.length && (
        <p className="text-caption">Conferir: {unknown.join(', ')}</p>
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
        <TimeChoices compact={compact} items={times} inventory={inventory} />
      )}
    </div>
  )
}

function TimeChoices({
  compact,
  items,
  inventory,
}: Pick<FilmTimesProps, 'compact' | 'items' | 'inventory'>) {
  const chosen =
    compact && items.find((item) => seatCheckKey(item) === inventory.selected)
  const Time = compact ? FilmTime : CheckSeats
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {items.map((item) => (
          <Time key={item.id} item={item} inventory={inventory} />
        ))}
      </div>
      {chosen && <div className="min-h-80">{inventory.detail?.(chosen)}</div>}
    </>
  )
}

function StillLoading({ schedules }: { schedules: CinemaSchedule[] }) {
  return schedules
    .filter((schedule) => schedule.loading)
    .map(({ cinema }) => (
      <p key={cinema.id} role="status">
        {cinema.name} · Carregando horários…
      </p>
    ))
}

export function Coverage({
  schedules,
  days,
}: {
  schedules: CinemaSchedule[]
  days?: Set<string>
}) {
  const missing = schedules
    .map((schedule) => ({
      ...schedule,
      failedDays: schedule.failedDays.filter(
        (day) => !days?.size || days.has(day),
      ),
    }))
    .filter(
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
      <StillLoading schedules={schedules} />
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
  selectedDays?: Set<string>,
) {
  const query = fold(search)
  const items = schedules
    .flatMap((schedule) => schedule.showtimes)
    .filter((item) => !selectedDays?.size || selectedDays.has(item.day))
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
    { showSeatRequirement: !selectedDays },
  )
}

function showResults(
  schedules: CinemaSchedule[],
  filters: ReturnType<typeof useShowtimeFilters>,
  matches: ReturnType<typeof matchingFilms>,
) {
  if (filters.invalid || filters.seats.invalid) return false
  if (schedules.every((schedule) => schedule.unavailable)) return false
  if (matches.results.length > 0) return true
  // Nothing found is only true once every cinema has answered.
  if (schedules.some((schedule) => schedule.loading)) return false
  return !matches.excluded.length
}

function matches(title: string | null, query: string) {
  return title !== null && fold(title).includes(query)
}

type CinemasProps = {
  refresh?: Refresh
  filmTitles?: string[]
  today?: string
  initialTitles?: string[]
  initialTitle?: string
  allShowtimes?: boolean
  location?: LocationProvider
  owner: string
  schedules: CinemaSchedule[]
}

function filmSelection(
  schedules: CinemaSchedule[],
  search: string,
  filmTitles?: string[],
  initialTitle?: string,
  initialTitles?: string[],
) {
  if (!filmTitles) {
    const exact =
      search === initialTitle ? new Set(initialTitles ?? [search]) : undefined
    return { exact, days: undefined }
  }
  const titles = new Set(filmTitles)
  const days = new Set<string>()
  for (const { showtimes } of schedules) {
    for (const { title, day } of showtimes) {
      if (titles.has(title)) days.add(day)
    }
  }
  return { exact: titles, days: [...days].sort() }
}

function useListings({
  refresh,
  initialTitle,
  initialTitles,
  filmTitles,
  allShowtimes = false,
  owner,
  schedules,
}: CinemasProps) {
  const radius = useCinemaRadius(owner)
  const [search, setSearch] = useState(initialTitle ?? '')
  const [mode, setMode] = useState<boolean | null>(
    initialTitle && !allShowtimes ? false : null,
  )
  const { exact, days } = filmSelection(
    schedules,
    search,
    filmTitles,
    initialTitle,
    initialTitles,
  )
  const filters = useShowtimeFilters(owner, days)
  const selectedDays = days && filters.days
  const { inventory, updated } = useInventory(schedules, filters, refresh)
  const selection = matchingFilms(
    updated,
    search,
    mode,
    filters,
    radius,
    exact,
    selectedDays,
  )
  const { results, missing, excluded, blocks } = selection
  const visible = showResults(schedules, filters, selection)
  return {
    radius,
    days,
    selectedDays,
    filters,
    inventory,
    visible,
    searchProps: { search, setSearch, mode, setMode, schedules },
    common: { items: results, radius, blocks, missing },
    excluded,
  }
}

function filmCriteria({
  inventory,
  filters,
  radius,
  common,
}: ReturnType<typeof useListings>) {
  return JSON.stringify([
    inventory.criteria,
    [...filters.days],
    filters.from,
    filters.until,
    radius.km,
    radius.origin,
    [...radius.favorites],
    common.items.map(seatCheckKey),
  ])
}

export function Cinemas(props: CinemasProps) {
  const { schedules, refresh, today, location } = props
  const listing = useListings(props)
  const { radius, days, filters, inventory, visible, common } = listing
  const distance = (
    <CinemaRadius
      location={location}
      radius={radius}
      cinemas={schedules.map((schedule) => schedule.cinema)}
    />
  )
  const coverage = (
    <Coverage schedules={schedules} days={listing.selectedDays} />
  )
  const exclusions = <Exclusions excluded={listing.excluded} compact={!!days} />
  if (days)
    return (
      <div className="flex flex-col gap-4">
        <FilmShowtimeFilters
          days={days}
          today={today}
          filters={filters}
          radius={radius}
        >
          {distance}
        </FilmShowtimeFilters>
        {visible && (
          <FilmChecks
            key={filmCriteria(listing)}
            refresh={refresh}
            filters={filters}
            {...common}
          />
        )}
        {exclusions}
        {coverage}
      </div>
    )
  return (
    <Screen
      title="Cinemas"
      back={BACK_TO_EXPLORE}
      lead="Escolha um horário para abrir a venda oficial."
    >
      <CinemaSearch {...listing.searchProps} />
      {distance}
      <ShowtimeFilters schedules={schedules} filters={filters} />
      {coverage}
      <SeatComparison items={common.items} inventory={inventory} />
      {exclusions}
      {visible && <FilmResults inventory={inventory} {...common} />}
    </Screen>
  )
}

type FilmProps = Pick<FilmTimesProps, 'items' | 'blocks' | 'missing'> & {
  radius: ReturnType<typeof useCinemaRadius>
}

function resultMessage(item: Showtime, stale: boolean, excluded: boolean) {
  if (stale) return 'Consulta expirada. Verifique novamente.'
  if (!item.seatMap) return 'Não foi possível verificar os assentos.'
  if (excluded)
    return 'Mapa verificado. Não há lugares juntos que atendam aos filtros.'
  return 'Mapa inconclusivo. Confira na venda oficial.'
}

// Keep the slot even if a map expires while the viewer is reading further down.
function useResultSlot() {
  const slot = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = slot.current
    if (!node) return
    // Preserve fractional pixels. Rounding offsetHeight up resizes the very
    // box being observed and triggers a second notification in the same frame.
    const observer = new ResizeObserver(([entry]) => {
      const height = entry?.borderBoxSize[0]?.blockSize
      if (node.isConnected && height) node.style.minHeight = height + 'px'
    })
    observer.observe(node, { box: 'border-box' })
    return () => observer.disconnect()
  }, [])
  return slot
}

function RetryCheck({
  item,
  inventory,
  message,
}: TimeProps & { message: string }) {
  const retry = useRef<HTMLButtonElement>(null)
  // Move focus before React detaches the retry button on success.
  useLayoutEffect(() => {
    const button = retry.current
    return () => {
      if (button && document.activeElement === button)
        button.parentElement?.focus({ preventScroll: true })
    }
  }, [])
  const id = seatCheckKey(item)
  return (
    <>
      <p role="status">{message}</p>
      <Button
        ref={retry}
        variant="secondary"
        aria-disabled={!!inventory.pending}
        aria-busy={checkingTime(inventory, id)}
        onClick={() =>
          !inventory.pending && inventory.check({ ids: [id], purchase: false })
        }
      >
        Tentar de novo · {item.time}
      </Button>
    </>
  )
}

function SeatResult({
  item,
  inventory,
  ranked,
  stale,
}: {
  item: Showtime
  inventory: Inventory
  ranked: ReturnType<typeof filterShowtimes>
  stale: boolean
}) {
  const block = ranked.blocks.get(item)
  const unknown = ranked.missing.get(item)
  const id = seatCheckKey(item)
  const retrying = checkingTime(inventory, id)
  const show = !!block && !stale && !retrying
  const slot = useResultSlot()
  return (
    <div
      ref={slot}
      tabIndex={-1}
      className="flex shrink-0 flex-col gap-2 rounded-md bg-sunken p-3"
    >
      <p className="text-body-m font-bold">
        {item.time} · {dateLabel(item.day).slice(0, 5)} · {item.cinema.name} ·{' '}
        {item.room}
      </p>
      <p className="text-caption text-fg-2">{ticketPrice(item)}</p>
      {!stale && !!unknown?.length && (
        <p className="text-caption">Conferir: {unknown.join(', ')}</p>
      )}
      {show ? (
        <Suspense fallback={null}>
          <CinemaCheckout item={item} block={block} inventory={inventory} />
        </Suspense>
      ) : (
        <RetryCheck
          item={item}
          inventory={inventory}
          message={
            retrying
              ? 'Verificando assentos'
              : resultMessage(
                  item,
                  stale,
                  ranked.excluded.some((match) => match.item === item),
                )
          }
        />
      )}
    </div>
  )
}

type FilmFilters = ReturnType<typeof useShowtimeFilters>
type Comparison = ReturnType<typeof useChecks>

function rankChecks(
  props: FilmProps,
  filters: FilmFilters,
  checks: Comparison['checks'],
) {
  const checked = props.items.flatMap((item) => {
    const check = checks.get(seatCheckKey(item))
    return check ? [{ ...item, seatMap: check.map }] : []
  })
  checked.sort(
    (a, b) =>
      props.radius.proximity(a.cinema) - props.radius.proximity(b.cinema),
  )
  const ranked = filterShowtimes(
    checked,
    filters.choices,
    filters.seats,
    () => [],
    { showSeatRequirement: false },
  )
  const ordered = [
    ...ranked.results,
    ...ranked.excluded.map(({ item }) => item),
  ]
  const expired = (item: Showtime) =>
    Number(!!checks.get(seatCheckKey(item))?.stale)
  return { ranked, ordered: ordered.sort((a, b) => expired(a) - expired(b)) }
}

function checkableIds(items: Showtime[]) {
  return [
    ...new Set(items.filter((item) => item.canCheckSeats).map(seatCheckKey)),
  ]
}

function FilmChecks({
  refresh,
  filters,
  ...props
}: FilmProps & {
  refresh?: Refresh
  filters: FilmFilters
}) {
  const comparison = useChecks(refresh, true)
  const { checks, pending, read, progress } = comparison
  const [selected, select] = useState<string>()
  const ids = checkableIds(props.items)
  const { ranked, ordered } = rankChecks(props, filters, checks)
  const inventory: Inventory = { pending, check: read, criteria: '' }
  function detail(item: Showtime) {
    const id = seatCheckKey(item)
    return (
      <SeatResult
        key={id}
        item={item}
        inventory={inventory}
        ranked={ranked}
        stale={!!checks.get(id)?.stale}
      />
    )
  }
  function individual(item: Showtime) {
    const result = ordered.find(
      (candidate) => seatCheckKey(candidate) === selected,
    )
    return detail(result ?? item)
  }
  function choose(id: string) {
    select(id)
    return read({ ids: [id], purchase: false })
  }
  function compare() {
    if (pending) return
    select(undefined)
    return read({ ids, purchase: false }, true)
  }
  return (
    <>
      {ids.length > 0 && (
        <ComparisonPanel comparison={comparison} compare={compare}>
          {progress &&
            ordered
              .filter((item) => seatCheckKey(item) !== selected)
              .map(detail)}
        </ComparisonPanel>
      )}
      <FilmResults
        {...props}
        compact
        inventory={{ ...inventory, selected, choose, detail: individual }}
      />
    </>
  )
}

function ComparisonPanel({
  comparison: { comparing, cancel, pending, progress },
  compare,
  children,
}: {
  comparison: Comparison
  compare: () => void
  children: ReactNode[] | null
}) {
  return (
    <div className="flex flex-col gap-2">
      <Button
        aria-disabled={!comparing && !!pending}
        onClick={comparing ? cancel : compare}
      >
        {comparing ? 'Cancelar busca' : 'Encontrar lugares juntos'}
      </Button>
      {progress && (
        <>
          <p role="status" className="text-caption">
            {progress.status === 'cancelled' ? 'Busca cancelada · ' : ''}
            {progress.done} de {progress.total} horários · Validade de até 30
            segundos
          </p>
          <div className="flex h-[52svh] max-h-[36rem] flex-col gap-3 overflow-auto">
            {!children?.length && (
              <p role="status" className="text-caption text-fg-2">
                {comparing
                  ? 'Buscando assentos nos mapas…'
                  : 'Nenhum outro mapa consultado.'}
              </p>
            )}
            {children}
          </div>
        </>
      )}
    </div>
  )
}

function FilmResults({
  compact,
  inventory,
  blocks,
  missing,
  items,
  radius,
}: {
  items: Showtime[]
  inventory: FilmInventory
  blocks: ReturnType<typeof filterShowtimes>['blocks']
  missing: Map<Showtime, string[]>
  radius: ReturnType<typeof useCinemaRadius>
  compact?: boolean
}) {
  const groups = radius.groups(
    items,
    (item) => !!blocks.get(item) && !missing.get(item)?.length,
    (item) => (compact ? item.cinema.id : item.title),
  )
  const { label } = radius
  return groups.every((group) => !group.films.size) ? (
    <p role="status">Nenhum horário encontrado na programação consultada.</p>
  ) : (
    groups.map(
      ({ title: heading, films }) =>
        films.size > 0 && (
          <section key={heading} className="flex flex-col gap-3">
            {(!compact || heading !== 'A conferir') && (
              <h2 className="text-title-m">{heading}</h2>
            )}
            {!compact &&
              [...films.values()].some((times) =>
                times.some((item) => !blocks.get(item)),
              ) && (
                <p className="text-body-m text-fg-2">
                  Assentos não verificados nos horários sem indicação de
                  lugares. Confira no site de venda.
                </p>
              )}
            <div className="grid items-start gap-4 min-[900px]:grid-cols-2">
              {[...films].map(([title, items]) => (
                <FilmTimes
                  compact={compact}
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
