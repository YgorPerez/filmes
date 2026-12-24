import black from '../../frontend/src/ui/fixture-posters/black.svg?url'
import white from '../../frontend/src/ui/fixture-posters/white.svg?url'
import { useState } from 'react'
import { Catalog, Navigation } from './cinema'
import { homePlace } from './home-place'
import { EXIT_HINT } from './last-viewers'
import { deviceDestinations } from './navigation'
import { PageSkeleton } from './page-skeleton'
import { framed, tv } from './story-rooms'
import { ANA, SHELF } from './story-titles'
import { TvShell } from './tv-shell'
import { Button } from './ui/button'
import { Text } from './ui/text'

// The TV's shell on the move (#3327): one menu and one page on every frame,
// whatever she opens, and a hero that follows the remote.

export default {
  title: 'Screens/Menu da TV',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

type Page = { kind: 'home' | 'you' | 'opening' }

const HOME: Page = { kind: 'home' }
const YOU: Page = { kind: 'you' }
const OPENING: Page = { kind: 'opening' }

const PATHS = { home: '/', you: '/voce', opening: undefined }

const [first, ...others] = SHELF.home?.shelves ?? []
const films = first!.films.map((film, i) => ({
  ...film,
  title: 'Título ' + String.fromCharCode(65 + i),
  backdrop: i % 2 ? white : black,
}))
const shelf = {
  ...SHELF,
  unfinished: [],
  home: { shelves: [{ ...first!, films }, ...others] },
}

const items = deviceDestinations({
  television: true,
  person: ANA.person,
  account: ANA.person,
})

/** The app's own moves between Início and Você, the skeleton between them. */
function Shell({ hint }: { hint?: boolean }) {
  const [page, show] = useState<Page>(HOME)
  const [place] = useState(homePlace)
  const beside = page.kind !== 'home'
  const open = (id: string) => {
    if (id === 'today') return show(HOME)
    show(OPENING)
    setTimeout(() => show(YOU), 100)
  }
  return (
    <TvShell
      path={PATHS[page.kind]}
      screen={page}
      beside={beside}
      draw={({ kind }) => {
        if (kind === 'opening')
          return <PageSkeleton shape="list" poster={116} tv />
        if (kind === 'you')
          return (
            <Button hasTVPreferredFocus>
              <Text>Meu gosto</Text>
            </Button>
          )
        return (
          <Catalog
            place={place}
            chooser={ANA.name}
            attendees={[ANA.name]}
            openSession={press}
            ask={press}
            repeatSession={async () => undefined}
            resume={press}
            select={press}
            explore={press}
            shelf={shelf}
            tv
          />
        )
      }}
      menu={
        <Navigation
          vertical
          labels={beside}
          current={beside ? 'you' : 'today'}
          items={items.map(({ id, label, icon }) => ({
            id,
            name: label,
            icon,
            go: () => open(id),
          }))}
        />
      }
      hint={hint ? EXIT_HINT : undefined}
    />
  )
}

type Room = { canvasElement: HTMLElement }

const frame = () => new Promise(requestAnimationFrame)

async function until(what: string, found: () => boolean) {
  for (const start = performance.now(); !found(); await frame())
    if (performance.now() - start > 10_000) throw new Error('No ' + what)
}

/** Only destinations, the same on Início and beside Você (#3424). It replaces
 * the entries of #2194 and #3035, and the report's item of #2931. */
export const TVDestinations = {
  ...tv,
  render: () => <Shell />,
  play: async ({ canvasElement }: Room) => {
    const holds = (page: string) => {
      const names = [
        ...canvasElement.querySelectorAll('[data-testid^="menu/"]'),
      ].map((item) => item.getAttribute('aria-label'))
      if (names.join(', ') !== 'Início, Explorar, Sessões, Buscar, Você')
        throw new Error(page + ' has the menu ' + names.join(', '))
    }
    holds('Início')
    canvasElement
      .querySelector<HTMLElement>('[data-testid="menu/you"]')!
      .click()
    await until(
      'Você',
      () => !!canvasElement.textContent?.includes('Meu gosto'),
    )
    holds('Você')
  },
}

/** From Início to Você and back: at every change of the page there is one
 * menu, and what shows is one page. */
export const TVPages = {
  ...tv,
  render: () => <Shell />,
  play: async ({ canvasElement }: Room) => {
    const all = (test: string) =>
      canvasElement.querySelectorAll(`[data-testid="${test}"]`)
    const wrong: string[] = []
    const seen = new Set<string>()
    const look = () => {
      const menus = all('menu').length
      if (menus !== 1) wrong.push(menus + ' menus')
      const you = canvasElement.textContent?.includes('Meu gosto')
      const pages = [
        all('on-its-way').length && 'opening',
        // What is on its way covers the page she left.
        !all('on-its-way').length && all('hero').length && 'home',
        !all('on-its-way').length && you && 'you',
      ].filter(Boolean)
      if (pages.length !== 1) wrong.push('pages: ' + pages.join(', '))
      seen.add(String(pages[0]))
    }
    const watcher = new MutationObserver(look)
    watcher.observe(canvasElement, { childList: true, subtree: true })
    const go = (item: string) =>
      canvasElement
        .querySelector<HTMLElement>(`[data-testid="menu/${item}"]`)!
        .click()
    const icon = (id: string) => items.find((item) => item.id === id)!.icon
    look()
    go(icon('you'))
    await until('Você', () => seen.has('you'))
    go(icon('today'))
    await until('Início', () => !!all('hero').length)
    watcher.disconnect()
    if (wrong.length) throw new Error(wrong.join('; '))
    if (seen.size !== 3) throw new Error('Saw only ' + [...seen].join(', '))
  },
}

/** The hero waits for the remote to rest, and its words and its picture
 * change together: the ones before stay until the new ones are here. */
export const TVHeroFollows = {
  ...tv,
  render: () => <Shell />,
  play: async ({ canvasElement }: Room) => {
    const hero = () =>
      canvasElement.querySelector<HTMLElement>('[data-testid="hero"]')!
    const shown = () => {
      const title = /Título [A-Z]/.exec(hero().textContent ?? '')?.[0]
      const picture = hero().querySelector<HTMLElement>(
        '[data-testid="hero-picture"]',
      )
      const image = picture?.innerHTML ?? ''
      const ground = picture?.outerHTML.includes(white) || image.includes(white)
      return title + (picture ? (ground ? ' white' : ' black') : ' no picture')
    }
    const changes = [shown()]
    const watcher = new MutationObserver(() => {
      const now = shown()
      if (now !== changes.at(-1)) changes.push(now)
    })
    watcher.observe(hero().parentElement!, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
    })
    const card = (n: number) =>
      canvasElement.querySelector<HTMLElement>(
        `[data-testid="poster/0/${films[n - 1]!.id}"]`,
      )!
    for (const n of [2, 3, 4]) {
      card(n).focus()
      await frame()
    }
    await until('Título D', () => shown().startsWith('Título D'))
    watcher.disconnect()
    if (changes.join(', ') !== 'Título A black, Título D white')
      throw new Error('The hero showed ' + changes.join(', '))
  },
}

/** Down goes from shelf to shelf: under a card there is no second stop, and
 * its options open on a held OK. */
export const TVShelves = {
  ...tv,
  render: () => <Shell />,
  play: ({ canvasElement }: Room) => {
    const options = [
      ...canvasElement.querySelectorAll<HTMLElement>(
        '[aria-label^="Opções: "]',
      ),
    ]
    if (!options.length) throw new Error('No card says it has options')
    if (options.some((dots) => dots.tabIndex >= 0))
      throw new Error('The remote stops on the options of a card')
  },
}

/** Back at Início says how to leave, over the page and under nothing. */
export const TVExitHint = {
  ...tv,
  render: () => <Shell hint />,
}
