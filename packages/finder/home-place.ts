// Where she is on Início (#3327): the card the remote or the finger was on
// last, and how far each part had scrolled. The app keeps it while she is on
// another page. It is no React state: a step of the remote draws nothing but
// the hero.
import { listeners as heard } from './listeners.ts'

export type HomeCard = {
  id: string
  row: string
  /** Where its shelf is on the page. */
  number: number
  index: number
}

/** How long the remote rests on a card before the hero takes it. */
export const HERO_REST_MS = 250

export function homePlace() {
  let card: HomeCard | undefined
  let away = false
  /** She has been on a card since the page opened. */
  let landed = false
  const steps = heard()
  const landings = heard()
  let y = 0
  const across = new Map<string, number>()
  const tall = new Map<string, number>()
  const listeners = new Set<(card: HomeCard) => void>()
  return {
    last: () => card,
    /** The remote went anywhere: to the menu, or out of it. */
    toMenu(there: boolean) {
      away = there
      steps.tell()
    },
    inMenu: () => away,
    /** She reached a card. */
    onCard(next: HomeCard) {
      const same = card?.id === next.id && card.row === next.row
      card = next
      away = false
      landed = true
      steps.tell()
      if (!same) for (const listener of listeners) listener(next)
    },
    /** The remote is on that title, or went from it to the menu or a sheet. */
    isOn: (id: string) => landed && card?.id === id,
    /** Each step of the remote. */
    onStep: steps.listen,
    /** She went to another page: its card is no longer in focus here. */
    left() {
      landed = false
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
    /** Each new card. */
    listen(listener: (card: HomeCard) => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    /** Another person's Início starts at its top. */
    clear() {
      card = undefined
      away = false
      landed = false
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
  const stop = place.listen((card) => {
    clearTimeout(timer)
    timer = setTimeout(() => show(card), HERO_REST_MS)
  })
  return () => {
    clearTimeout(timer)
    stop()
  }
}

/** Tells `still` once she has rested on that title for `ms`: from when the
 * remote lands on its card (#3481). Returns the way to stop. */
export function restsOn(
  place: Pick<HomePlace, 'isOn' | 'onStep'>,
  id: string,
  ms: number,
  still: () => void,
) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const wait = () => {
    clearTimeout(timer)
    if (place.isOn(id)) timer = setTimeout(still, ms)
  }
  wait()
  const stop = place.onStep(wait)
  return () => {
    clearTimeout(timer)
    stop()
  }
}
