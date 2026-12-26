import black from '../../frontend/src/ui/fixture-posters/black.svg?url'
import white from '../../frontend/src/ui/fixture-posters/white.svg?url'
import { useState } from 'react'
import { View } from 'react-native'
import { Catalog } from './cinema'
import { holdHint, HOLD_OK } from './hold-hint'
import { homePlace } from './home-place'
import { EXIT_HINT } from './last-viewers'
import { deviceDestinations } from './navigation'
import { PageSkeleton } from './page-skeleton'
import { holdOk } from './story-press'
import { framed, tv } from './story-rooms'
import { TvMenu } from './story-screen'
import { ANA, SHELF } from './story-titles'
import { TvShell } from './tv-shell'
import { Button } from './ui/button'
import { Text } from './ui/text'
import { HoldHintContext, useHoldHint } from './use-hold-hint'
import { useViewport } from './viewport-root'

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

/** What a device keeps, which has taught the held OK or not (#3423). */
function memory(kept: object = {}) {
  return {
    read: async () => kept,
    write: async (next: object) => {
      kept = next
    },
  }
}
const TAUGHT = memory({ known: true })

/** The app's own moves between Início and Você, the skeleton between them. */
function Shell({
  exiting,
  waits,
  device = TAUGHT,
}: {
  exiting?: boolean
  /** What she asked for never comes. */
  waits?: 'page' | 'profile'
  device?: ReturnType<typeof memory>
}) {
  const { height } = useViewport()
  const [page, show] = useState<Page>(HOME)
  const [holding] = useState(() => holdHint(device))
  const holds = useHoldHint(holding, page.kind === 'home')
  const [place] = useState(homePlace)
  const beside = page.kind !== 'home'
  const open = (id: string) => {
    if (id === 'today') return show(HOME)
    show(OPENING)
    if (waits) return
    setTimeout(() => show(YOU), 100)
  }
  const shell = (
    <TvShell
      path={PATHS[page.kind]}
      screen={page}
      beside={beside}
      waits={page.kind === 'opening' ? (waits ?? 'page') : undefined}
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
        // On the way to another profile there is no menu.
        !(page.kind === 'opening' && waits === 'profile') && (
          <TvMenu
            current={beside ? 'you' : 'today'}
            items={items.map(({ id, label, icon }) => ({
              id,
              name: label,
              icon,
              go: () => open(id),
            }))}
          />
        )
      }
      hint={exiting ? EXIT_HINT : holds ? HOLD_OK : undefined}
    />
  )
  return (
    <HoldHintContext value={holding}>
      <View style={{ height }}>{shell}</View>
    </HoldHintContext>
  )
}

type Room = { canvasElement: HTMLElement }

const frame = () => new Promise(requestAnimationFrame)

async function until(what: string, found: () => boolean) {
  for (const start = performance.now(); !found(); await frame())
    if (performance.now() - start > 10_000) throw new Error('No ' + what)
}

/** Her face (#3673), then only destinations, the same on Início and beside Você (#3424). It replaces
 * the entries of #2194 and #3035, and the report's item of #2931. */
export const TVDestinations = {
  ...tv,
  render: () => <Shell />,
  play: async ({ canvasElement }: Room) => {
    const holds = (page: string) => {
      const names = [
        ...canvasElement.querySelectorAll('[data-testid^="menu/"]'),
      ].map((item) => item.getAttribute('aria-label'))
      if (
        names.join('; ') !==
        'Perfil de Ana, trocar perfil; Início; Explorar; Sessões; Buscar; Você'
      )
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

/** The remote on a poster of Início, and then `asks`, whose answer never
 * comes. */
const waiting = (
  waits: 'page' | 'profile',
  check: (canvas: HTMLElement, poster: HTMLElement) => Promise<void>,
) => ({
  ...tv,
  render: () => <Shell waits={waits} />,
  play: async ({ canvasElement }: Room) => {
    const poster = canvasElement.querySelector<HTMLElement>(
      `[data-testid="poster/0/${films[1]!.id}"]`,
    )!
    poster.focus()
    canvasElement
      .querySelector<HTMLElement>('[data-testid="menu/you"]')!
      .click()
    await until(
      'remote on the page that waits',
      () =>
        document.activeElement?.getAttribute('data-testid') === 'waiting' &&
        !poster.checkVisibility(),
    )
    await check(canvasElement, poster)
  },
})

/** Under a page on its way nothing takes the remote, a press nor a screen
 * reader (#3671), and Início comes back with the remote where it was. */
export const TVWaits = waiting('page', async (canvas, poster) => {
  poster.focus()
  if (document.activeElement === poster)
    throw new Error('A poster under the wait takes the remote')
  canvas.querySelector<HTMLElement>('[data-testid="menu/today"]')!.click()
  await until(
    'remote back on its poster',
    () => poster.checkVisibility() && document.activeElement === poster,
  )
})

/** On the way to another profile nothing of whoever was in is there at all
 * (#3671). */
export const TVWaitsForProfile = waiting('profile', async (canvas, poster) => {
  if (poster.isConnected || canvas.querySelector('[data-testid^="poster/"]'))
    throw new Error('A poster of the last profile is still there')
  if (canvas.querySelector('[data-testid^="menu/"]'))
    throw new Error('The menu is still there')
})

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
 * no ⋯ (#3423): its options open on a held OK. */
export const TVShelves = {
  ...tv,
  render: () => <Shell />,
  play: ({ canvasElement }: Room) => {
    if (canvasElement.querySelector('[aria-label^="Opções: "]'))
      throw new Error('A card has a ⋯')
    const cards = [
      ...canvasElement.querySelectorAll<HTMLElement>(
        '[data-testid^="poster/"]',
      ),
    ]
    if (!cards.length) throw new Error('No card')
    for (const card of cards)
      if (!card.dataset.hint?.endsWith(HOLD_OK))
        throw new Error('A screen reader hears ' + card.dataset.hint)
  },
}

/** The app, closed and opened again on the same device. */
function Launches() {
  const [device] = useState(memory)
  const [launch, again] = useState(0)
  return (
    <>
      <Shell key={launch} device={device} />
      <Text
        testID="relaunch"
        className="absolute opacity-0"
        onPress={() => again(launch + 1)}
      >
        {String(launch)}
      </Text>
    </>
  )
}

/** The first Início with titles says once how to open the options (#3423): the
 * focus and the page stay as they were, and a held OK ends it, for good. */
export const TVHoldHint = {
  ...tv,
  render: () => <Shell device={memory()} />,
  play: async ({ canvasElement }: Room) => {
    canvasElement
      .querySelector<HTMLElement>('[data-testid^="poster/"]')!
      .focus()
    await until('hint', () => !!canvasElement.textContent?.includes(HOLD_OK))
  },
}

export const TVHoldHintOnce = {
  ...tv,
  render: () => <Launches />,
  play: async ({ canvasElement }: Room) => {
    const piece = (id: string) =>
      canvasElement.querySelector<HTMLElement>(`[data-testid="${id}"]`)
    const said = () => !!canvasElement.textContent?.includes(HOLD_OK)
    const card = () => piece('poster/0/' + films[0]!.id)
    const places = () =>
      [
        ...canvasElement.querySelectorAll(
          '[data-testid="hero"], [data-testid^="poster/"]',
        ),
      ]
        .map((at) => Math.round(at.getBoundingClientRect().top))
        .join()
    card()!.focus()
    const before = places()
    await until('hint', said)
    if (document.activeElement !== card())
      throw new Error('The hint moved the focus')
    if (places() !== before) throw new Error('The hint moved the page')
    // The focus scrolled the page, and a scroll ends react-native-web's press.
    for (let settling = 0; settling < 5; settling++) await frame()
    await holdOk(card()!)
    await until('page without the hint', () => !said())
    const staysAway = async (when: string) => {
      for (let tries = 0; tries < 20; tries++) {
        if (said()) throw new Error('The hint is back ' + when)
        await frame()
      }
    }
    piece('menu/you')!.click()
    await until('Você', () => !piece('hero'))
    piece('menu/today')!.click()
    await until('Início', () => !!piece('hero'))
    await staysAway('with the page')
    piece('relaunch')!.click()
    await until('launch', () => piece('relaunch')?.textContent === '1')
    await until('Início', () => !!card())
    card()!.focus()
    await staysAway('after a restart')
  },
}

/** Back at Início says how to leave, over the page and under nothing. */
export const TVExitHint = {
  ...tv,
  render: () => <Shell exiting />,
}
