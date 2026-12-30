// Where she is on Início (#3327): the card the remote or the finger was on
// last, and how far each part had scrolled. The app keeps it while she is on
// another page. It is no React state: a step of the remote draws only the two
// cards that change.
import { listeners as heard } from './listeners.ts'

export type HomeCard = {
  id: string
  row: string
  /** Where its shelf is on the page. */
  number: number
  index: number
}

/** Without key events, infer a hold from the interval between steps (#3955). */
export const CARD_REST_MS = 250

/** Give the first few steps time to finish before creating the TV's WebView. */
export const FIRST_TRAILER_MS = 3000

export function homePlace() {
  let card: HomeCard | undefined
  let away = false
  /** The remote is on what is no card: a button of Sessão de hoje. */
  let aside = false
  /** She has been on a card since the page opened. */
  let landed = false
  let navigated = false
  let firstTrailer = true
  let restedSince = 0
  /** When she got to it, and whether she had just got to the one before. */
  let since = -Infinity
  let passing = false
  // The first repeat on Fire Stick comes after about 500 ms, longer than
  // CARD_REST_MS. Only a new press or release separates it from the step.
  let arrow: 'pressed' | 'down' | 'up' | undefined
  let stopping: ReturnType<typeof setTimeout> | undefined
  let from: HomeCard | undefined
  const steps = heard()
  const landings = heard()
  const stops = heard()
  const openings = heard()
  stops.listen(openings.tell)
  const stop = () => {
    clearTimeout(stopping)
    passing = false
  }
  let y = 0
  const across = new Map<string, number>()
  const tall = new Map<string, number>()
  return {
    last: () => card,
    /** The remote went anywhere: to the menu, or out of it. */
    toMenu(there: boolean) {
      away = there
      steps.tell()
    },
    inMenu: () => away,
    /** She reached something on the page that is no card (#3963). */
    offCards: () => {
      aside = true
      steps.tell()
    },
    /** An arrow went down anew: however soon after the one before, it is a step
     * and no arrow held (#3963). */
    onArrow(this: void) {
      navigated = true
      arrow = 'pressed'
    },
    /** The arrow came up: she is where she stops, with nothing to wait for
     * (#4277). Its card may still be on its way here. */
    onArrowUp(this: void) {
      arrow = 'up'
      if (!passing) return
      stop()
      stops.tell()
    },
    /** She reached a card. */
    onCard(next: HomeCard) {
      const wasPassing = passing
      if (card?.id !== next.id || card.row !== next.row) {
        const now = Date.now()
        const held =
          arrow === 'down' ||
          (arrow === undefined && now - since < CARD_REST_MS)
        if (arrow === 'pressed') arrow = 'down'
        stop()
        if (held) {
          passing = true
          stopping = setTimeout(() => {
            if (arrow === 'down') arrow = undefined
            passing = false
            stops.tell()
          }, CARD_REST_MS)
        }
        since = now
        from = landed && !passing ? card : undefined
      }
      restedSince = Date.now()
      card = next
      away = false
      aside = false
      landed = true
      if (!wasPassing || !passing) openings.tell()
      steps.tell()
    },
    /** She holds the arrow, on her way past the card she is on, until she has
     * stopped on it. */
    passing: () => passing,
    /** The card she just stepped from, whose place the new one takes with a
     * movement (#3957): none as the page opens, nor with the arrow held. */
    cameFrom: () => (Date.now() - since < CARD_REST_MS ? from : undefined),
    /** The remote is on that title, or went from it to a sheet: not to the menu
     * (#3956) nor to what is no card. */
    isOn: (id: string) => landed && !away && !aside && card?.id === id,
    /** She has been on a card since the page opened. */
    landed: () => landed,
    /** The initial focus is automatic. Only a viewer moving the remote
     * starts previews. A lookup overlaps the first rest (#5885). */
    restForTrailer(id: string, ms: number, mount: () => void): () => void {
      const delay = () => {
        if (!navigated) return undefined
        return firstTrailer
          ? Math.max(ms, FIRST_TRAILER_MS - (Date.now() - restedSince))
          : ms
      }
      return restsOn(this, id, delay, () => {
        firstTrailer = false
        mount()
      })
    },
    /** The cards all stay closed between repeats. Only the first repeat
     * closes a card and only the stop opens one (#4316). */
    onOpenChange: openings.listen,
    /** Each step of the remote. */
    onStep: steps.listen,
    /** Each step, and the stop after the arrow was held, which is no new rest:
     * that one began as she got to the card. */
    onStepOrStop(this: void, listener: () => void) {
      const ends = [steps.listen(listener), stops.listen(listener)]
      return () => ends.forEach((end) => end())
    },
    /** She went to another page: its card is no longer in focus here. */
    left() {
      landed = false
      arrow = undefined
      stop()
      from = undefined
    },
    /** The remote goes back to the card she was on, or to the one in its
     * place (#4230): what stood over the page, and had it, is gone. */
    land() {
      if (!away) landings.tell()
    },
    onLand: landings.listen,
    down: () => y,
    along: (row: string) => across.get(row) ?? 0,
    /** How tall a shelf was with its cards, which it stays without them
     * (#3416); of one not drawn yet, as tall as another. */
    tall: (row: string) => tall.get(row) ?? tall.values().next().value,
    drawn(row: string, height: number) {
      tall.set(row, height)
    },
    scrolledDown(offset: number) {
      y = offset
    },
    scrolledAlong(row: string, offset: number) {
      across.set(row, offset)
    },
    /** Another person's Início starts at its top. */
    clear() {
      navigated = false
      firstTrailer = true
      card = undefined
      away = false
      aside = false
      landed = false
      arrow = undefined
      stop()
      from = undefined
      y = 0
      across.clear()
      tall.clear()
    },
  }
}

export type HomePlace = ReturnType<typeof homePlace>

/** Tells `still` once she has rested on that title for `ms`: from when the
 * remote lands on its card (#3481). Returns the way to stop. */
export function restsOn(
  place: Pick<HomePlace, 'isOn' | 'onStep'>,
  id: string,
  ms: number | (() => number | undefined),
  still: () => void,
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const wait = () => {
    clearTimeout(timer)
    if (!place.isOn(id)) return
    const delay = typeof ms === 'number' ? ms : ms()
    if (delay !== undefined) timer = setTimeout(still, delay)
  }
  wait()
  const stop = place.onStep(wait)
  return () => {
    clearTimeout(timer)
    stop()
  }
}

/** Asks for the trailer of that title once she has rested on it for `ms`
 * (#4004), and tells `found` while that same rest goes on. An answer that
 * comes later waits for her next rest there. Returns the way to stop. */
export function restsUntil(
  place: Pick<HomePlace, 'isOn' | 'onStep'>,
  id: string,
  ms: number,
  {
    find,
    found,
  }: {
    /** The same answer each time, asked for once. */
    find: () => Promise<string | undefined>
    found: (trailer: string) => void
  },
) {
  let rest = 0
  const stopSteps = place.onStep(() => rest++)
  const stop = restsOn(place, id, ms, () => {
    const mine = rest
    void find().then((trailer) => {
      if (trailer && mine === rest && place.isOn(id)) found(trailer)
    })
  })
  return () => {
    rest++
    stopSteps()
    stop()
  }
}
