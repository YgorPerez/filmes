import { TITLE_TABS } from '@filmes/finder/title-page'
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { cx } from './ds/cx'
import { FILM_PAGE } from './film-declared'
import { TAB_IDS, type TitleTab } from './film-sections'
import { plainClick } from './plain-click'
import type { useTitleTabs } from './title-tabs'

// The tabs of a title's page (#2975, map #2937 D25), over the part she reads: Episódios, Sobre, Elenco, Parecidos. They stay at the
// top while she scrolls: under the bar at the top (`--page-top`, which the shell says), at the very top of a phone, and
// under the sheet's header. The parts not open stay in the page, hidden, so what she opened in one is as she left it.

type Tabs = ReturnType<typeof useTitleTabs>

/** What a link, a scroll or the keyboard's focus reaches inside a part stops
 * clear of the tabs over it, and of the selectors of a long Temporada
 * (`--clear`, `season-list.tsx`). */
export const CLEAR =
  '[&_*]:scroll-mt-[calc(var(--page-top,0px)+var(--clear,4rem))]'

const step = (key: string, at: number, count: number) => {
  if (key === 'ArrowRight') return (at + 1) % count
  if (key === 'ArrowLeft') return (at - 1 + count) % count
  if (key === 'Home') return 0
  return key === 'End' ? count - 1 : null
}

/** The tab she presses has the mark before she lets go (#4754), as those of
 * the bar at the top do (`early-press-script.ts`). Let go elsewhere, or
 * turned into a scroll, it gives the mark back. */
function usePressed() {
  const [pressed, setPressed] = useState<TitleTab | null>(null)
  useEffect(() => {
    if (!pressed) return
    const press = new AbortController()
    const { signal } = press
    const forget = () => setPressed(null)
    let late: number | undefined
    addEventListener('pointercancel', forget, { signal })
    addEventListener(
      'pointerup',
      ({ clientX, clientY }) => {
        const under = document.elementFromPoint(clientX, clientY)
        // The click comes next, and opens the part. A long touch has none.
        if (under?.closest('[role=tab]')?.id === tabId(pressed))
          late = window.setTimeout(forget, 500)
        else forget()
      },
      { signal },
    )
    return () => {
      press.abort()
      clearTimeout(late)
    }
  }, [pressed])
  return [pressed, setPressed] as const
}

const tabId = (tab: TitleTab) => `${TAB_IDS[tab]}-aba`

/** The row of tabs, as wide as the page around it; `column` holds them.
 * `linked`: each is a link to its own part, which works before the page is
 * alive too. None for a title of one part. */
export function FilmTabs({
  tabs,
  tab,
  choose,
  bar,
  column,
  linked,
}: Tabs & { column?: string; linked: boolean }) {
  const [pressed, setPressed] = usePressed()
  if (tabs.length < 2) return null
  const move = (event: KeyboardEvent<HTMLElement>) => {
    const next = step(event.key, tabs.indexOf(tab), tabs.length)
    if (next === null) return
    event.preventDefault()
    choose(tabs[next]!)
    document.getElementById(tabId(tabs[next]!))?.focus({ preventScroll: true })
  }
  return (
    <div
      ref={bar}
      data-title-tabs=""
      className={cx(
        'sticky z-5 border-b border-line',
        // The sheet's body has a margin around it, which the row covers, and
        // one pixel more: a rounded scroll showed the text under it.
        linked
          ? 'top-(--page-top,0px) bg-canvas'
          : '-top-[17px] -mx-4 bg-raised px-4 pt-px',
      )}
    >
      <div
        role="tablist"
        aria-label={FILM_PAGE.parts}
        className={cx(
          'flex gap-6',
          tabs.includes('cinema') && 'max-[359px]:gap-4',
          column,
        )}
        onKeyDown={move}
      >
        {tabs.map((name) => (
          <Tab
            key={name}
            name={name}
            open={name === tab}
            marked={name === (pressed ?? tab)}
            linked={linked}
            press={setPressed}
            choose={(next) => {
              setPressed(null)
              choose(next)
            }}
          />
        ))}
      </div>
    </div>
  )
}

function Tab({
  name,
  open,
  marked,
  linked,
  press,
  choose,
}: {
  name: TitleTab
  open: boolean
  /** It has the look of the open one. */
  marked: boolean
  linked: boolean
  press: (tab: TitleTab) => void
  choose: (tab: TitleTab) => void
}) {
  const props = {
    id: tabId(name),
    role: 'tab',
    'aria-selected': open,
    'aria-controls': TAB_IDS[name],
    tabIndex: open ? 0 : -1,
    onPointerDown: (event: PointerEvent) => {
      if (event.isPrimary && plainClick(event.nativeEvent)) press(name)
    },
    className: cx(
      // Room for the focus ring around the word; the line under it is as
      // wide as the word alone.
      '-mx-2 -mb-px inline-flex cursor-pointer rounded-sm px-2 text-control-m no-underline transition-colors duration-(--duration-state) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink',
      marked ? 'font-bold text-fg' : 'text-fg-2 hover:text-fg',
    ),
    children: (
      <span
        className={cx(
          'inline-flex min-h-12 items-center border-b-2',
          marked ? 'border-brand' : 'border-transparent',
        )}
      >
        {name === 'cinema' ? 'No cinema' : TITLE_TABS[name]}
      </span>
    ),
  } as const
  if (!linked)
    return <button type="button" {...props} onClick={() => choose(name)} />
  return (
    <a
      {...props}
      href={`#${TAB_IDS[name]}`}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return
        event.preventDefault()
        choose(name)
      }}
    />
  )
}

/** A video in a part she closes waits, and goes on when she comes back: an
 * episode plays in its card (#2976), and nobody follows one out of sight. One
 * in a window of its own is still in sight. */
function useWaitingVideo(open: boolean) {
  const part = useRef<HTMLDivElement>(null)
  const waiting = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (open) {
      const video = waiting.current
      waiting.current = null
      if (video?.isConnected) void video.play().catch(() => undefined)
      return
    }
    const video = part.current?.querySelector('video')
    if (!video || video.paused || video === document.pictureInPictureElement)
      return
    video.pause()
    waiting.current = video
  }, [open])
  return part
}

/** One part of the page: hidden, not gone, while another is open. */
export function FilmTabPanel({
  name,
  tabs,
  tab,
  style,
  children,
}: Pick<Tabs, 'tabs' | 'tab'> & {
  name: TitleTab
  style?: CSSProperties
  children: ReactNode
}) {
  const open = name === tab
  const part = useWaitingVideo(open)
  if (!tabs.includes(name)) return null
  return (
    <div
      ref={part}
      id={TAB_IDS[name]}
      hidden={!open}
      {...(tabs.length > 1 && {
        role: 'tabpanel',
        'aria-labelledby': tabId(name),
      })}
      className={cx('pt-6', CLEAR)}
      style={{ scrollMarginTop: 'calc(var(--page-top, 0px) + 3rem)', ...style }}
    >
      {children}
    </div>
  )
}
