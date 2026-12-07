import {
  MY_TASTE_TABS,
  myTastePath,
  type MyTasteTab,
} from '#/content/my-taste-tabs'
import { buttonClass } from './ds/button'
import { MY_TASTE_TABS_COPY } from './my-taste-tabs.copy'

// Meu gosto's tabs (#926): Gosto, Dados e apps, Avisos, Conta, each a link
// (`?aba=`), so switching works without the JavaScript, as the
// Estatísticas' year tabs; with it, the router opens them (`data-route`,
// #1041). The one open is marked, `aria-current`.

const TAB = buttonClass({
  variant: 'secondary',
  className:
    'aria-[current=page]:border-2 aria-[current=page]:border-ink aria-[current=page]:bg-surface-2',
})

export function MyTasteTabs({ current }: { current: MyTasteTab }) {
  return (
    <nav aria-label={MY_TASTE_TABS_COPY.label}>
      <ul className="flex flex-wrap gap-sm">
        {MY_TASTE_TABS.map((tab) => (
          <li key={tab}>
            <a
              href={myTastePath(tab)}
              data-route
              aria-current={tab === current ? 'page' : undefined}
              className={TAB}
            >
              {MY_TASTE_TABS_COPY.tabs[tab]}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
