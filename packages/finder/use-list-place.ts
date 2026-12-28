// Where she is on a title's page drawn by a list (#3472): whether the tabs are
// stuck, the place she left in each tab, and the row the page is to go to. A
// list has only the rows near what she sees, so a place is a row, never a
// number of pixels past rows nobody measured. On the TV the tabs scroll with
// the page (#3473): she changes them with the remote on them, so they are in
// sight, and the page has only to go to a row.
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import type { PageFrame } from './page-frame'
import type { EpisodesPart } from './season-part'
import type { SeasonReading } from './season-reading'
import type { TitleListHandle } from './title-list'
import type { TitleTab, TvSection } from './title-page'
import type { TitleRow } from './title-rows'
import { useViewport } from './viewport-root'

/** The least height of a page whose tabs, at `top`, are to stand at the top
 * of a `view` that tall, however short the open part is. The pixel is what a
 * layout rounds. */
export const leastHeight = (top: number, view: number) =>
  Math.ceil(top + view) + 1

/** The room over and under a long Temporada's buttons where they stay. */
export const BAR_ROOM = 8

/** The share of what she sees, from its top, whose row says where she is: the
 * site's (`season-reading.ts`). */
const LINE = 0.4

/** The Episódio at `index` or the next one, or the last there is. */
const episodeFrom = (listed: readonly TitleRow[], index: number) =>
  (
    listed.slice(index).find(({ kind }) => kind === 'episode') ??
    listed.filter(({ kind }) => kind === 'episode').at(-1)
  )?.key

/** A row under the tabs, or, before the second one, how far down the tab. */
type Kept = { key: string; part: number } | { down: number }

export function useListPlace({
  frame,
  television,
  side,
  many,
  tab,
  choose,
  listed,
  going,
  reading,
  stays,
}: {
  frame: PageFrame | null
  television: boolean
  /** The room on each side of the rows. */
  side: number
  /** Whether there are tabs. */
  many: boolean
  /** The open part; on the TV, none while she is at its list. */
  tab: TvSection | undefined
  choose: (tab: TitleTab) => void
  /** The rows the list has. */
  listed: readonly TitleRow[]
  going: EpisodesPart['going']
  /** Hears where she is in a long Temporada, while its tab is open. */
  reading: SeasonReading | undefined
  /** Its buttons stay under the stuck tabs. */
  stays: boolean
}) {
  const { width } = useViewport()
  const list = useRef<TitleListHandle>(null)
  // Where the tabs start and how tall they are, what she sees of the page, and
  // how far down it is.
  const at = useRef({
    tabs: Infinity,
    bar: 0,
    buttons: Infinity,
    view: 0,
    offset: 0,
  })
  const [laidOut, layOut] = useState(false)
  const [stuck, stick] = useState(false)
  const [past, pass] = useState(false)
  const [least, setLeast] = useState(0)
  const isStuck = () => !television && at.current.offset >= at.current.tabs - 1
  const hold = () =>
    setLeast(isStuck() ? leastHeight(at.current.tabs, at.current.view) : 0)

  /** What covers the page's top once a row of the tab is there. */
  const over = () =>
    at.current.bar + (stays && reading ? reading.tall() + 2 * BAR_ROOM : 0)
  const stickAll = () => {
    const { bar, buttons, offset } = at.current
    stick(isStuck())
    pass(offset + bar >= buttons - BAR_ROOM)
  }

  // Her place in each tab whose start is past the page's top.
  const kept = useRef(new Map<TvSection | undefined, Kept>())
  const keepPlace = () => {
    const { offset, tabs } = at.current
    if (!isStuck()) return kept.current.delete(tab)
    const place = list.current?.place(over())
    const row = place?.index ? listed[place.index] : undefined
    kept.current.set(
      tab,
      place && row
        ? { key: row.key, part: place.part }
        : { down: offset - tabs },
    )
  }
  const goTo = (place: Kept = { down: 0 }) => {
    const { tabs } = at.current
    if ('down' in place) return list.current?.toOffset(tabs + place.down)
    const index = listed.findIndex((row) => row.key === place.key)
    if (index < 0) list.current?.toOffset(tabs)
    else list.current?.to({ index, part: place.part }, over())
  }

  useLayoutEffect(() => {
    frame?.attach(list.current?.node() ?? null)
    return () => frame?.attach(null)
  }, [frame, list])
  // The width her places are of: while the page takes another, a scroll says
  // nothing of hers.
  const drawnAt = useRef(width)
  /** Turned, the list hears of its new width before the page does, and lays its
   * rows out at heights they are not to have: her place of then would be the
   * row over hers (#4660). */
  const turning = () => {
    const wide = list.current?.wide?.()
    return (
      drawnAt.current !== width ||
      (wide !== undefined && Math.abs(wide + 2 * side - width) >= 1)
    )
  }
  const scrolled = useEffectEvent((offset: number) => {
    at.current.offset = offset
    stickAll()
    if (turning()) return
    keepPlace()
    if (!reading) return
    const seen = list.current?.place(Math.max(over(), LINE * at.current.view))
    if (seen) reading.read(episodeFrom(listed, seen.index))
  })
  useEffect(() => frame?.watch((offset) => scrolled(offset)), [frame])

  // A tab opens right under the stuck tabs, where she left it, once its rows
  // are the list's.
  const landing = useRef<TvSection>(undefined)
  useLayoutEffect(() => {
    if (!landing.current || landing.current !== tab) return
    landing.current = undefined
    goTo(kept.current.get(tab))
  })
  const change = (next: TitleTab) => {
    // The open one again goes back to its start.
    if (next === tab) return isStuck() ? goTo() : undefined
    keepPlace()
    landing.current = isStuck() ? next : undefined
    hold()
    choose(next)
  }

  // The phone on its side: the same row, whose place comes with the new
  // heights, a frame later.
  const turned = useEffectEvent(() => {
    const place = isStuck() ? kept.current.get(tab) : undefined
    if (place) goTo(place)
    if (least) hold()
  })
  useLayoutEffect(() => {
    if (drawnAt.current === width) return
    const frame = requestAnimationFrame(() => {
      drawnAt.current = width
      turned()
    })
    return () => cancelAnimationFrame(frame)
  }, [width])

  // Escolher episódio and a code she looked for: its row may not be drawn.
  // The TV's Episódios opens with its list (#3967), which has no height yet: the
  // card brings it as the remote lands.
  const gone = useRef(television ? (going?.turn ?? 0) : 0)
  useLayoutEffect(() => {
    // Clear of the tabs, once they say how tall they are.
    if (!going || gone.current === going.turn || (many && !laidOut)) return
    if (going.row === undefined) {
      gone.current = going.turn
      return isStuck() ? goTo() : undefined
    }
    const row = listed.find((row) => row.key === going.row)
    if (!row) return
    gone.current = going.turn
    // The TV's page opens with the remote on its button to play, over the tabs.
    // The phone's opens on the code, even when it is the first card drawn: what
    // is over the tabs fills the screen, and a range starts at the code (#3475).
    if (going.opening && television) return
    goTo({ key: row.key, part: 0 })
  })

  return {
    list,
    /** The tabs are at the page's top. */
    stuck,
    /** A long Temporada's buttons are under them. */
    below: stays && past,
    /** The least the page's height is, for a short tab under stuck tabs. */
    least,
    onTabs: (top: number, height: number) => {
      at.current.tabs = top
      at.current.bar = television ? 0 : height
      layOut(true)
      stickAll()
    },
    /** Where those buttons start, in their own place. */
    onButtons: (top: number) => {
      at.current.buttons = top
      stickAll()
    },
    onView: (height: number) => {
      at.current.view = height
    },
    change,
  }
}
