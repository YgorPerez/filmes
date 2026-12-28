import { observe, remaining, type Observation } from './seat-cache'
import {
  listingKey,
  seatCheckKey,
  type SeatRequest,
} from '../content/seat-checks'
import { compareSeatMaps, type Deadline } from './seat-comparison'
import { showtimeKey } from '@filmes/finder/cinema-schedules'
import { requestToday, TIME_ZONE } from '@filmes/engine'
import type {
  Cinema,
  CinemaSchedule,
  SeatMap,
  Showtime,
} from '@filmes/finder/cinema-schedules'
import { visitorCache } from './open-page'
import { object } from './is-object'
import { cinemark, temporaryFailure } from './cinemark'
import { appEngine } from './engine'

// Both malls publish showtimes without a ticketing API account (#4392).
const mooca: Cinema = {
  id: 'mooca',
  name: 'Cinemark Mooca Plaza',
  url: 'https://moocaplaza.com.br/lazer/cinema/',
}
const guarulhos: Cinema = {
  id: 'guarulhos',
  name: 'Cinemark Internacional Shopping',
  url: 'https://www.internacionalshopping.com/lazer/Default.asp',
}

class ListingFailure extends Error {}

function report(error: unknown) {
  console.warn(
    'Cinema schedule unavailable',
    error instanceof ListingFailure
      ? error.message
      : error instanceof SyntaxError
        ? 'SyntaxError'
        : (temporaryFailure(error) ??
          (error instanceof TypeError ? 'TypeError' : 'unknown')),
  )
}

// Select the transport once, before the schedule cache can be populated.
// Only the e2e preload supplies this closed set of offline responses.
const offline = process.env.FILMES_GRAVACOES
  ? (
      globalThis as {
        offlineCinemaListing?: (url: string) => Promise<Response>
      }
    ).offlineCinemaListing
  : undefined

async function listing(url: string, timeout = 5000) {
  const response = offline
    ? await offline(url)
    : await fetch(url, {
        signal: AbortSignal.timeout(timeout),
        redirect: 'error',
      })
  if (!response.ok) throw new ListingFailure('HTTP ' + response.status)
  return response.text()
}

function validDay(day: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().startsWith(day)
  )
}

function ingressoCheckout(id: string, value: unknown) {
  if (typeof value !== 'string') return null
  const url = URL.parse(value)
  if (
    !url ||
    url.origin !== 'https://checkout.ingresso.com' ||
    url.pathname !== '/' ||
    url.username ||
    url.password ||
    url.searchParams.getAll('sessionId').length !== 1 ||
    url.searchParams.get('sessionId') !== id
  )
    return null
  return value
}

function records(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value) || !value.every(object))
    throw new ListingFailure('invalid schedule entries')
  return value
}

function label(value: unknown) {
  if (typeof value !== 'string' || !value.trim())
    throw new ListingFailure('invalid label')
  return value.trim()
}

function activeShowtime(showtime: Record<string, unknown>, day: string) {
  const { id, horario: schedule } = showtime
  const start = object(schedule) ? schedule.dataHora : null
  if (
    showtime.sessaoAtiva !== true ||
    typeof id !== 'string' ||
    !/^\d+$/.test(id) ||
    typeof start !== 'string' ||
    !start.startsWith(day) ||
    !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:\d\d-03:00$/.test(start) ||
    !Number.isFinite(Date.parse(start))
  )
    throw new ListingFailure('invalid showtime')
  return { id, time: start.slice(11, 16) }
}

function moocaFilm(film: Record<string, unknown>, day: string): Showtime[] {
  const title = label(film.titulo)
  const originalTitle = film.tituloOriginal ? label(film.tituloOriginal) : null
  const preSale = film.emPreVenda
  if (typeof preSale !== 'boolean' && preSale != null)
    throw new ListingFailure('invalid film')
  return records(film.salas).flatMap((room) => {
    const name = label(room.nome)
    return records(room.sessoes).flatMap((showtime) => {
      if (showtime.sessaoAtiva === false) return []
      const { id, time } = activeShowtime(showtime, day)
      const { preco: price } = showtime
      const checkout = ingressoCheckout(id, showtime.urlCompra)
      return [
        {
          id,
          cinema: mooca,
          title,
          originalTitle,
          day,
          time,
          room: name,
          price:
            typeof price === 'number' && Number.isFinite(price) && price > 0
              ? price
              : null,
          features: records(showtime.tipos).map((type) =>
            label(type.nome === 'Normal' ? type.apelido : type.nome),
          ),
          checkout,
          ...(cinemark && checkout ? { canCheckSeats: true } : {}),
          preSale: preSale ?? null,
        },
      ]
    })
  })
}

function moocaDays(body: unknown) {
  if (
    !object(body) ||
    body.Sucesso !== true ||
    body.httpcode !== 200 ||
    typeof body.response !== 'string'
  )
    throw new ListingFailure('schedule unavailable')
  return records(JSON.parse(body.response))
}

// The mall republishes Ingresso's fields in Portuguese. Translate the
// public programme before applying the same showtime and checkout checks.
function ingressoFilm(film: Record<string, unknown>) {
  return {
    titulo: film.title,
    tituloOriginal: film.originalTitle,
    emPreVenda: film.inPreSale,
    salas: records(film.rooms).map((room) => ({
      nome: room.name,
      sessoes: records(room.sessions)
        .filter((session) => session.enabled !== false)
        .map((session) => ({
          id: session.id,
          sessaoAtiva: session.enabled,
          horario: {
            dataHora: object(session.date) ? session.date.localDate : null,
          },
          preco: session.price,
          urlCompra: session.siteURL,
          tipos: records(session.types).map((type) => ({
            nome: type.name,
            apelido: type.alias,
          })),
        })),
    })),
  }
}

async function mallProgramme(today: string) {
  const body = JSON.parse(
    await listing(
      'https://moocaplaza.com.br/aliansce/shopping/rest/cinema/filmes.json',
    ),
  )
  return moocaProgramme(today, moocaDays(body), moocaFilm)
}

function moocaProgramme(
  today: string,
  days: Record<string, unknown>[],
  readFilm: typeof moocaFilm,
) {
  const films = new Map<string, unknown>()
  for (const { data: day, filmes: entries } of days) {
    if (typeof day !== 'string' || !validDay(day))
      throw new ListingFailure('invalid day')
    if (day >= today) films.set(day, entries)
  }
  if (!films.size) throw new ListingFailure('missing days')
  return collectDays(mooca, [...films.keys()], async (day) =>
    records(films.get(day)).flatMap((film) => readFilm(film, day)),
  )
}

async function moocaSchedule(today: string) {
  try {
    const schedule = await mallProgramme(today)
    if (!schedule.unavailable) return schedule
  } catch (error) {
    report(error)
  }
  const body = await listing(
    'https://api-content.ingresso.com/v0/sessions/city/1/theater/954/partnership/home',
  )
  const days = records(JSON.parse(body)).map(({ date, movies }) => ({
    data: date,
    filmes: movies,
  }))
  return moocaProgramme(today, days, (film, day) =>
    moocaFilm(ingressoFilm(film), day),
  )
}

// Day/month only. Anchor the mall's date picker to the upcoming quarter
// including the turn of the year, never to the browser's timezone.
function calendar(html: string, today: string) {
  const days = new Map<string, string>()
  for (const [, date] of html.matchAll(/f_buscafilme\('(\d\d\/\d\d)',/g)) {
    const year = Number(today.slice(0, 4))
    for (const y of [year, year + 1]) {
      const day = y + '-' + date!.slice(3) + '-' + date!.slice(0, 2)
      if (
        validDay(day) &&
        day >= today &&
        Date.parse(day) - Date.parse(today) < 90 * 86400000
      )
        days.set(day, date!)
    }
  }
  return days
}

const partner =
  /^https:\/\/www\.cinemark\.com\.br\/partner\/([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})$/i
function guarulhosFilm(listings: string, day: string, title: string) {
  const showtimes: Showtime[] = []
  for (const row of listings.split(/<br\s*\/?>/)) {
    const room = /<b>(Sala \d+)<\/b>/.exec(row)?.[1]
    if (!room) continue
    const features = row.includes(' - DUB -')
      ? ['Dublado']
      : row.includes(' - LEG -')
        ? ['Legendado']
        : []
    for (const [, url, time] of row.matchAll(
      /<a class='link-ingresso' href='([^']+)'[^>]*>((?:[01]\d|2[0-3]):[0-5]\d)<\/a>/g,
    )) {
      const id = partner.exec(url!)?.[1]
      if (!id) throw new ListingFailure('invalid checkout')
      showtimes.push({
        id,
        cinema: guarulhos,
        canCheckSeats: Boolean(cinemark),
        title,
        originalTitle: null,
        day,
        time: time!,
        room,
        features,
        price: null,
        checkout: url!,
        preSale: null,
      })
    }
  }
  return showtimes
}

function guarulhosDay(html: string, day: string) {
  const showtimes: Showtime[] = []
  for (const card of html.split(/<div id="info-\d+"/).slice(1)) {
    const title = /alt="([^"]+)"/.exec(card)?.[1]?.trim()
    const listings = /<div id="horarios-\d+"[^>]*>([\s\S]*?)<\/div>/.exec(
      card,
    )?.[1]
    if (!title || !listings) continue
    showtimes.push(...guarulhosFilm(listings, day, title))
  }
  if (
    !showtimes.length ||
    showtimes.length !== html.split('link-ingresso').length - 1
  )
    throw new ListingFailure('incomplete schedule')
  return showtimes
}

async function guarulhosSchedule(today: string): Promise<CinemaSchedule> {
  const html = await listing(guarulhos.url, 10_000)
  const calendarDays = calendar(html, today)
  if (!calendarDays.size || calendarDays.size > 14)
    throw new ListingFailure('invalid calendar')
  return collectDays(guarulhos, [...calendarDays.keys()], async (day) => {
    const fragment = await listing(
      new URL(
        'buscarfilme.asp?dia_pesquisa=' + calendarDays.get(day),
        guarulhos.url,
      ).href,
    )
    return guarulhosDay(fragment, day)
  })
}

function empty(cinema: Cinema): CinemaSchedule {
  return { cinema, days: [], failedDays: [], unavailable: true, showtimes: [] }
}

async function collectDays(
  cinema: Cinema,
  days: string[],
  read: (day: string) => Promise<Showtime[]>,
) {
  const schedule = empty(cinema)
  const results = await Promise.allSettled(days.map(read))
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      report(result.reason)
      schedule.failedDays.push(days[index]!)
    } else {
      schedule.days.push(days[index]!)
      schedule.showtimes.push(...result.value)
    }
  })
  schedule.unavailable = schedule.days.length === 0
  return schedule
}

// Only anonymous listings are shared. No search, profile or seat data.
const schedules = visitorCache<CinemaSchedule>({ ttl: 5 * 60_000, max: 2 })
async function readSchedule(
  cinema: Cinema,
  today: string,
  read: (day: string) => Promise<CinemaSchedule>,
) {
  try {
    return await schedules.read(cinema.id + today, async (spoil) => {
      const schedule = await read(today)
      if (schedule.unavailable) spoil()
      else lastRead.set(cinema.id, { today, schedule })
      return schedule
    })
  } catch (error) {
    report(error)
    return empty(cinema)
  }
}

/** The last listing each cinema gave, and the day it was asked on (#4791). */
const lastRead = new Map<
  Cinema['id'],
  { today: string; schedule: CinemaSchedule }
>()

/** The last listing of today, with a newer one read behind it when it is
 * older than the cache keeps. Without one, whoever asks waits for the read. */
async function keptSchedule(...asked: Parameters<typeof readSchedule>) {
  const [cinema, today] = asked
  const reading = readSchedule(...asked)
  const last = lastRead.get(cinema.id)
  return last?.today === today ? last.schedule : reading
}

/** How long Cinemas waits for the first listing of the day: a page that takes
 * 3 s is reported as slow, and Guarulhos alone takes 5. */
const PAGE_WAIT_MS = 1500

/** `keptSchedule`, or that the cinema is still loading. The read goes on. */
async function promptSchedule(...asked: Parameters<typeof readSchedule>) {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<CinemaSchedule>((done) => {
    timer = setTimeout(
      () => done({ ...empty(asked[0]), unavailable: false, loading: true }),
      PAGE_WAIT_MS,
    )
  })
  return Promise.race([keptSchedule(...asked), late]).finally(() =>
    clearTimeout(timer),
  )
}

function validSeat(value: unknown) {
  if (value === null) return true
  return (
    object(value) &&
    typeof value.label === 'string' &&
    value.label.trim().length > 0 &&
    (value.status === 'available' ||
      value.status === 'occupied' ||
      value.status === 'restricted') &&
    (value.dBox === null || typeof value.dBox === 'boolean')
  )
}

function validScreen(value: Record<string, unknown>) {
  return (
    typeof value.screenWidth === 'number' &&
    Number.isFinite(value.screenWidth) &&
    value.screenWidth > 0 &&
    typeof value.screenCenter === 'number' &&
    Number.isFinite(value.screenCenter)
  )
}

function validMapChecks(value: Record<string, unknown>) {
  const { incomplete, unreadableNumbers, dBoxCheck } = value
  return (
    (incomplete === undefined || typeof incomplete === 'boolean') &&
    (unreadableNumbers === undefined ||
      typeof unreadableNumbers === 'boolean') &&
    (dBoxCheck === undefined ||
      dBoxCheck === 'number' ||
      dBoxCheck === 'availability' ||
      dBoxCheck === 'type')
  )
}

function validRows(rows: unknown) {
  return (
    Array.isArray(rows) &&
    rows.length > 0 &&
    rows.every((row: unknown) => Array.isArray(row) && row.every(validSeat))
  )
}

function validSeatMap(value: unknown): value is SeatMap {
  return (
    object(value) &&
    typeof value.checkedAt === 'string' &&
    value.checkedAt.trim().length > 0 &&
    validMapChecks(value) &&
    validScreen(value) &&
    validRows(value.rows)
  )
}

function recordedMaps(replay: string) {
  const maps = new Map<string, SeatMap>()
  try {
    const data: unknown = JSON.parse(replay)
    if (!object(data)) throw new ListingFailure('invalid seat maps')
    for (const [id, map] of Object.entries(data)) {
      if (validSeatMap(map)) maps.set(id, map)
      else report(new ListingFailure('invalid seat map'))
    }
  } catch (error) {
    report(error)
  }
  return maps
}

const localTime = new Intl.DateTimeFormat('pt-BR', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

async function listings(read: typeof readSchedule = readSchedule) {
  const today = await appEngine().run(requestToday)
  if (today.exitCode !== 0) throw new ListingFailure('missing local date')
  const cached = await Promise.all([
    read(mooca, today.output, moocaSchedule),
    read(guarulhos, today.output, guarulhosSchedule),
  ])
  // A pinned fixture day starts at midnight. Recheck the clock after each
  // read so a five-minute listing cache cannot keep a started session.
  const time = process.env.FILMES_HOJE ? '' : localTime.format(Date.now())
  const current = time ? await appEngine().run(requestToday) : today
  if (current.exitCode !== 0) throw new ListingFailure('missing local date')
  const schedules = cached.map((schedule) => ({
    ...schedule,
    today: current.output,
    showtimes: schedule.showtimes.filter(
      (item) =>
        item.day > current.output ||
        (item.day === current.output && item.time > time),
    ),
  }))
  return { schedules, today: current.output }
}

const READ_EVERY_MS = 30 * 60_000

/** Reads the listings as the server starts and every half hour, so the first
 * to open Cinemas in a day does not wait for the malls (#4791). */
export function startCinemaReads() {
  const read = () => void listings().catch(report)
  read()
  setInterval(read, READ_EVERY_MS).unref()
}

/** `prompt`: for a page that opens before a slow cinema answers. */
export async function cinemaSchedules({ prompt = false } = {}) {
  const { schedules } = await listings(prompt ? promptSchedule : keptSchedule)
  // Only offline replays can supply maps on page load.
  const replay = offline && process.env.E2E_CINEMA_MAPS
  if (!replay) return schedules
  const maps = recordedMaps(replay)
  return schedules.map((schedule) => ({
    ...schedule,
    showtimes: schedule.showtimes.map((item) => ({
      ...item,
      seatMap: maps.get(showtimeKey(item)),
    })),
  }))
}

// Always re-resolve from the public listings. A caller cannot supply a URL
// or the expected details against which the page is verified.
function confirmedShowtime(schedules: CinemaSchedule[], id: string) {
  const matches = schedules
    .flatMap((s) => s.showtimes)
    .filter((s) => showtimeKey(s) === listingKey(id))
  const [item] = matches
  if (
    matches.length !== 1 ||
    !item?.canCheckSeats ||
    seatCheckKey(item) !== id ||
    !item.checkout ||
    (item.cinema.id === 'guarulhos' &&
      partner.exec(item.checkout)?.[1] !== item.id)
  )
    throw new ListingFailure('unconfirmed showtime')
  return item
}

const unavailable = Symbol('temporary failure')

async function freshSeatMap(
  id: string,
  source: () => ReturnType<typeof listings>,
  deadline: Deadline,
  purchase: boolean,
): Promise<Observation | null> {
  if (!cinemark || !/^(guarulhos|mooca):/.test(id) || id.length > 4096)
    return null
  try {
    const { schedules, today } = await source()
    if (deadline.expired()) return null
    const item = confirmedShowtime(schedules, id)
    const { title, day, time, room, features } = item
    const reader = cinemark
    return await observe(id, purchase, deadline, async (readerSignal) => {
      const map = await reader(
        {
          cinema: item.cinema.id,
          id: item.cinema.id === 'guarulhos' ? item.id : undefined,
          title,
          day,
          time,
          room,
          features,
          today,
        },
        readerSignal,
      ).catch((error: unknown) => {
        if (!temporaryFailure(error)) throw error
        report(error)
        return unavailable
      })
      readerSignal.throwIfAborted()
      if (map === unavailable) return null
      if (!validSeatMap(map)) throw new ListingFailure('unverified map')
      return map
    })
  } catch (error) {
    report(error)
    return null
  }
}

export async function freshSeatMaps({ ids, purchase }: SeatRequest) {
  const replay = offline && process.env.E2E_CINEMA_REFRESH
  if (replay) {
    const maps = recordedMaps(replay)
    return compareSeatMaps(ids, async (id) => {
      const map = maps.get(listingKey(id))
      return map ? { ...map, remainingMs: 30_000 } : null
    })
  }
  let source: ReturnType<typeof listings> | undefined
  const resolveListings = () => (source ??= listings())
  const start = Date.now()
  const results = await compareSeatMaps(ids, (id, deadline) =>
    freshSeatMap(id, resolveListings, deadline, purchase),
  )
  return results.map((result) => remaining(result, start))
}
