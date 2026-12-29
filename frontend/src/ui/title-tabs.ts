import type { FilmPage } from '@filmes/engine'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react'
import { flushSync } from 'react-dom'
import { TAB_IDS, tabOfAnchor, tabsOf, type TitleTab } from './film-sections'
import { restoredTab, restorePlace } from './kept-sheet'

// Which part of a title's page is open (#2975, map #2937 D25). On the page the address says it (`#elenco`): a link to a
// section opens its tab, and Back finds the one she left. A tab replaces the address, so Back never walks through them.
// In a sheet, whose address is the page's under it, the tab lives in the sheet, and `kept-sheet.ts` keeps it for Back.

const readHash = () => window.location.hash.slice(1)
const noHash = () => ''

const nothing = () => () => undefined

// replaceState does not fire hashchange. Notify just the title subscribers,
// including the film route that owns the temporary cinema panel.
const tabChanges = new EventTarget()

function subscribeHash(change: () => void) {
  tabChanges.addEventListener('change', change)
  window.addEventListener('hashchange', change)
  window.addEventListener('popstate', change)
  return () => {
    tabChanges.removeEventListener('change', change)
    window.removeEventListener('hashchange', change)
    window.removeEventListener('popstate', change)
  }
}

/** Writes the tab in the address without the router: it would read the page
 * again for it. The entry's own state stays, and with it her place. */
function writeHash(hash: string) {
  const { pathname, search } = window.location
  History.prototype.replaceState.call(
    window.history,
    window.history.state,
    '',
    pathname + search + (hash && `#${hash}`),
  )
  tabChanges.dispatchEvent(new Event('change'))
}

const sheetOf = (bar: Element) => bar.closest('[data-sheet-body]')

/** Where the row of tabs sticks, from the top of the window. */
function edgeOf(bar: Element) {
  const sheet = sheetOf(bar)
  return sheet
    ? sheet.getBoundingClientRect().top
    : parseFloat(getComputedStyle(bar).top)
}

const isStuck = (bar: Element) =>
  bar.getBoundingClientRect().top < edgeOf(bar) + 1

const panelOf = (bar: Element, tab: TitleTab) =>
  bar.parentElement!.querySelector<HTMLElement>(`#${TAB_IDS[tab]}`)

/** Gives a part all the room under the stuck tabs: a short one would let the
 * page jump back to its top. */
function hold(bar: HTMLElement, tab: TitleTab) {
  const panel = panelOf(bar, tab)
  const sheet = sheetOf(bar)
  const height = sheet ? sheet.clientHeight : window.innerHeight - edgeOf(bar)
  if (panel) panel.style.minHeight = `${height - bar.offsetHeight}px`
}

/** Takes her to the section a link names, on the page it opened. The browser
 * looked for the section before its tab was open, or before the episode's range
 * was drawn (#3474). After that the router does it, and Back's place comes
 * first. A tab she presses ends it (`landElsewhere`). */
function useLanding(hash: string, tabs: readonly TitleTab[], away: boolean) {
  const [hydrating] = useState(useSyncExternalStore(nothing, isNo, isYes))
  const landed = useRef(!hydrating)
  const served = useRef(true)
  const asked = tabOfAnchor(hash)
  // Parecidos comes once it is read, and she lands on it then.
  const awaited = asked && !tabs.includes(asked)
  useEffect(() => {
    if (landed.current) return
    // The page is still as the server sent it, which knows no section.
    if (!hash) {
      // The link named none, and a tab she opens later is no landing: the
      // page would move under her second press (#4754).
      if (!readHash()) landed.current = true
      served.current = document.getElementById(readHash()) !== null
      return
    }
    if (awaited) return
    landed.current = true
    const [visit] = performance.getEntriesByType('navigation')
    if (
      (away || !served.current) &&
      (visit as PerformanceNavigationTiming | undefined)?.type === 'navigate'
    )
      document.getElementById(hash)?.scrollIntoView()
  })
  return () => {
    landed.current = true
  }
}

/** Back gives her place, on a page as tall as she left it. */
function useKeptPlace(
  film: string,
  bar: RefObject<HTMLElement | null>,
  tab: TitleTab,
  { away, sheet }: { away: boolean; sheet: boolean },
) {
  useLayoutEffect(() => {
    if (away && bar.current) hold(bar.current, tab)
  }, [bar, away, tab])
  const opened = useRef(tab)
  useEffect(() => {
    if (!sheet) return
    // The sheet opens after its page is drawn, and has no height before.
    const frame = requestAnimationFrame(() => {
      if (bar.current && restoredTab(film)) hold(bar.current, opened.current)
      restorePlace(film, bar.current)
    })
    return () => cancelAnimationFrame(frame)
  }, [bar, sheet, film])
}

export function useTitleHash() {
  return useSyncExternalStore(subscribeHash, readHash, noHash)
}

export function useTitleTabs(
  page: FilmPage,
  {
    paged,
    first,
    similar,
    cinema,
  }: {
    cinema: boolean
    paged: boolean
    first?: TitleTab
    /** How many Parecidos it has; they come after the page. */
    similar: number
  },
) {
  const tabs = tabsOf(page, similar, cinema)
  const bar = useRef<HTMLDivElement>(null)
  const address = useTitleHash()
  const hash = paged ? address : ''
  const [open, setOpen] = useState<{
    film: string
    hash: string
    tab?: TitleTab | null
  }>(() => ({
    film: page.id,
    hash: '',
    tab: first ?? (paged ? null : tabOfAnchor(restoredTab(page.id) ?? '')),
  }))
  if (open.film !== page.id || open.hash !== hash)
    setOpen({
      film: page.id,
      hash,
      // An answer comes back with no section: she stays where she was.
      tab: tabOfAnchor(hash) ?? (open.film === page.id ? open.tab : null),
    })
  const tab = open.tab && tabs.includes(open.tab) ? open.tab : tabs[0]!
  const away = tab !== tabs[0]
  const landElsewhere = useLanding(hash, tabs, away)
  useKeptPlace(page.id, bar, tab, { away, sheet: !paged && !first })
  function choose(next: TitleTab) {
    // The link's section may never come: the tab she presses is no landing.
    landElsewhere()
    const to = next === tabs[0] ? '' : TAB_IDS[next]
    // Before the change: a shorter part would move the page under them.
    const stuck = bar.current !== null && isStuck(bar.current)
    if (paged) writeHash(to)
    if (stuck) hold(bar.current!, next)
    // Drawn before anything scrolls to what is in it.
    flushSync(() =>
      setOpen({ film: page.id, hash: paged ? to : '', tab: next }),
    )
    // The part she opens starts right under the tabs.
    if (bar.current && (stuck || next === 'cinema'))
      panelOf(bar.current, next)?.scrollIntoView()
  }
  return { tabs, tab, choose, bar }
}

const isYes = () => true
const isNo = () => false
