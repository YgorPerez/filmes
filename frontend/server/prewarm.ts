// The listings of our own Comet and MediaFusion, and of the `FILMES_ADDONS`
// with `warm`, asked for before a play (#3605): a title they have not seen
// takes them from 10 s up. It asks the addons for their listings and nothing
// else: no debrid, no download. One title at a time, for the whole server,
// and none while a play waits for anything.
import { addons as listed } from './addons/index'
import {
  AddonFailure,
  resource,
  type Addon,
  type Media,
} from './addons/stremio'
import { errorCode } from './outside-failure'
import { afterEveryPlay, untilPlay } from './play-first'
import { throttled, warmListing } from './sources'

/** A title asked for is left alone this long, whatever came of it, unless an
 * addon that asked for a pause missed it: then only until the pause ends. */
const RESTS = 30 * 60_000
/** The most titles waiting; the ones after them come with a later page. */
const MOST_WAITING = 200

export type WarmTitle = { film: string; show?: boolean }

/** What a play of the title asks for: of a series, where it begins. */
const mediaOf = ({ film, show }: WarmTitle): Media =>
  show ? { film, season: 1, episode: 1, from: 0 } : { film, from: 0 }

/** Only the addon and the kind: an address may carry somebody's key. */
function logFailure(what: string, error: unknown) {
  const kind =
    error instanceof AddonFailure
      ? error.message
      : `unexpected ${errorCode(error)}`
  console.warn(`Pre-warming failed: ${what} ${kind}`)
}

const throttles = (error: unknown) =>
  error instanceof AddonFailure && error.message === 'addon_throttled'

/** How long the title is left alone now that every addon was asked; undefined
 * when a play came first. */
async function warmTitle(warm: readonly Addon[], media: Media) {
  const play = untilPlay()
  const asked = await Promise.all(
    warm.map((addon) =>
      warmListing(addon, media, play).catch((error: unknown) => {
        if (!play.aborted) logFailure(addon.name, error)
        return !throttles(error)
      }),
    ),
  )
  if (play.aborted) {
    console.info('Pre-warming stopped: play')
    return
  }
  return asked.every(Boolean) ? RESTS : throttled
}

export function prewarmer(from: readonly Addon[] = listed) {
  const warm = from.filter((addon) => addon.warm)
  const waiting = new Map<string, Media>()
  /** The titles already asked for, until when each is left alone. */
  const asked = new Map<string, number>()
  let running = false

  const wanted = (media: Media) => {
    const title = resource(media)
    return !waiting.has(title) && (asked.get(title) ?? 0) <= Date.now()
  }

  /** The first title waiting, and then the next. One a play stopped stays
   * first. */
  async function run(): Promise<void> {
    const [first] = waiting
    running = first !== undefined
    if (!first) return
    const [title, media] = first
    await afterEveryPlay()
    const rests = await warmTitle(warm, media)
    if (rests !== undefined) {
      waiting.delete(title)
      asked.set(title, Date.now() + rests)
    }
    return run()
  }

  function add(titles: readonly Media[]) {
    const now = Date.now()
    for (const [title, until] of asked) if (until <= now) asked.delete(title)
    for (const media of titles)
      if (wanted(media) && waiting.size < MOST_WAITING)
        waiting.set(resource(media), media)
    if (!running) void run()
  }

  /** Warms the titles once `allowed` says somebody may play them. It never
   * fails, and whoever calls it does not wait. */
  return (titles: readonly WarmTitle[], allowed: () => Promise<boolean>) => {
    if (!warm.length) return
    const media = titles.map(mediaOf).filter(wanted)
    if (!media.length) return
    allowed()
      .then((may) => {
        if (may) add(media)
      })
      .catch((error: unknown) => logFailure('allowed', error))
  }
}
