import {
  DESTINATIONS,
  type Destination as Tab,
} from '@filmes/finder/navigation'
import type { ReactNode } from 'react'
import { homeLink } from '@filmes/finder/home-link'
import { cx } from './cx'
import { AppLink } from './button'
import { Icon } from './icons'
import { Logo } from './logo'
import type { MenuFace } from './profile-menu-props'
import { WatcherFaces } from './watcher-face'

// The tab bar, apart from the segmented control (#2747): the shell every
// page loads imports it, and the segmented control brings Base UI's radio
// group with it.

// Bottom tabs on a phone, the same links in the wide header.
export type { Tab }

/** The tab with the focus in a bar that is leaving, for the one that takes
 * its place in the same commit. */
let focused: Tab | undefined

/** What the bar does to a tab's link beyond what React draws.
 *
 * The bar alone says which tab is current. A tab inside a layout the
 * navigation leaves (Hoje's, on the way to an open page, #2061) keeps the
 * router's old address until the new page arrives, and the router marks
 * its link current against it; this takes that mark off. The one that is
 * current needs the mark of its press no more (`early-press-script.ts`).
 *
 * A page brings its own bar or a new link for its tab, and the keyboard stays
 * on the tab it was at (#4431): the focus would go to the page's start. Not
 * after a tap, which leaves the focus there too: giving it back lays the new
 * page out one more time, 20 ms of a slow phone. */
const tabRef = (id: Tab, here: boolean) => (link: HTMLAnchorElement | null) => {
  if (!link) return
  link.removeAttribute(here ? 'data-going' : 'aria-current')
  if (focused === id) link.focus({ preventScroll: true })
  return () => {
    if (!link.matches(':focus-visible')) return
    focused = id
    queueMicrotask(() => (focused = undefined))
  }
}

type TabBarProps = {
  /** The tab the screen belongs to; none on a screen outside the shell. */
  current?: Tab
  hrefs: Partial<Record<Tab, string>>
  shared?: boolean
  /** At the bar's end from 900px: her face (#3678). */
  end?: ReactNode
  /** Who watches: on a phone, Você's icon (#3685). */
  viewers?: readonly MenuFace[] | undefined
}

export function TabBar({ end, ...tabs }: TabBarProps) {
  const { shared } = tabs
  return (
    <nav
      aria-label="Principal"
      className={cx(
        'fixed inset-x-0 bottom-0 z-10 border-t border-line bg-raised pb-safe-bottom font-ui min-[900px]:sticky min-[900px]:top-0 min-[900px]:bottom-auto min-[900px]:border-t-0 min-[900px]:pb-0',
        !shared && 'min-[900px]:border-b',
      )}
    >
      <div className="mx-auto flex max-w-wide min-[900px]:h-16 min-[900px]:items-center min-[900px]:gap-2 min-[900px]:px-4">
        {!shared && (
          <AppLink
            href={homeLink.href}
            aria-label={homeLink.label}
            className="mr-6 hidden min-h-11 items-center rounded-sm text-fg no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink min-[900px]:inline-flex"
          >
            <Logo height={24} />
          </AppLink>
        )}
        <ul className="group/tabs flex flex-1 min-[900px]:flex-none min-[900px]:gap-1">
          <TabLinks {...tabs} />
        </ul>
        {end && <div className="ml-auto hidden min-[900px]:block">{end}</div>}
      </div>
    </nav>
  )
}

function TabLinks({ current, hrefs, shared, viewers = [] }: TabBarProps) {
  return DESTINATIONS.map((tab) => {
    const href = hrefs[tab.id]
    return (
      href && (
        <li key={tab.id} className="flex-1 min-[900px]:flex-none">
          <TabLink
            tab={tab}
            href={href}
            here={tab.id === current}
            shared={shared}
            viewers={tab.id === 'you' ? viewers : []}
          />
        </li>
      )
    )
  })
}

type Place = (typeof DESTINATIONS)[number]

function TabLink({
  tab,
  href,
  here,
  shared,
  viewers,
}: {
  tab: Place
  href: string
  here: boolean
  shared: boolean | undefined
  viewers: readonly MenuFace[]
}) {
  return (
    <AppLink
      href={href}
      data-reload={shared || undefined}
      data-tab={tab.id}
      aria-current={here ? 'page' : undefined}
      ref={tabRef(tab.id, here)}
      className={cx(
        'relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-tab-label no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink',
        'min-[900px]:min-h-11 min-[900px]:flex-row min-[900px]:gap-2 min-[900px]:rounded-sm min-[900px]:px-3 min-[900px]:text-control-m',
        // `data-going` is the tab she pressed, until its page comes
        // (`early-press-script.ts`): it takes the look of the current one,
        // which gives it up.
        here
          ? 'text-brand-ink group-has-data-going/tabs:text-fg-2 min-[900px]:bg-brand-tint min-[900px]:group-has-data-going/tabs:bg-transparent'
          : // The hover only on the top bar: on a phone a tap
            // left it on, and the tab she did not pick read as
            // bold beside the current one (#1462).
            'text-fg-2 data-going:text-brand-ink min-[900px]:not-data-going:hover:text-fg min-[900px]:data-going:bg-brand-tint',
      )}
    >
      <span
        aria-hidden="true"
        className={cx(
          'absolute top-0 h-[3px] w-8 rounded-b-full bg-brand-ink min-[900px]:hidden',
          here
            ? 'group-has-data-going/tabs:hidden'
            : 'not-in-data-going:hidden',
        )}
      />
      <TabIcon icon={tab.icon} viewers={viewers} />
      {tab.label}
    </AppLink>
  )
}

/** The tab's icon; on a phone, the faces of who watches in its place. */
function TabIcon({
  icon,
  viewers,
}: {
  icon: Place['icon']
  viewers: readonly MenuFace[]
}) {
  if (!viewers.length)
    return <Icon name={icon} size={24} className="min-[900px]:size-5" />
  return (
    <>
      <span aria-hidden="true" className="min-[900px]:hidden">
        <WatcherFaces tab viewers={viewers} />
      </span>
      <Icon
        name={icon}
        size={24}
        className="max-[899px]:hidden min-[900px]:size-5"
      />
    </>
  )
}
