// What the network of this device usually brings (#5448): the server puts the
// files it carries ahead of the heavier ones. It leaves the device as one
// number. The Android player has the same rule (`NetworkSpeed.kt`), and
// network-speed-golden.json holds the numbers and the cases of both.

import { unknownDelivery } from './delivery.ts'
import { NETWORK_SPEED_KEY } from './forget-links.ts'
import { FILM_LITTLE_MS, type FilmLook } from './slow-file.ts'
import type { SourceDetail } from './source-details.ts'

export const WINDOW_MS = 8000
export const LEAST_BYTES = 64 * 1024
export const PLAYS = 5
export const NETWORKS = 8
/** How long the search for a file in place of a slow one waits for the first
 * measure: hosts take a second or so to send the first bytes. */
export const MEASURE_WAIT_MS = 2000
const DAY_MS = 24 * 60 * 60_000
export const KEEPS_MS = 7 * DAY_MS
/** A computer or a phone goes from one network to another, and most browsers do
 * not say so. */
export const MOVES_KEEPS_MS = 2 * DAY_MS
/** How much better a play has to do to be written again. */
const BETTER = 1.05

/** The best that came over a whole window of reading: a light file fills the
 * player before that, and its pace says nothing of the network. */
export class NetworkSpeedWatch {
  private looks: { now: number; total: number }[] = []
  private said = 0
  /** In bytes a second; 0 while there is no measure. */
  best = 0

  again() {
    this.looks = []
  }

  /** `total`: all the bytes that came. `counts`: the player reads all it can.
   * The new best, when it is worth writing. */
  look(now: number, total: number, counts: boolean) {
    const { looks } = this
    const last = looks[looks.length - 1]
    if (!counts || (last && total < last.total)) looks.length = 0
    if (!counts) return undefined
    // The wait for the first bytes is the opening's.
    if (looks.length === 1 && total === looks[0]!.total) looks.length = 0
    looks.push({ now, total })
    while (looks.length > 1 && looks[1]!.now <= now - WINDOW_MS) looks.shift()
    const first = looks[0]!
    if (now - first.now < WINDOW_MS) return undefined
    const speed = Math.round(((total - first.total) * 1000) / (now - first.now))
    if (speed < LEAST_BYTES || speed <= this.best) return undefined
    this.best = speed
    if (speed < this.said * BETTER) return undefined
    this.said = speed
    return speed
  }

  /** The first measure is whole in a moment, and the film holds enough to wait
   * for it: another file on its way would end it (#5560). */
  almost(now: number, held: number) {
    const { looks, best } = this
    if (best > 0 || looks.length < 2 || held < FILM_LITTLE_MS) return false
    const left = WINDOW_MS - (now - looks[0]!.now)
    return left > 0 && left <= MEASURE_WAIT_MS
  }
}

type Kept = { network: string; play: string; speed: number; at: number }
type SpeedStorage = Pick<Storage, 'getItem' | 'setItem'>

function isKept(said: unknown): said is Kept {
  const one = said as Partial<Kept> | null
  return (
    typeof one?.network === 'string' &&
    typeof one.play === 'string' &&
    typeof one.speed === 'number' &&
    one.speed > 0 &&
    typeof one.at === 'number'
  )
}

/** The speeds that the last plays measured, the newest last. */
export class NetworkSpeeds {
  private readonly storage: SpeedStorage | undefined
  private readonly now: () => number
  private readonly keepsMs: number

  constructor(
    storage: SpeedStorage | undefined,
    keepsMs = KEEPS_MS,
    now = () => Date.now(),
  ) {
    this.storage = storage
    this.keepsMs = keepsMs
    this.now = now
  }

  private read(): Kept[] {
    try {
      const said: unknown = JSON.parse(
        this.storage?.getItem(NETWORK_SPEED_KEY) ?? '[]',
      )
      if (!Array.isArray(said)) return []
      const now = this.now()
      return said.filter(
        (one: unknown): one is Kept =>
          isKept(one) && one.at <= now && now - one.at < this.keepsMs,
      )
    } catch {
      // A browser that keeps nothing, or kept something else, knows no speed.
      return []
    }
  }

  saw(network: string, play: string, speed: number) {
    const others = this.read().filter(
      (one) => one.network !== network || one.play !== play,
    )
    const same = others.filter((one) => one.network === network)
    const gone = new Set(same.slice(0, Math.max(0, same.length - PLAYS + 1)))
    const kept = others.filter((one) => !gone.has(one))
    kept.push({ network, play, speed, at: this.now() })
    const names = [...new Set(kept.map((one) => one.network).reverse())]
    const last = new Set(names.slice(0, NETWORKS))
    try {
      this.storage?.setItem(
        NETWORK_SPEED_KEY,
        JSON.stringify(kept.filter((one) => last.has(one.network))),
      )
    } catch {
      /* The next play measures it again. */
    }
  }

  /** The one in the middle, or none with no measure. */
  usual(network: string) {
    const speeds = this.read()
      .filter((one) => one.network === network)
      .map(({ speed }) => speed)
      .sort((a, b) => a - b)
    return speeds[Math.floor(speeds.length / 2)]
  }
}

/** All that a page may know of its network: Wi-Fi, mobile data or a cable,
 * where the browser tells them apart. */
export const browserNetwork = () =>
  (navigator as Navigator & { connection?: { type?: string } }).connection
    ?.type ?? 'unknown'

/** Around the pace of the film, a browser may only be reading as much as it
 * plays: that is no measure. */
const PLAYS_ON = 0.1

/** The speed of a film that a browser reads by itself, which tells no bytes: by
 * how much film it holds, and the average size of a second of it. */
export class FilmSpeedWatch {
  private readonly watch = new NetworkSpeedWatch()

  look(now: number, look: FilmLook, size: number | undefined, counts: boolean) {
    const { at, held, left = 0, speed } = look
    const length = at + left
    if (!size || left <= 0) return this.watch.again()
    const second = (size * 1000) / length
    const found = this.watch.look(now, ((at + held) * size) / length, counts)
    if (found === undefined) return undefined
    return Math.abs(found / second - speed) < speed * PLAYS_ON
      ? undefined
      : found
  }

  almost(now: number, held: number) {
    return this.watch.almost(now, held)
  }
}

/** The network of one play in a browser: what it sends with each search of the
 * title, always the same so that the order stays, and what it measures. */
export class PlayNetwork {
  /** Current playback only. Never persisted or sent as network speed. */
  delivery = unknownDelivery('unsupported')
  private readonly play = `${Date.now()}-${Math.random()}`
  private readonly speeds: NetworkSpeeds
  private film = new FilmSpeedWatch()
  private place = ''
  private sent: { speed?: number } | undefined

  constructor(storage: SpeedStorage | undefined, keepsMs?: number) {
    this.speeds = new NetworkSpeeds(storage, keepsMs)
  }

  get speed() {
    this.sent ??= { speed: this.speeds.usual(browserNetwork()) }
    return this.sent.speed
  }

  /** `file`: the one that the browser reads by itself. */
  look(
    now: number,
    look: FilmLook,
    file: Pick<SourceDetail, 'fileId' | 'size'> | undefined,
    counts: boolean,
  ) {
    const network = browserNetwork()
    const place = `${network} ${file?.fileId}`
    if (place !== this.place) this.film = new FilmSpeedWatch()
    this.place = place
    const found = this.film.look(now, look, file?.size, counts)
    if (found !== undefined) this.speeds.saw(network, this.play, found)
  }

  /** The search for another file waits for the measure. */
  almost(now: number, { held }: FilmLook) {
    return this.film.almost(now, held)
  }
}

/** What a Relatório de falha says as a file opens: the speed that was sent, and
 * whether the file fits it. */
export const networkStep = (
  speed: number,
  file: Pick<SourceDetail, 'fits'> | undefined,
) => ({
  step: 'network',
  reason:
    file?.fits === undefined ? 'unknown' : file.fits ? 'fits' : 'too_heavy',
  speed,
})
