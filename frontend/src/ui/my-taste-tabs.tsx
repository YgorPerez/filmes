import {
  MY_TASTE_TABS,
  myTastePath,
  type MyTasteTab,
} from '#/content/my-taste-tabs'
import { SegmentedLinks } from './ds/segmented-links'
import { MY_TASTE_TABS_COPY } from './my-taste-tabs.copy'

// Meu gosto's tabs (#926): Gosto, O que você disse (#1300), Dados e apps and
// Conta, which holds the Avisos (#1364: DESIGN.md's segmented control has 2
// to 4 options),
// each a link (`?aba=`), so switching works without the JavaScript, as the
// Estatísticas' year tabs; with it, the router opens them (`data-route`,
// #1041). The one open is marked, `aria-current`. A
// segmented control that scrolls sideways on the phone (#1044): wrapped in
// two rows, the tabs read as buttons.

export function MyTasteTabs({ current }: { current: MyTasteTab }) {
  return (
    <SegmentedLinks
      label={MY_TASTE_TABS_COPY.label}
      scroll
      route
      options={MY_TASTE_TABS.map((tab) => ({
        href: myTastePath(tab),
        label: MY_TASTE_TABS_COPY.tabs[tab],
        current: tab === current,
      }))}
    />
  )
}
