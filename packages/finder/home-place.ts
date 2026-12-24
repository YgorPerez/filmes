// Where she is on Início (#3327): the card the remote or the finger was on
// last, whether she had gone up to the hero over it, and how far each part had
// scrolled. The app keeps it while she is on another page. It is no React
// state: a step of the remote draws nothing but the hero.

export type HomeCard = { id: string; row: string; index: number }

/** How long the remote rests on a card before the hero takes it. */
export const HERO_REST_MS = 250

export function homePlace() {
  let card: HomeCard | undefined
  let hero = false
  let y = 0
  const across = new Map<string, number>()
  const tall = new Map<string, number>()
  const listeners = new Set<(card: HomeCard, now: boolean) => void>()
  const tell = (now: boolean) => {
    if (card) for (const listener of listeners) listener(card, now)
  }
  return {
    /** The card, and `hero` when she was on the buttons over it. */
    last: () => card && { ...card, hero },
    /** She reached a card. */
    onCard(next: HomeCard) {
      const same = !hero && card?.id === next.id && card.row === next.row
      card = next
      hero = false
      if (!same) tell(false)
    },
    /** She reached the hero, which shows the title of the card she left, or
     * `shown` when she has been on none. */
    onHero(shown: HomeCard) {
      card ??= shown
      if (hero) return
      hero = true
      tell(true)
    },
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
    /** Each new card, `now` when the hero may not wait. */
    listen(listener: (card: HomeCard, now: boolean) => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    /** Another person's Início starts at its top. */
    clear() {
      card = undefined
      hero = false
      y = 0
      across.clear()
      tall.clear()
    },
  }
}

export type HomePlace = ReturnType<typeof homePlace>

/** Tells `show` the card the remote rested on, never one she only passed.
 * Returns the way to stop. */
export function followRest(
  place: Pick<HomePlace, 'listen'>,
  show: (card: HomeCard) => void,
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = place.listen((card, now) => {
    clearTimeout(timer)
    if (now) show(card)
    else timer = setTimeout(() => show(card), HERO_REST_MS)
  })
  return () => {
    clearTimeout(timer)
    stop()
  }
}
