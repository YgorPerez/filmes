import type { ReactNode } from 'react'
import { NOT_OPENED } from '@filmes/finder/page-read'
import type { PageShape } from '@filmes/finder/page-shape'
import { OFFLINE } from '#/content/offline-path'
import { FormButton } from './shadcn/button'
import { TAB_HREFS } from './came-from'
import { buttonClass } from './ds/button-class'
import { TabBar } from './ds/tab-bar'
import { Page } from './lost-page-frame'
import { SkipLink, SkipTarget } from './outside-shell'
import { PageShapes } from './page-skeleton'

// The two pages the service worker shows by itself (#576, #2685): with no network, and while the server is slow to
// answer. The server renders each once, with a standalone reader (`platform/pwa.ts`), and the service worker keeps it in
// its cache, so it opens at whatever address the navigation was for.

/** The app's tabs as plain links and none current, since the page knows
 * neither the Dono nor the address it stands in for (#2634). */
function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col pb-tab-room min-[900px]:pb-section">
      <SkipLink />
      <TabBar hrefs={TAB_HREFS} />
      <SkipTarget>{children}</SkipTarget>
    </div>
  )
}

/** The offline page, which opens the page when the connection returns
 * (`platform/offline-reader.js`). In a verified tab, the reader lets the tabs
 * open the pages saved there; over a saved Explorar, it offers the new order
 * instead of taking her place in it. */
export function OfflinePage() {
  return (
    <Frame>
      <Page {...OFFLINE}>
        <FormButton type="button" hidden>
          Ver ordem atualizada
        </FormButton>
        <FormButton type="button" variant="option">
          Voltar
        </FormButton>
      </Page>
    </Frame>
  )
}

const SHAPES: readonly PageShape[] = [
  'home',
  'list',
  'grid',
  'film',
  'person',
  'stats',
  'text',
]

/** The slow page (`platform/slow-reader.js`): the skeleton of the page it
 * waits for (by the address, in the browser), then the page that did
 * not open. */
export function SlowPage() {
  return (
    <Frame>
      <div data-shown="" />
      {SHAPES.map((shape) => (
        <template key={shape} data-show={shape}>
          <PageShapes shape={shape} />
        </template>
      ))}
      <template data-show="failed">
        <SlowPageFailed />
      </template>
    </Frame>
  )
}

/** A plain link: the app is not here. */
function SlowPageFailed() {
  return (
    <div role="alert">
      <Page title={NOT_OPENED.title}>
        <a href="/" className={buttonClass({ variant: 'secondary' })}>
          {NOT_OPENED.home}
        </a>
      </Page>
    </div>
  )
}
