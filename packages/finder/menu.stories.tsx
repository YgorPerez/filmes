import black from '../../frontend/src/ui/fixture-posters/black.svg?url'
import white from '../../frontend/src/ui/fixture-posters/white.svg?url'
import { useState } from 'react'
import { DeviceEventEmitter, View } from 'react-native'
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
// whatever she opens, and a card that opens as the remote reaches it.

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
  ...(!i && { trailer: 'https://www.youtube.com/watch?v=abcDEF123' }),
}))
const shelf = {
  ...SHELF,
  unfinished: [],
  home: { shelves: [{ ...first!, films }, ...others] },
}
/** With pictures no other card has shown: one she has seen opens at once. */
const unseen = {
  ...shelf,
  home: {
    shelves: [
      {
        ...first!,
        films: films.map((film, i) => ({
          ...film,
          backdrop: `${film.backdrop}#unseen-${i}`,
        })),
      },
      ...others,
    ],
  },
}

const items = deviceDestinations(true)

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
  changing = false,
  offline = false,
  device = TAUGHT,
  home = shelf,
}: {
  exiting?: boolean
  /** Whatever she opens is another profile, which never comes. */
  changing?: boolean
  /** Início is another profile's, whose saved shelves come at once. */
  offline?: boolean
  device?: ReturnType<typeof memory>
  home?: typeof shelf
}) {
  const { height } = useViewport()
  const [page, show] = useState<Page>(HOME)
  const [backs, countBack] = useState(0)
  const [whose, change] = useState(ANA.name)
  const [holding] = useState(() => holdHint(device))
  const holds = useHoldHint(holding, page.kind === 'home')
  const [place] = useState(homePlace)
  const beside = page.kind !== 'home'
  const nobody = changing && page.kind === 'opening'
  const open = (id: string) => {
    // With no connection the next profile's Início comes with no wait.
    if (id === 'today' && offline) change('Iara')
    if (id === 'today') return show(HOME)
    show(OPENING)
    if (changing) return
    setTimeout(() => show(YOU), 100)
  }
  const shell = (
    <TvShell
      path={PATHS[page.kind]}
      screen={page}
      beside={beside}
      nobody={nobody}
      whose={whose}
      backs={backs}
      draw={({ kind }, frame) => {
        if (kind === 'opening')
          return <PageSkeleton shape="list" poster={116} tv />
        if (kind === 'you')
          return (
            <Button
              hasTVPreferredFocus
              testID="back"
              onPress={() => {
                countBack((n) => n + 1)
                show(HOME)
              }}
            >
              <Text>Meu gosto</Text>
            </Button>
          )
        return (
          <Catalog
            frame={frame}
            place={place}
            chooser={ANA.name}
            attendees={[ANA.name]}
            openSession={press}
            ask={press}
            repeatSession={async () => undefined}
            resume={press}
            select={press}
            explore={press}
            shelf={home}
            tv
          />
        )
      }}
      menu={
        // On the way to another profile there is no menu.
        !nobody && (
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
        'Perfil de Ana, trocar perfil; Início; Explorar; Para ver; Sessões; Buscar; Você'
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
      // The page dissolving over hers is a picture (#3958).
      const hers = canvasElement.cloneNode(true) as HTMLElement
      hers.querySelector('[data-testid="leaving"]')?.remove()
      // The one kept for Back does not show (#4877).
      for (const page of hers.querySelectorAll<HTMLElement>('[style]'))
        if (page.style.display === 'none') page.remove()
      const has = (test: string) =>
        !!hers.querySelector(`[data-testid="${test}"]`)
      const you = hers.textContent?.includes('Meu gosto')
      const pages = [
        has('on-its-way') && 'opening',
        // What is on its way covers the page she left.
        !has('on-its-way') && has('wide-card') && 'home',
        !has('on-its-way') && you && 'you',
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
    await until('Início', () => !!all('wide-card').length)
    watcher.disconnect()
    if (wrong.length) throw new Error(wrong.join('; '))
    if (seen.size !== 3) throw new Error('Saw only ' + [...seen].join(', '))
    await until('end of the dissolve', () => !all('leaving').length)
  },
}

/** The page she left is not drawn again when Back brings her to it (#4877):
 * unseen under the other one, with no trailer going on, and then as she left
 * it, with the remote on the same poster. */
export const TVKeepsThePage = {
  ...tv,
  render: () => <Shell />,
  play: async ({ canvasElement }: Room) => {
    const piece = (id: string) =>
      canvasElement.querySelector<HTMLElement>(`[data-testid="${id}"]`)
    const card = 'poster/0/' + films[1]!.id
    const poster = piece(card)!
    poster.focus()
    await until(
      'open card',
      () => !!poster.querySelector('[data-testid="wide-card"]'),
    )
    piece('menu/you')!.click()
    await until('Você alone', () => !!piece('back') && !piece('leaving'))
    if (piece(card) !== poster) throw new Error('Início is not kept')
    if (poster.checkVisibility()) throw new Error('Início shows under Você')
    if (piece('trailer')) throw new Error('A trailer goes on in the kept page')
    piece('back')!.click()
    await until('Início', () => poster.checkVisibility())
    if (piece(card) !== poster) throw new Error('Início was drawn again')
    // By this name the TV's window finds the page she is on (FinderHost.kt).
    if (!poster.closest('[data-testid="shell-page"]'))
      throw new Error('The window cannot tell which page she is on')
    await until('remote where it was', () => document.activeElement === poster)
    await until('end of the dissolve', () => !piece('leaving'))
    if (piece('back')) throw new Error('The page she left is still there')
    if (!poster.checkVisibility({ opacityProperty: true }))
      throw new Error('Início came back unseen')
  },
}

/** With no connection another profile's Início comes at once, and it is a new
 * one: nothing of the last profile's stays, seen or not (#3671, #4877). */
export const TVKeepsNothingForAnother = {
  ...tv,
  render: () => <Shell offline />,
  play: async ({ canvasElement }: Room) => {
    const piece = (id: string) =>
      canvasElement.querySelector<HTMLElement>(`[data-testid="${id}"]`)
    const card = 'poster/0/' + films[1]!.id
    const hers = piece(card)!
    piece('menu/you')!.click()
    await until('Você alone', () => !!piece('back') && !piece('leaving'))
    if (piece(card) !== hers) throw new Error('Início is not kept')
    const today = piece('menu/today')!
    today.focus()
    today.click()
    await until('the other Início', () => !!piece(card)?.checkVisibility())
    if (hers.isConnected) throw new Error('The last Início is still there')
    if (piece('back') || piece('leaving'))
      throw new Error('The last page is still there')
    if (canvasElement.querySelectorAll(`[data-testid="${card}"]`).length !== 1)
      throw new Error('There are two Inícios')
    if (document.activeElement !== piece('menu/today'))
      throw new Error('The remote left the menu')
  },
}

/** The page she left still dissolves over the new one, and its trailer does not
 * go on there (#3956). */
export const TVLeavesTrailer = {
  ...tv,
  render: () => <Shell />,
  play: async ({ canvasElement }: Room) => {
    const piece = (id: string) =>
      canvasElement.querySelector<HTMLElement>(`[data-testid="${id}"]`)
    // The initial card stays still until she navigates (#5885).
    piece('poster/0/' + films[1]!.id)!.focus()
    DeviceEventEmitter.emit('FinderArrow')
    piece('poster/0/' + films[0]!.id)!.focus()
    await until('trailer', () => !!piece('trailer'))
    let left = false
    let played = false
    const watcher = new MutationObserver(() => {
      const leaving = piece('leaving')
      if (!leaving?.querySelector('[data-testid="wide-card"]')) return
      left = true
      if (piece('trailer')) played = true
    })
    watcher.observe(canvasElement, { childList: true, subtree: true })
    // By the click alone: the focus going to the menu would end it too.
    piece('menu/you')!.click()
    await until('Você alone', () => left && !piece('leaving'))
    watcher.disconnect()
    if (played) throw new Error('The trailer goes on in the page she left')
  },
}

/** On the way to another profile nothing of whoever was in is there (#3671):
 * the remote, which was in their menu, waits on a point with nothing to
 * press. */
export const TVWaitsForProfile = {
  ...tv,
  render: () => <Shell changing />,
  play: async ({ canvasElement }: Room) => {
    const you = canvasElement.querySelector<HTMLElement>(
      '[data-testid="menu/you"]',
    )!
    you.focus()
    you.click()
    await until(
      'remote on the wait',
      () => document.activeElement?.getAttribute('data-testid') === 'waiting',
    )
    if (canvasElement.querySelector('[data-testid^="poster/"]'))
      throw new Error('A poster of the last profile is still there')
    if (canvasElement.querySelector('[data-testid^="menu/"]'))
      throw new Error('The menu is still there')
  },
}

/** With the arrow held no card opens, and the row still goes along with the
 * remote; the one she stops on opens, with its picture and its words
 * (#3963). */
export const TVPassing = {
  ...tv,
  render: () => <Shell home={unseen} />,
  play: async ({ canvasElement }: Room) => {
    const title = () =>
      /Título [A-Z]/.exec(
        canvasElement.querySelector('[data-testid="wide-card"]')?.textContent ??
          '',
      )?.[0]
    const row = canvasElement.querySelector('[data-testid="shelf-row"]')!
    const pictured = () =>
      !!canvasElement.querySelector('[data-testid="wide-picture"]')
    const card = (n: number) =>
      canvasElement.querySelector<HTMLElement>(
        `[data-testid="poster/0/${films[n - 1]!.id}"]`,
      )!
    card(2).focus()
    for (const [n, name] of [
      [3, 'Título C'],
      [4, 'Título D'],
    ] as const) {
      const was = row.scrollLeft
      card(n).focus()
      // Drawn already, and no frame later: a slow one is as long as a rest.
      await Promise.resolve()
      if (title()) throw new Error(`${title()} is open on the way to ${name}`)
      if (row.scrollLeft <= was) throw new Error('The row stays at ' + name)
    }
    await until('picture of Título D', pictured)
    if (title() !== 'Título D') throw new Error('Then ' + title())
  },
}

/** Two quick presses are two steps: each card opens at once (#3963). */
export const TVQuickSteps = {
  ...tv,
  render: () => <Shell home={unseen} />,
  play: async ({ canvasElement }: Room) => {
    for (const [n, name] of [
      [2, 'Título B'],
      [3, 'Título C'],
      [4, 'Título D'],
    ] as const) {
      DeviceEventEmitter.emit('FinderArrow')
      canvasElement
        .querySelector<HTMLElement>(
          `[data-testid="poster/0/${films[n - 1]!.id}"]`,
        )!
        .focus()
      await Promise.resolve()
      const open = canvasElement.querySelector('[data-testid="wide-card"]')
      if (!open?.textContent?.includes(name))
        throw new Error(`${open?.textContent} for ${name}`)
    }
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
      [...canvasElement.querySelectorAll('[data-testid^="poster/"]')]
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
    // Início stays for Back, unseen (#4877).
    const atHome = () =>
      [...canvasElement.querySelectorAll('[data-testid="wide-card"]')].some(
        (open) => open.checkVisibility(),
      )
    await until('Você', () => !atHome())
    piece('menu/today')!.click()
    await until('Início', atHome)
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
