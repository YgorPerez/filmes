import { AppLink } from '#/ui/app-link'
import { cx } from './cx'
import { Icon, type IconName } from './icons'

// The app's four places (#986, map #985): Hoje, Explorar, Amigos, Você.
// Every screen is at most two taps from one of them, and there is no other
// menu. On the phone they are the bar at the bottom, in the thumb's reach,
// each icon with its name; the current one is the velvet seat's ink with a
// bar over it, so it is not told by colour alone. From 900px the same four
// sit in the top bar, after the name, as words. The mark moves with no
// fade: a 120ms colour transition left the tab she left lit over the page
// she tapped to (#1110).

export type Tab = 'today' | 'explore' | 'friends' | 'you'

const TABS: readonly { id: Tab; label: string; icon: IconName }[] = [
  { id: 'today', label: 'Hoje', icon: 'today' },
  { id: 'explore', label: 'Explorar', icon: 'explore' },
  { id: 'friends', label: 'Amigos', icon: 'friends' },
  { id: 'you', label: 'Você', icon: 'you' },
]

export function TabBar({
  current,
  hrefs,
}: {
  /** The tab the screen belongs to; none on a screen outside the four. */
  current?: Tab
  hrefs: Record<Tab, string>
}) {
  return (
    <nav
      aria-label="Principal"
      className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-raised pb-safe-bottom font-ui min-[900px]:sticky min-[900px]:top-0 min-[900px]:bottom-auto min-[900px]:border-t-0 min-[900px]:border-b min-[900px]:pb-0"
    >
      <div className="mx-auto flex max-w-[1040px] min-[900px]:h-16 min-[900px]:items-center min-[900px]:gap-2 min-[900px]:px-4">
        <span className="hidden pr-6 text-title-m text-brand-ink font-stretch-condensed min-[900px]:block">
          filmes
        </span>
        <ul className="grid flex-1 grid-cols-4 min-[900px]:flex min-[900px]:flex-none min-[900px]:gap-1">
          {TABS.map((tab) => {
            const here = tab.id === current
            return (
              <li key={tab.id}>
                <AppLink
                  href={hrefs[tab.id]}
                  data-tab={tab.id}
                  aria-current={here ? 'page' : undefined}
                  className={cx(
                    'relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-tab-label no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink',
                    'min-[900px]:min-h-11 min-[900px]:flex-row min-[900px]:gap-2 min-[900px]:rounded-sm min-[900px]:px-3 min-[900px]:text-control-m',
                    here
                      ? 'text-brand-ink min-[900px]:bg-brand-tint'
                      : // The hover only on the top bar: on a phone a tap
                        // left it on, and the tab she did not pick read as
                        // bold beside the current one (#1462).
                        'text-fg-2 min-[900px]:hover:text-fg',
                  )}
                >
                  {here && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 h-[3px] w-8 rounded-b-full bg-brand-ink min-[900px]:hidden"
                    />
                  )}
                  <Icon
                    name={tab.icon}
                    size={24}
                    className="min-[900px]:size-5"
                  />
                  {tab.label}
                </AppLink>
              </li>
            )
          })}
        </ul>
      </div>
    </nav>
  )
}
