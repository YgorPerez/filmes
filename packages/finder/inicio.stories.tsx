import black from '../../frontend/src/ui/fixture-posters/black.svg?url'
import white from '../../frontend/src/ui/fixture-posters/white.svg?url'
import { useEffect, useState, type ComponentProps } from 'react'
import { TRY_AGAIN } from './announce'
import { Announcements } from './announcements'
import { useCardMarks, type CardMarks } from './card-marks'
import { AccessibilityInfo, Text, View } from 'react-native'
import { Choice } from './access'
import type { Screen, ShelfScreen } from './app-screens'
import { Catalog } from './cinema'
import type { Download, ShelfData } from './client'
import { FailureNotice } from './failure-notice'
import { HomeDownloads } from './home-downloads'
import { homePlace, type HomeCard } from './home-place'
import type { HomeSession, HomeSessions } from './home-sessions'
import { keptSessions } from './kept-sessions'
import { PageSkeleton } from './page-skeleton'
import { SEE_ALL, withoutContinue, withShowState } from './home'
import { newerShelves } from './newer-shelves'
import { REMOVE_CONTINUE } from './remove-continue'
import type { Film } from './screens'
import { cardsWithoutDots, evenCards } from './story-cards'
import { FULL_SHELF } from './story-films'
import { ScreenFrame } from './story-screen'
import { showStateNotice } from './show-state'
import { find, holdOk, inSheet, onTv, pinnedLogo, settles } from './story-press'
import { stateSite, type StateSite } from './story-show-state'
import { hardwareBack } from './story-react-native'
import { framed, framedInBars, phone, tv } from './story-rooms'
import { ANA, noChoices, SHELF, SHOW } from './story-titles'
import { TRAILER_STILL_MS } from './trailer'
import { ViewingChoices } from './viewing-choices'

// Início on the phone and the TV (#2723, path `/`): her Prateleiras as
// `home-screen.tsx` lays them out. On the phone, the hero over
// Continuar assistindo, O que assistir? and the rows, the tab bar under them;
// on the TV, the focused title's preview over the rows, under the closed
// menu. On the phone the Notas to settle come first and there are none; its
// Pedidos (PhoneInbox) show nothing with no request, so they stay out. The
// TV's notices are in Você (#3425, voce.stories.tsx).

export default {
  title: 'Screens/Inicio',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

/** Nothing to show: her shelves did not come. */
const NO_SHELF: ShelfData = { title: '', films: [] }

const NONE: HomeSessions = {
  today: '2026-11-20',
  tonight: null,
  last: null,
  waiting: 0,
}

const TO_TELL: HomeSession = {
  id: '2026-11-17-iara',
  date: '2026-11-17',
  people: [
    { person: 'ana', name: 'Ana' },
    { person: 'iara', name: 'Iara' },
  ],
  film: { title: FULL_SHELF[1]!.title, poster: FULL_SHELF[1]!.poster ?? null },
  state: 'to-tell',
}

const TOLD: HomeSession = {
  ...TO_TELL,
  people: [
    { person: 'ana', name: 'Ana', rating: 6 },
    { person: 'iara', name: 'Iara', rating: 9 },
    { person: 'teo', name: 'Teo', level: 'liked' },
  ],
  state: 'told',
}

function Inicio({
  television,
  shelf = SHELF,
  sessions,
  answers,
  waits,
  left,
  ...rest
}: {
  television: boolean
  /** The card she left Início from. */
  left?: HomeCard
  /** Something waits in Você, on the TV. */
  waits?: boolean
  shelf?: ShelfData
  sessions?: Partial<HomeSessions>
  /** Where they come from, else `sessions` at once. */
  answers?: ComponentProps<typeof Catalog>['sessions']
} & Pick<
  ComponentProps<typeof Catalog>,
  'dismissInvitation' | 'marks' | 'notice' | 'remove'
> &
  Partial<
    Pick<
      ComponentProps<typeof Catalog>,
      'place' | 'resume' | 'seeAll' | 'select'
    >
  >) {
  const [listed, list] = useState(false)
  const [place] = useState(() => {
    const made = homePlace()
    if (left) made.onCard(left)
    return made
  })
  const [answer] = useState(() => {
    const shown = { ...NONE, ...sessions }
    return { last: () => shown, read: async () => shown }
  })
  const marks: CardMarks = {
    film: (film) => film,
    listed: () => listed,
    list: async (_film, on) => {
      list(on)
      return 'Salvo.'
    },
    see: async () => ({ notice: 'Salvo.' }),
    restore: async () => ({ notice: 'Salvo.' }),
    undo: () => undefined,
    aside: () => null,
    putAside: async () => ({ notice: 'Salvo.' }),
    learned: press,
  }
  return (
    <ScreenFrame
      television={television}
      tab="today"
      scrolls={false}
      // With no title there is no hero for the menu to lie over.
      beside={shelf === NO_SHELF}
      waits={waits}
    >
      {!television && (
        <ViewingChoices person={ANA.person} request={noChoices} />
      )}
      <Catalog
        chooser={ANA.name}
        attendees={[ANA.name]}
        sessions={answers ?? answer}
        openSession={press}
        ask={press}
        repeatSession={async () => undefined}
        place={place}
        explore={press}
        toTell={press}
        resume={press}
        select={press}
        marks={marks}
        {...rest}
        shelf={shelf}
        tv={television}
      />
    </ScreenFrame>
  )
}

type Room = { canvasElement: HTMLElement }

const buttonOf = (canvas: HTMLElement, name: string) => {
  const found = canvas.querySelector<HTMLElement>(`[aria-label^="${name}: "]`)
  if (!found) throw new Error('No ' + name)
  return found
}

/** The hero's words and both buttons stand over the first row and the tab
 * bar, and Minha lista answers in place. */
async function heroWorks({ canvasElement }: Room, title: string) {
  for (const action of ['Assistir', 'Minha lista']) {
    if (
      buttonOf(canvasElement, action).ariaLabel !==
      action + ': ' + title + ' · Suna no Tōdai'
    )
      throw new Error('Missing the pair on ' + action)
  }
  const list = buttonOf(canvasElement, 'Minha lista')
  for (const button of [buttonOf(canvasElement, 'Assistir'), list])
    if (button.getBoundingClientRect().bottom > innerHeight - 57)
      throw new Error('The buttons run under the tab bar')
  const says = (text: string) => list.textContent === text
  if (!says('+ Minha lista'))
    throw new Error('The title is on the list already')
  list.click()
  for (let tries = 0; !says('✓ Minha lista'); tries++) {
    if (tries > 50) throw new Error('Minha lista does not show its state')
    await new Promise(requestAnimationFrame)
  }
}

export const Phone = {
  ...phone,
  render: () => <Inicio television={false} />,
  play: (room: Room) => heroWorks(room, 'O Farol de Areia'),
}

/** Under the phone's system bars (#2885): the page starts below the status
 * bar, and the tab bar paints under the gesture bar. */
export const PhoneInBars = {
  ...phone,
  decorators: [framedInBars],
  render: () => <Inicio television={false} />,
}

/** What the remote can stand on, out of the menu. */
const stopsOf = (canvas: HTMLElement) =>
  [...canvas.querySelectorAll<HTMLElement>('[tabindex="0"], button, a')].filter(
    (piece) => !piece.closest('[data-testid="menu"]'),
  )

/** The one card the remote starts on, as `poster/<row>/<id>`. */
function startsOn(canvas: HTMLElement) {
  const starts = [...canvas.querySelectorAll<HTMLElement>('[data-tv-focus]')]
  if (starts.length > 1)
    throw new Error(starts.length + ' pieces ask for the focus')
  return starts[0]
}

function opensOn(canvas: HTMLElement, card: string) {
  const start = startsOn(canvas)
  if (start?.dataset.testid !== card)
    throw new Error('It opens on ' + start?.dataset.testid)
  return start
}

const heroSays = (canvas: HTMLElement) =>
  canvas.querySelector('[data-testid="hero"]')?.textContent ?? ''

/** The TV's Início (#3421): the hero is only a preview of the card in focus,
 * which is the first of the page. The first stop is that card, whole on the
 * page's top, and Up keeps it. */
function opensOnFirstCard({ canvasElement }: Room) {
  const [film] = SHELF.unfinished!
  const card = opensOn(canvasElement, 'poster/0/' + film!.id)
  if (!heroSays(canvasElement).includes(film!.title!))
    throw new Error('The hero shows ' + heroSays(canvasElement))
  if (stopsOf(canvasElement)[0] !== card)
    throw new Error('The remote stops before the first card')
  if (canvasElement.textContent?.includes('O que assistir?'))
    throw new Error('O que assistir? is on Início')
  if (!card.closest('[data-trap-up="true"]'))
    throw new Error('Up leaves the first shelf')
  card.focus()
  const page = scrollerOf(card, true)
  if (page.scrollTop) throw new Error('The page does not open at its top')
  const { bottom } = card.getBoundingClientRect()
  if (bottom > innerHeight) throw new Error('The card is cut at ' + bottom)
}

export const TV = {
  ...tv,
  render: () => <Inicio television />,
  play: opensOnFirstCard,
}

/** Nothing to continue: Para você opens the page. */
export const TVNothingToContinue = {
  ...tv,
  render: () => <Inicio television shelf={{ ...SHELF, unfinished: [] }} />,
  play: ({ canvasElement }: Room) => {
    opensOn(canvasElement, 'poster/0/' + SHELF.home!.shelves[0]!.films[0]!.id)
  },
}

/** The shows that open (#4087), the first a new season. */
const OPENING: ShelfData = {
  ...SHELF,
  unfinished: [],
  home: {
    shelves: [
      {
        slug: 'lancamentos',
        title: 'Lançamentos',
        films: SHELF.home!.shelves[0]!.films,
      },
      {
        slug: 'estreias',
        title: 'Estreias de séries',
        films: FULL_SHELF.slice(0, 5).map((film, i) => ({
          ...film,
          id: `tt940820${i}`,
          kind: 'show' as const,
          position: undefined,
          episode: undefined,
          ...(i === 0 && { newSeason: 4 }),
        })),
      },
    ],
  },
}

function saysSeason({ canvasElement }: Room) {
  const card = canvasElement.querySelector('[data-testid="poster/1/tt9408200"]')
  if (!card?.textContent?.includes('Temporada 4'))
    throw new Error('The card says ' + card?.textContent)
  if (!card.getAttribute('aria-label')?.includes('Temporada 4'))
    throw new Error('Its name is ' + card.getAttribute('aria-label'))
}

const ALL_SHOWS = 'Ver todos: Estreias de séries'

/** Ver todos opens the shows alone, in the Lançamentos (#4086). */
async function opensAll(room: Room) {
  saysSeason(room)
  const all = room.canvasElement.querySelector<HTMLElement>(
    `[aria-label="${ALL_SHOWS}"]`,
  )
  if (!all) throw new Error('The row has no Ver todos')
  all.click()
  const did = () =>
    room.canvasElement.querySelector('[data-testid="all"]')?.textContent
  for (let tries = 0; did() !== 'lancamentos serie'; tries++) {
    if (tries > 50) throw new Error('Ver todos opened ' + did())
    await new Promise(requestAnimationFrame)
  }
}

function ShowsThatOpen({
  television,
  left,
}: Pick<ComponentProps<typeof Inicio>, 'television' | 'left'>) {
  const [all, open] = useState('')
  return (
    <>
      <Inicio
        television={television}
        left={left}
        shelf={OPENING}
        seeAll={({ destaque, tipo }) => open(destaque + ' ' + tipo)}
      />
      <Text testID="all" className="absolute opacity-0">
        {all}
      </Text>
    </>
  )
}

export const PhoneShowsThatOpen = {
  ...phone,
  render: () => <ShowsThatOpen television={false} />,
  play: opensAll,
}

export const TVShowsThatOpen = {
  ...tv,
  render: () => <ShowsThatOpen television />,
  play: opensAll,
}

/** Back from the whole list: the remote is on Ver todos again. */
export const TVBackFromAll = {
  ...tv,
  render: () => (
    <ShowsThatOpen
      television
      left={{ id: SEE_ALL.id, row: 'estreias', number: 1, index: 5 }}
    />
  ),
  play: ({ canvasElement }: Room) => {
    opensOn(canvasElement, 'poster/1/' + SEE_ALL.id)
  },
}

const LEFT = {
  id: SHELF.home!.shelves[2]!.films[1]!.id,
  row: 'da-sua-lista',
  number: 3,
  index: 1,
}

/** Back from a title's page: the card she left, and its title in the hero. */
export const TVBack = {
  ...tv,
  render: () => <Inicio television left={LEFT} />,
  play: ({ canvasElement }: Room) => {
    opensOn(canvasElement, 'poster/3/' + LEFT.id)
    const { title } = SHELF.home!.shelves[2]!.films[1]!
    if (!heroSays(canvasElement).includes(title))
      throw new Error('The hero shows ' + heroSays(canvasElement))
  },
}

/** Says what a press did. */
function Pressed() {
  const [did, say] = useState('')
  return (
    <>
      <Inicio
        television
        resume={({ title }) => say('Toca ' + title)}
        select={({ title }) => say('Abre ' + title)}
      />
      <Text testID="did" className="absolute opacity-0">
        {did}
      </Text>
    </>
  )
}

/** OK resumes in Continuar assistindo, and opens the title's page elsewhere. */
export const TVPress = {
  ...tv,
  render: () => <Pressed />,
  play: async ({ canvasElement }: Room) => {
    const [going] = SHELF.unfinished!
    const [film] = SHELF.home!.shelves[0]!.films
    const did = () =>
      canvasElement.querySelector('[data-testid="did"]')?.textContent
    const ok = (card: string) =>
      canvasElement
        .querySelector<HTMLElement>(`[data-testid="${card}"]`)!
        .click()
    ok('poster/0/' + going!.id)
    await until('resume', () => did() === 'Toca ' + going!.title)
    ok('poster/1/' + film!.id)
    await until('title page', () => did() === 'Abre ' + film!.title)
  },
}

/** The TV's menu has the logo over its items (#3263): closed, only the F
 * shows, over the icons; the remote on an item opens it, and the name joins
 * the F, over the names, with nothing moving. */
async function menuHasLogo({ canvasElement }: Room) {
  const items = [
    ...canvasElement.querySelectorAll<HTMLElement>('[data-testid^="menu/"]'),
  ]
  const [face, first] = items
  if (!face || !first) throw new Error('No item in the menu')
  const { logo, bottom } = pinnedLogo()
  const shown = () => logo.parentElement!.getBoundingClientRect()
  const closed = shown()
  const at = logo.getBoundingClientRect()
  const icon = first.firstElementChild!.getBoundingClientRect()
  // In the 320 by 112 wordmark, the F goes from 4 to 76 and the rest of the
  // name starts at 85.4.
  const x = (units: number) => at.left + (units * at.width) / 320
  if (Math.abs(x(4) - icon.left) > 1)
    throw new Error('The F is not over the icons')
  if (closed.right < x(76) || closed.right > x(85.4))
    throw new Error('The closed menu shows more or less than the F')
  first.focus()
  for (let tries = 0; !first.textContent; tries++) {
    if (tries > 50) throw new Error('The menu does not open')
    await new Promise(requestAnimationFrame)
  }
  pinnedLogo()
  const open = shown()
  if (open.right < at.right) throw new Error('The open menu cuts the name')
  const name = first.lastElementChild!.getBoundingClientRect()
  if (Math.abs(x(85.4) - name.left) > 1)
    throw new Error('The name is not over the names')
  if (logo.closest('[tabindex]')) throw new Error('The logo takes the focus')
  const top = face.getBoundingClientRect().top
  const last = items.at(-1)!.getBoundingClientRect()
  // From the logo's foot to the safe area's.
  if (Math.abs(top - 72 - (innerHeight - 27 - last.bottom)) > 1)
    throw new Error('The items are not centred')
  const names = items.map((item) => item.getAttribute('aria-label')).join('; ')
  if (
    names !==
    'Perfil de Ana, trocar perfil; Início; Explorar; Para ver; Sessões; Buscar; Você'
  )
    throw new Error('The menu has ' + names)
  if (top - bottom < 20)
    throw new Error('No clear gap between the logo and the first item')
}

/** Every item the menu has, and no mark while nothing waits. */
export const TVMenu = {
  ...tv,
  render: () => <Inicio television />,
  play: async (room: Room) => {
    await menuHasLogo(room)
    if (room.canvasElement.querySelector('[data-testid="waits"]'))
      throw new Error('Você has a mark with nothing there')
  },
}

/** Something waits in Você (#3425): its item has a sign and says so, in the
 * closed menu and in the open one, and Início shows only titles. */
const marked =
  (open: boolean) =>
  async ({ canvasElement }: Room) => {
    const you = canvasElement.querySelector<HTMLElement>(
      '[data-testid="menu/you"]',
    )!
    if (open) you.focus()
    await until('menu', () => open === !!you.textContent?.includes('Você'))
    if (you.getAttribute('aria-label') !== 'Você, com algo esperando')
      throw new Error('Você is called ' + you.getAttribute('aria-label'))
    const marks = canvasElement.querySelectorAll('[data-testid="waits"]')
    if (marks.length !== 1 || !you.contains(marks[0]!))
      throw new Error(marks.length + ' marks in the menu')
    if (marks[0]!.textContent !== '!')
      throw new Error('The mark is only colour')
    const mark = marks[0]!.getBoundingClientRect()
    const item = you.getBoundingClientRect()
    if (mark.left < item.left || mark.right > item.right || mark.top < item.top)
      throw new Error('The mark is cut')
  }

export const TVWaits = {
  ...tv,
  render: () => <Inicio television waits />,
  play: marked(false),
}

export const TVWaitsOpen = {
  ...tv,
  render: () => <Inicio television waits />,
  play: marked(true),
}

/** The policy changed (#2930): the strip above the rows, until she closes it. */
const policyChanged = (
  <FailureNotice
    person={ANA.person}
    request={async () => ({ reports: { automatic: true, notice: 'shown' } })}
    see={press}
  />
)

export const PhonePolicy = {
  ...phone,
  render: () => <Inicio television={false} notice={policyChanged} />,
}

/** Início with Downloads over it (#2955): a title on its way, or no
 * connection. */
const Downloading = ({
  offline = false,
  progress,
}: {
  offline?: boolean
  progress?: string
}) => {
  const [films] = useState<Download[]>([
    {
      id: 'tt1',
      title: 'Um filme',
      quality: 720,
      ...(progress && { progress }),
    },
  ])
  const [library] = useState(() => async () => films)
  return (
    <Inicio
      television={false}
      notice={
        <HomeDownloads
          person={ANA.person}
          offline={offline}
          library={library}
          open={press}
        />
      }
    />
  )
}

const says =
  (aside: string | null) =>
  async ({ canvasElement }: Room) => {
    const row = () =>
      canvasElement
        .querySelector('[aria-label^="Downloads"]')
        ?.getAttribute('aria-label') ?? null
    const wanted = aside && 'Downloads, ' + aside
    for (let tries = 0; tries < 50 && row() !== wanted; tries++)
      await new Promise(requestAnimationFrame)
    if (row() !== wanted) throw new Error('Downloads says ' + row())
  }

export const PhoneDownloading = {
  ...phone,
  render: () => <Downloading progress="queued" />,
  play: says('Baixando'),
}
export const PhoneOffline = {
  ...phone,
  render: () => <Downloading offline />,
  play: says('Sem conexão'),
}

const NEWER: ShelfData = {
  ...SHELF,
  home: {
    shelves: SHELF.home!.shelves.map((row) => ({
      ...row,
      films: row.films.slice(1).reverse(),
    })),
  },
}

const HOME: ShelfScreen = {
  kind: 'shelf',
  household: 'casa',
  viewers: [ANA],
  chooser: ANA,
  profiles: [ANA],
  shelf: SHELF,
}

/** Início, whose server has newer shelves, and a title's page over it: the
 * two the app draws by turns, by its own rule (`newer-shelves.ts`). */
function Renewing() {
  const [place] = useState(homePlace)
  const [newer] = useState(() => {
    const shelf = async () => NEWER
    const group = async () => NEWER
    return newerShelves({
      kept: { shelf, group },
      live: { shelf, group, session: async () => null },
    })
  })
  const [screen, setScreen] = useState<Screen>(HOME)
  const [came, come] = useState(false)
  useEffect(() => void newer.renew(HOME).then(() => come(true)), [newer])
  const go = (film?: Film) =>
    setScreen((now) => newer.enter(now, { ...HOME, film }))
  if (screen.kind !== 'shelf') return null
  if (screen.film)
    return (
      <Choice onPress={() => go()}>
        <Text>Voltar</Text>
      </Choice>
    )
  return (
    <>
      <Inicio television place={place} shelf={screen.shelf} select={go} />
      {came && <View testID="came" />}
    </>
  )
}

/** The shelves renew by themselves (#3422): the newer ones came and nothing on
 * the page moved; they are there when she comes back, on the card that took the
 * place of hers. */
export const TVRenewed = {
  ...tv,
  render: () => <Renewing />,
  play: async ({ canvasElement }: Room) => {
    const [first] = SHELF.home!.shelves[0]!.films
    const card = () =>
      canvasElement.querySelector<HTMLElement>(
        `[data-testid="poster/1/${first!.id}"]`,
      )
    await until(
      'newer shelves',
      () => !!canvasElement.querySelector('[data-testid="came"]'),
    )
    for (let after = 0; after < 5; after++)
      await new Promise(requestAnimationFrame)
    if (!card()) throw new Error('The shelves changed while she was there')
    if (/Salvo em|Atualizar/.test(canvasElement.textContent ?? ''))
      throw new Error('Início speaks of its own upkeep')
    card()!.focus()
    card()!.click()
    const back = () =>
      [...canvasElement.querySelectorAll<HTMLElement>('[role="button"]')].find(
        (node) => node.textContent === 'Voltar',
      )
    await until("title's page", () => !!back())
    back()!.click()
    await until('Início', () => !!startsOn(canvasElement))
    if (card()) throw new Error('The shelves are the old ones')
    opensOn(canvasElement, 'poster/1/' + NEWER.home!.shelves[0]!.films[0]!.id)
  },
}

/** Back from the player (#3422): each press ends the title she is on in
 * Continuar assistindo. */
function Ending() {
  const [shelf, setShelf] = useState(SHELF)
  return (
    <Inicio
      television
      shelf={shelf}
      resume={({ id }) =>
        setShelf((now) => ({
          ...now,
          unfinished: now.unfinished?.filter((film) => film.id !== id),
        }))
      }
    />
  )
}

export const TVEnded = {
  ...tv,
  render: () => <Ending />,
  play: async ({ canvasElement }: Room) => {
    const [a, b] = SHELF.unfinished!
    const at = () => startsOn(canvasElement)?.dataset.testid
    const end = (id: string) => {
      const card = canvasElement.querySelector<HTMLElement>(
        `[data-testid="poster/0/${id}"]`,
      )
      card!.focus()
      card!.click()
    }
    await until('first card', () => at() === 'poster/0/' + a!.id)
    end(a!.id)
    await until('focus on the next one', () => at() === 'poster/0/' + b!.id)
    end(b!.id)
    const { id } = SHELF.home!.shelves[0]!.films[0]!
    await until('focus on Para você', () => at() === 'poster/0/' + id)
  },
}

// Her Sessão in progress takes the hero's place.
const SESSION: ShelfData = { ...SHELF, session: 'sessao' }

export const PhoneSession = {
  ...phone,
  render: () => <Inicio television={false} shelf={SESSION} />,
}

export const TVSession = {
  ...tv,
  render: () => <Inicio television shelf={SESSION} />,
  // The button asks for the focus where `Platform.isTV`: no card does.
  play: ({ canvasElement }: Room) => {
    if (startsOn(canvasElement)) throw new Error('A card takes the focus')
    const [first] = stopsOf(canvasElement)
    if (first?.textContent !== 'Voltar para a Sessão')
      throw new Error('The first stop is ' + first?.textContent)
    if (canvasElement.querySelector('[data-trap-up="true"]'))
      throw new Error('Up from the first shelf does not reach the Sessão')
  },
}

const TONIGHT: HomeSessions = {
  ...NONE,
  tonight: {
    id: 'sessao',
    date: '2026-11-20',
    people: ['Ana', 'Iara'],
    films: [FULL_SHELF[1]!.title],
  },
  last: TOLD,
}

/** Lets the server of the launch below answer: the play calls it once the page
 * is drawn, however slow the machine is (#3718). */
let answerNow = () => {}

/** A launch that had these Sessões the last time (#3416): on the device's
 * files, and the same from the server when the play says so. */
function Relaunched({ television }: { television: boolean }) {
  const [answers, keep] = useState<ComponentProps<typeof Catalog>['sessions']>()
  useEffect(() => {
    const page = { page: TONIGHT, savedAt: '2026-11-20T20:00:00Z' }
    const asked = new Promise<void>((done) => (answerNow = done))
    const read = async () => {
      await asked
      return structuredClone(TONIGHT)
    }
    const hers = keptSessions(
      {
        read: async () => page,
        write: async () => document.body.setAttribute('data-answered', ''),
        clear: async () => undefined,
        forgetPerson: async () => undefined,
      },
      () => new Date('2026-11-20T23:00:00Z'),
    ).reading({ own: read, casa: read })(ANA.person, false)
    document.body.removeAttribute('data-answered')
    void hers.recall().then(() => keep(hers))
  }, [])
  return answers && <Inicio television={television} answers={answers} />
}

/** From its first drawing to after the server's answer, nothing is drawn
 * again and nothing moves. */
async function staysStill({ canvasElement }: Room) {
  const frame = () => new Promise(requestAnimationFrame)
  const said = () => canvasElement.textContent ?? ''
  for (let tries = 0; !said().includes('Continuar assistindo'); tries++) {
    if (tries > 100) throw new Error('Início did not come')
    await frame()
  }
  if (!said().includes('Sessão de hoje'))
    throw new Error('The first drawing has no Sessão de hoje')
  const places = () =>
    [...canvasElement.querySelectorAll('*')]
      .map((at) => Math.round(at.getBoundingClientRect().top))
      .join()
  const first = places()
  for (let before = 0; before < 5; before++) {
    await frame()
    if (places() !== first) throw new Error('Início moved')
  }
  answerNow()
  for (let tries = 0; !document.body.hasAttribute('data-answered'); tries++) {
    if (tries > 100) throw new Error('The server did not answer')
    await frame()
    if (places() !== first) throw new Error('Início moved')
  }
  for (let after = 0; after < 5; after++) await frame()
  if (places() !== first) throw new Error('Início moved with the answer')
}

export const PhoneRelaunched = {
  ...phone,
  render: () => <Relaunched television={false} />,
  play: staysStill,
}

export const TVRelaunched = {
  ...tv,
  render: () => <Relaunched television />,
  play: staysStill,
}

/** None kept; the server has tonight's, and says `answered` a little after. */
function madeLater(answered: () => void) {
  let last = NONE
  return {
    last: () => last,
    read: async () => {
      if (last === NONE) await new Promise((done) => setTimeout(done, 300))
      last = TONIGHT
      setTimeout(answered, 50)
      return last
    },
  }
}

/** Tonight's Sessão was made after the last answer the device kept: the
 * server's comes once she is on the page. `again`: she leaves Início and comes
 * back. */
function SessionMade({ television }: { television: boolean }) {
  const [visit, again] = useState(0)
  const [came, come] = useState(false)
  const [place] = useState(homePlace)
  const [answers] = useState(() => madeLater(() => come(true)))
  return (
    <>
      <Inicio
        key={visit}
        television={television}
        place={place}
        answers={answers}
        select={() => again(visit + 1)}
      />
      {came && <View testID="came" />}
    </>
  )
}

const cameIn = (canvas: HTMLElement) =>
  until('answer', () => !!canvas.querySelector('[data-testid="came"]'))

export const PhoneSessionMade = {
  ...phone,
  render: () => <SessionMade television={false} />,
  play: async ({ canvasElement }: Room) => {
    await cameIn(canvasElement)
    if (!canvasElement.textContent?.includes('Sessão de hoje'))
      throw new Error('No Sessão de hoje')
  },
}

/** On the TV nothing changes place under the focus (#3419): the Sessão is
 * there the next time she comes to Início. */
export const TVSessionMade = {
  ...tv,
  render: () => <SessionMade television />,
  play: async ({ canvasElement }: Room) => {
    const [film] = SHELF.home!.shelves[0]!.films
    const card = canvasElement.querySelector<HTMLElement>(
      `[data-testid="poster/1/${film!.id}"]`,
    )!
    card.focus()
    // The page brings the shelf she went to into view.
    for (let after = 0; after < 5; after++)
      await new Promise(requestAnimationFrame)
    const { top } = card.getBoundingClientRect()
    await cameIn(canvasElement)
    if (canvasElement.textContent?.includes('Sessão de hoje'))
      throw new Error('The Sessão came over the shelves she is on')
    if (document.activeElement !== card)
      throw new Error('The focus left the card')
    if (card.getBoundingClientRect().top !== top)
      throw new Error('The card moved under the focus')
    card.click()
    await until(
      'Sessão de hoje',
      () => !!canvasElement.textContent?.includes('Sessão de hoje'),
    )
  },
}

/** The last Sessão ends the page, after every shelf (#2944). The question is
 * the phone's alone (#3421). */
function endsWithSession({ canvasElement }: Room) {
  const titles = [
    ...canvasElement.querySelectorAll<HTMLElement>('[role="heading"], h1, h2'),
  ].map((title) => title.textContent)
  const order = [
    ...(document.querySelector('[data-testid="menu"]')
      ? []
      : ['O que vai ser hoje?']),
    'Continuar assistindo',
    'Para você',
    'Última Sessão',
  ].map((title) => titles.indexOf(title))
  if (order.some((at, i) => at < 0 || at <= (order[i - 1] ?? -1)))
    throw new Error('Início is out of order: ' + titles.join(', '))
  canvasElement
    .querySelector('[aria-label^="Ver: Sessão"]')
    ?.scrollIntoView({ block: 'end' })
}

/** Continuar assistindo, whose cards' sheet takes a title out (#3464). */
function Continuing({ television }: { television: boolean }) {
  const [shelf, setShelf] = useState(SHELF)
  return (
    <Inicio
      television={television}
      shelf={shelf}
      remove={({ id }) => setShelf((now) => withoutContinue(now, id))}
    />
  )
}

export const PhoneRemoveContinue = {
  ...phone,
  render: () => <Continuing television={false} />,
  play: async ({ canvasElement }: Room) => {
    const { id } = SHELF.unfinished![0]!
    const card = () =>
      canvasElement.querySelector<HTMLElement>(`[data-testid="poster/0/${id}"]`)
    if (!card()) throw new Error('No title to continue')
    buttonOf(card()!.parentElement!, 'Opções').click()
    const sheet = () =>
      [...document.querySelectorAll<HTMLElement>('[role="button"]')].find(
        (node) => node.textContent === REMOVE_CONTINUE.remove,
      )
    await until('removal in the sheet', () => !!sheet())
    sheet()!.click()
    await until('shelf without the title', () => !card() && !sheet())
  },
}

/** Continuar assistindo, which a série leaves as she pauses it (#4230). */
function Pausing({
  initial,
  television,
  site,
}: {
  television: boolean
  site: StateSite
  initial: ShelfData
}) {
  const [shelf, setShelf] = useState(initial)
  const [shelves] = useState(() => ({
    say: (_person: string, film: string, state: 'paused' | 'left' | null) =>
      setShelf((now) => withShowState(now, film, state)),
    saved: press,
  }))
  const marks = useCardMarks(site.client, ANA, shelves)
  return (
    <>
      <Inicio television={television} shelf={shelf} marks={marks} />
      <Announcements />
    </>
  )
}

const SERIE = `[data-testid="poster/0/${SHOW.id}"]`
const FIRST = `[data-testid="poster/0/${SHELF.unfinished![0]!.id}"]`

/** Presses `state` in the sheet of the série she is watching, with the site
 * not answering yet: its card is gone. */
async function putAside(canvas: HTMLElement, state: 'Pausado' | 'Larguei') {
  const card = () => canvas.querySelector<HTMLElement>(SERIE)
  await until('the série', () => !!card())
  card()!.focus()
  const dots = canvas.querySelector<HTMLElement>(
    `[aria-label="Opções: ${SHOW.title}"]`,
  )
  // The TV's card has no ⋯.
  if (dots) dots.click()
  else await holdOk(card()!)
  await until('the sheet', () => !!inSheet(state))
  inSheet(state)!.click()
  await until('shelf without the série', () => !card() && !inSheet(state))
}

/** `room`: phone or TV, where the remote has to land. */
const pausing = (
  television: boolean,
  play: (canvas: HTMLElement, site: StateSite) => Promise<void>,
  initial = SHELF,
) => {
  let site: StateSite
  return {
    ...(television ? tv : phone),
    render: () => {
      site = stateSite()
      site.hold()
      return <Pausing television={television} site={site} initial={initial} />
    },
    play: ({ canvasElement }: Room) =>
      television
        ? onTv(() => play(canvasElement, site))
        : play(canvasElement, site),
  }
}

/** The shelf changes before the site answers, and Desfazer brings the card
 * back to its place. */
const changesAndBack =
  (state: 'Pausado' | 'Larguei', television = false) =>
  async (canvas: HTMLElement, site: StateSite) => {
    await putAside(canvas, state)
    if (site.now()) throw new Error('The site had answered')
    const undo = (await find('[role=button]', 'Desfazer')) as HTMLElement
    if (television)
      await until('focus on Desfazer', () => document.activeElement === undo)
    site.answer()
    await until(
      state + ' on the site',
      () => site.now() === (state === 'Pausado' ? 'paused' : 'left'),
    )
    if (canvas.querySelector(SERIE)) throw new Error('The série is back')
    undo.click()
    await until('the série again', () => !!canvas.querySelector(SERIE))
    await until('neither on the site', () => site.now() === null)
    if (television) await onCard(canvas, SERIE)
  }

const announced = async (canvas: HTMLElement) => {
  await putAside(canvas, 'Larguei')
  await until(
    'what it did',
    () => !!canvas.textContent?.includes(showStateNotice('left')),
  )
}

export const PhoneLeft = pausing(false, announced)
export const TVLeft = pausing(true, announced)

export const PhonePausedAndBack = pausing(false, changesAndBack('Pausado'))

const onCard = (canvas: HTMLElement, card: string) =>
  until(
    'focus on ' + card,
    () =>
      !!document.activeElement &&
      document.activeElement === canvas.querySelector(card),
  )

/** The remote goes to Desfazer, and then to the card that came back. */
export const TVPausedAndBack = pausing(true, async (canvas, site) => {
  await putAside(canvas, 'Pausado')
  const undo = (await find('[role=button]', 'Desfazer')) as HTMLElement
  await until('focus on Desfazer', () => document.activeElement === undo)
  site.answer()
  undo.click()
  await onCard(canvas, SERIE)
})

/** Back closes Desfazer, and the remote goes to the card that took the place
 * of the one that left. */
export const TVPausedAndOn = pausing(true, async (canvas, site) => {
  await putAside(canvas, 'Pausado')
  site.answer()
  const undo = await find('[role=button]', 'Desfazer')
  await until('focus on Desfazer', () => document.activeElement === undo)
  hardwareBack()
  await onCard(canvas, FIRST)
})

/** Refused, the série is back, and the foot of the screen says so. */
async function pauseRefused(canvas: HTMLElement, site: StateSite) {
  await putAside(canvas, 'Pausado')
  site.answer(true)
  await until('the série again', () => !!canvas.querySelector(SERIE))
  await find('[role=button]', TRY_AGAIN)
}

export const PhonePauseRefused = pausing(false, pauseRefused)
/** Desfazer refused: the série is still paused, and its card leaves again. */
export const PhoneUndoRefused = pausing(false, async (canvas, site) => {
  await putAside(canvas, 'Pausado')
  site.answer()
  await until('Pausado on the site', () => site.now() === 'paused')
  site.answer(true)
  const undo = (await find('[role=button]', 'Desfazer')) as HTMLElement
  undo.click()
  await find('[role=button]', TRY_AGAIN)
  if (canvas.querySelector(SERIE)) throw new Error('The série is back')
})

/** The remote goes to Tentar novamente, and then to the card. */
export const TVPauseRefused = pausing(true, async (canvas, site) => {
  await pauseRefused(canvas, site)
  const again = await find('[role=button]', TRY_AGAIN)
  await settles(() => {
    if (document.activeElement !== again)
      throw new Error('Not on Tentar novamente')
  })
  hardwareBack()
  await onCard(canvas, SERIE)
})

export const PhoneToTell = {
  ...phone,
  render: () => (
    <Inicio television={false} sessions={{ last: TO_TELL, waiting: 2 }} />
  ),
  play: endsWithSession,
}

export const TVToTell = {
  ...tv,
  render: () => <Inicio television sessions={{ last: TO_TELL, waiting: 2 }} />,
  play: endsWithSession,
}

export const PhoneTold = {
  ...phone,
  render: () => <Inicio television={false} sessions={{ last: TOLD }} />,
  play: endsWithSession,
}

export const TVTold = {
  ...tv,
  render: () => <Inicio television sessions={{ last: TOLD }} />,
  play: endsWithSession,
}

/** Her taste is new: the invitation over the rows. */
export const PhoneInvitation = {
  ...phone,
  render: () => <Inicio television={false} dismissInvitation={press} />,
}

/** Under the first shelf: over it, the page would not open at its top. */
export const TVInvitation = {
  ...tv,
  render: () => <Inicio television dismissInvitation={press} />,
  play: (room: Room) => {
    opensOnFirstCard(room)
    const titles = [
      ...room.canvasElement.querySelectorAll('[role="heading"], h2'),
    ].map((title) => title.textContent)
    if (titles.indexOf('Para começar') !== titles.indexOf('Para você') - 1)
      throw new Error('Out of order: ' + titles.join(', '))
  },
}

export const PhoneEmpty = {
  ...phone,
  render: () => <Inicio television={false} shelf={NO_SHELF} />,
}

export const TVEmpty = {
  ...tv,
  render: () => <Inicio television shelf={NO_SHELF} />,
  play: ({ canvasElement }: Room) => {
    const stops = stopsOf(canvasElement).map((stop) => stop.textContent)
    if (stops.join() !== 'Abrir Explorar')
      throw new Error('The remote has ' + stops.join(', '))
  },
}

/** No picture of the title came: the Finder's F stands in it, never an
 * empty box. */
const NO_PICTURE: ShelfData = {
  ...SHELF,
  home: {
    shelves: (SHELF.home?.shelves ?? []).map((row) => ({
      ...row,
      films: row.films.map((film) => ({
        ...film,
        poster: undefined,
        backdrop: undefined,
      })),
    })),
  },
}

export const PhoneNoPicture = {
  ...phone,
  render: () => <Inicio television={false} shelf={NO_PICTURE} />,
}

export const TVNoPicture = {
  ...tv,
  render: () => <Inicio television shelf={NO_PICTURE} />,
}

const LONG_TITLE =
  'Aquele Querido Mês de Agosto em que Ninguém Voltou para a Casa do Farol'

/** The last card of each row, off screen on the phone, has a long title. */
const LONG: ShelfData = {
  ...SHELF,
  home: {
    shelves: (SHELF.home?.shelves ?? []).slice(0, 3).map((row) => ({
      ...row,
      films: row.films.map((film, i) =>
        i === row.films.length - 1 ? { ...film, title: LONG_TITLE } : film,
      ),
    })),
  },
}

/** The long title is cut at one line (#2940) and no row grows with it: the gap
 * between any two rows is the section's (#2938). */
function keepsTheGap({ canvasElement }: { canvasElement: HTMLElement }) {
  const leaves = [...canvasElement.querySelectorAll<HTMLElement>('*')].filter(
    (node) => node.childElementCount === 0,
  )
  // A poster with no picture writes the title too; the caption is the last.
  const caption = leaves
    .filter((node) => node.textContent === LONG_TITLE)
    .at(-1)
  if (!caption || caption.clientHeight > 20)
    throw new Error('The long title takes more than one line')
  const rows = [...canvasElement.querySelectorAll('[role="heading"], h2')]
    .filter((title) =>
      ['Para você', 'Para uma noite leve', 'Da sua lista'].includes(
        title.textContent ?? '',
      ),
    )
    // The row: the title in its margin, then the track under it.
    .map((title) => title.parentElement!.parentElement!.getBoundingClientRect())
  const gaps = rows
    .slice(1)
    .map((row, i) => Math.round(row.top - rows[i]!.bottom))
  if (gaps.length !== 2 || gaps.some((gap) => gap !== 32))
    throw new Error('The gaps between the rows are ' + gaps.join(', '))
}

const OTHER_NAME = 'Ano Natsu no Tōdai ni Daremo Kaette Konakatta Nagai Yoru'
const PAIR: ShelfData = {
  ...SHELF,
  unfinished: SHELF.unfinished!.map((film, i) =>
    i ? film : { ...film, title: LONG_TITLE, secondTitle: OTHER_NAME },
  ),
}

function pairFits(canvas: HTMLElement) {
  const card = canvas.querySelector<HTMLElement>('[data-testid^="poster/0/"]')!
  if (
    !card.textContent?.includes(OTHER_NAME) ||
    !card.ariaLabel?.includes(LONG_TITLE + ' (2019), ' + OTHER_NAME)
  )
    throw new Error('Missing the pair on ' + card.ariaLabel)
  for (const name of [LONG_TITLE, OTHER_NAME]) {
    const line = [...card.querySelectorAll<HTMLElement>('[dir="auto"]')].find(
      (node) => node.textContent?.endsWith(name),
    )
    if (!line || line.clientHeight > 20)
      throw new Error('Not one line: ' + name)
  }
  return card
}

export const PhonePair = {
  ...phone,
  render: () => <Inicio television={false} shelf={PAIR} />,
  play: ({ canvasElement }: Room) => {
    pairFits(canvasElement)
  },
}
export const TVPair = {
  ...tv,
  render: () => <Inicio television shelf={PAIR} />,
  play: ({ canvasElement }: Room) =>
    onTv(async () => {
      const card = pairFits(canvasElement)
      card.focus()
      await settles(() => {
        if (
          document.activeElement !== card ||
          card.getBoundingClientRect().bottom > innerHeight
        )
          throw new Error('The whole card must stay in focus')
        if (!heroSays(canvasElement).includes(OTHER_NAME))
          throw new Error('No second name in the hero')
      })
    }),
}

export const PhoneLongTitle = {
  ...phone,
  render: () => <Inicio television={false} shelf={LONG} />,
  play: keepsTheGap,
}

export const TVLongTitle = {
  ...tv,
  render: () => <Inicio television shelf={LONG} />,
  play: keepsTheGap,
}

/** A row of every kind of card a shelf can hold (#2940). */
const FULL: ShelfData = {
  ...SHELF,
  unfinished: [],
  home: {
    shelves: [
      { slug: 'para-voce', title: 'Para você', films: [...FULL_SHELF] },
      { slug: 'leve', title: 'Leve', films: [...FULL_SHELF].reverse() },
    ],
  },
}

const cardsAreEven = ({ canvasElement }: Room) =>
  evenCards(canvasElement, '[data-testid^="poster/0/"]')

export const PhoneFullShelf = {
  ...phone,
  render: () => <Inicio television={false} shelf={FULL} />,
  play: cardsAreEven,
}

export const TVFullShelf = {
  ...tv,
  render: () => <Inicio television shelf={FULL} />,
  play: ({ canvasElement }: Room) =>
    cardsWithoutDots(canvasElement, '[data-testid^="poster/0/"]'),
}

/** As many titles as hers: 14 shelves of 20. */
const MANY: ShelfData = {
  ...FULL,
  home: {
    shelves: Array.from({ length: 14 }, (_, row) => ({
      slug: 'fileira-' + row,
      title: 'Prateleira ' + (row + 1),
      films: Array.from({ length: 20 }, (_, index) => ({
        ...FULL_SHELF[index % FULL_SHELF.length]!,
        id: `tt${row}-${index}`,
      })),
    })),
  },
}

const cardsOn = (canvas: HTMLElement) =>
  canvas.querySelectorAll('[data-testid^="poster/"]').length

const cardAt = (canvas: HTMLElement, row: number, index: number) =>
  canvas.querySelector<HTMLElement>(
    `[data-testid="poster/${row}/tt${row}-${index}"]`,
  )

async function comes(what: string, there: () => unknown) {
  for (let tries = 0; !there(); tries++) {
    if (tries > 50) throw new Error(what)
    await new Promise(requestAnimationFrame)
  }
}

/** What scrolls around `piece`, down or across. */
function scrollerOf(piece: HTMLElement, down: boolean) {
  let at = piece.parentElement
  while (at) {
    const { overflowX, overflowY } = getComputedStyle(at)
    if (
      down
        ? overflowY === 'auto' && at.scrollHeight > at.clientHeight
        : overflowX === 'auto' && at.scrollWidth > at.clientWidth
    )
      return at
    at = at.parentElement
  }
  throw new Error('Nothing scrolls')
}

/** Only the cards near what she sees are on the page (#3416), and the others
 * come as she gets to them. */
async function onlyCardsNear({ canvasElement }: Room) {
  const first = () => cardAt(canvasElement, 0, 0) ?? cardAt(canvasElement, 0, 1)
  await comes('No card', first)
  const few = () => {
    const drawn = cardsOn(canvasElement)
    if (drawn > 110) throw new Error(drawn + ' of 280 cards are on the page')
  }
  few()
  const page = scrollerOf(first()!, true)
  const tall = page.scrollHeight
  page.scrollTop = tall
  await comes('The last shelf has no cards', () => cardAt(canvasElement, 13, 0))
  few()
  const shelf = scrollerOf(cardAt(canvasElement, 13, 0)!, false)
  const wide = shelf.scrollWidth
  shelf.scrollLeft = wide
  await comes('The last card did not come', () => cardAt(canvasElement, 13, 19))
  if (cardAt(canvasElement, 13, 0)) throw new Error('The first card stayed')
  if (Math.abs(shelf.scrollWidth - wide) > 1)
    throw new Error('The shelf changed its width')
  page.scrollTop = 0
  await comes('The first shelf did not come back', first)
  few()
}

export const PhoneMany = {
  ...phone,
  render: () => <Inicio television={false} shelf={MANY} />,
  play: onlyCardsNear,
}

export const TVMany = {
  ...tv,
  render: () => <Inicio television shelf={MANY} />,
  play: onlyCardsNear,
}

/** The hero alone: the first of Para você changed, and nothing half seen. */
const heroOf = (change: Partial<Film>): ShelfData => ({
  ...SHELF,
  unfinished: [],
  home: {
    shelves: (SHELF.home?.shelves ?? []).map((row, i) =>
      i ? row : { ...row, films: [{ ...row.films[0]!, ...change }] },
    ),
  },
})

/** The hardest ground for the words, under the longest title. */
const WHITE = heroOf({
  title: LONG_TITLE,
  poster: white,
  backdrop: white,
})
const BLACK = heroOf({ poster: black, backdrop: black })
const POSTER_ONLY = heroOf({ backdrop: undefined })

export const PhoneWhite = {
  ...phone,
  render: () => <Inicio television={false} shelf={WHITE} />,
  play: (room: Room) => heroWorks(room, LONG_TITLE),
}
export const PhoneBlack = {
  ...phone,
  render: () => <Inicio television={false} shelf={BLACK} />,
}
export const TVWhite = {
  ...tv,
  render: () => <Inicio television shelf={WHITE} />,
}
export const TVBlack = {
  ...tv,
  render: () => <Inicio television shelf={BLACK} />,
}
export const TVPosterOnly = {
  ...tv,
  render: () => <Inicio television shelf={POSTER_ONLY} />,
}

/** The skeleton over the page it stands for. */
const Opening = ({
  television,
  session = false,
}: {
  television: boolean
  session?: boolean
}) => (
  <>
    <View className="absolute inset-0">
      <PageSkeleton shape="home" tv={television} session={session} />
    </View>
    <View className="opacity-0">
      <Inicio television={television} shelf={session ? SESSION : undefined} />
    </View>
  </>
)

/** The hero, or Sessão de hoje, comes in the box its skeleton had. */
const sameBox =
  (piece: string) =>
  ({ canvasElement }: Room) => {
    const box = (node: Element | null | undefined) => {
      if (!node) throw new Error('No ' + piece + ' or no skeleton')
      const { top, left, width, height } = node.getBoundingClientRect()
      return [top, left, width, height].map(Math.round).join(' ')
    }
    const part = (id: string) =>
      canvasElement.querySelector(`[data-testid="${id}"]`)
    const hero = part(piece)
    const waiting = part(piece.replace('-card', '') + '-skeleton')
    if (box(hero) !== box(waiting))
      throw new Error(
        'The ' + piece + ' moves: ' + box(waiting) + ' to ' + box(hero),
      )
    const shelves = canvasElement.querySelectorAll(
      '[data-testid="shelf-skeleton"]',
    )
    for (const [number, shelf] of shelves.entries()) {
      const film = canvasElement.querySelector(
        `[data-testid^="poster/${number}/"]`,
      )!
      const moved = Math.round(
        film.getBoundingClientRect().top - shelf.getBoundingClientRect().top,
      )
      if (Math.abs(moved) > 6)
        throw new Error('Shelf ' + number + ' moves by ' + moved)
      const step = (cards: ArrayLike<Element>) =>
        Math.round(
          cards[1]!.getBoundingClientRect().left -
            cards[0]!.getBoundingClientRect().left,
        )
      const films = canvasElement.querySelectorAll(
        `[data-testid^="poster/${number}/"]`,
      )
      if (films[1] && step(shelf.children) !== step(films))
        throw new Error(
          `Shelf ${number}: cards every ${step(shelf.children)} wait for ones every ${step(films)}`,
        )
      // Cards from edge to edge, as the shelf will have.
      if (
        shelf.lastElementChild!.getBoundingClientRect().right <
        shelf.getBoundingClientRect().right
      )
        throw new Error('Shelf ' + number + ' ends short of the screen')
    }
  }

export const PhoneOpening = {
  ...phone,
  render: () => <Opening television={false} />,
  play: sameBox('hero'),
}
export const TVOpening = {
  ...tv,
  render: () => <Opening television />,
  play: sameBox('hero'),
}

/** With a Sessão today, its card is what waits (#3419). */
export const PhoneSessionOpening = {
  ...phone,
  render: () => <Opening television={false} session />,
  play: sameBox('session-card'),
}
export const TVSessionOpening = {
  ...tv,
  render: () => <Opening television session />,
  play: sameBox('session-card'),
}

const TRAILED = heroOf({ trailer: 'https://www.youtube.com/watch?v=abcDEF123' })

const until = async (what: string, found: () => boolean) => {
  for (const start = performance.now(); !found();) {
    if (performance.now() - start > 15_000) throw new Error('No ' + what)
    await new Promise(requestAnimationFrame)
  }
}

/** After a still moment the trailer of the card in focus plays over the
 * picture, muted, and the hero has no button (#3421): the card's sheet stops
 * it, the still is back, and the same button plays it again. */
export const TVTrailer = {
  ...tv,
  render: () => <Inicio television shelf={TRAILED} />,
  play: async ({ canvasElement }: Room) => {
    const trailer = () =>
      canvasElement.querySelector<HTMLElement>('[data-testid="trailer"]')
    const card = startsOn(canvasElement)!
    card.focus()
    if (trailer()) throw new Error('The trailer plays with no still moment')
    await until(
      'trailer',
      () => !!trailer()?.checkVisibility({ opacityProperty: true }),
    )
    if (document.activeElement !== card) throw new Error('The focus moved')
    if (trailer()!.ariaLabel !== 'sem som')
      throw new Error('The trailer is not muted')
    if (stopsOf(canvasElement)[0] !== card)
      throw new Error('The hero has a button')
    await holdOk(card)
    if (inSheet('Ligar o som')) throw new Error('The sheet has the sound')
    await until('way to stop it', () => !!inSheet('Parar trailer'))
    inSheet('Parar trailer')!.click()
    await until('still', () => !trailer() && !!inSheet('Ver trailer'))
    inSheet('Ver trailer')!.click()
    await until('trailer again', () => !!trailer())
    if (!inSheet('Parar trailer')) throw new Error('It does not stop again')
  },
}

const trailerIn = (canvas: HTMLElement) =>
  !!canvas.querySelector('[data-testid="trailer"]')

/** No web view for `ms`, doing `step` meanwhile. */
async function noTrailerFor(
  ms: number,
  canvas: HTMLElement,
  step?: () => void,
) {
  const start = performance.now()
  let last = start
  await until('still moment', () => {
    if (trailerIn(canvas)) throw new Error('The web view is there already')
    const now = performance.now()
    if (step && now - last > 100) {
      last = now
      step()
    }
    return now - start > ms
  })
}

/** The first web view of the app holds the TV's screen as it is made (#3481):
 * there is none as Início opens, nor while the remote moves, whatever the
 * hero shows meanwhile. It comes once she rests on the title. */
export const TVTrailerWaits = {
  ...tv,
  render: () => <Inicio television shelf={TRAILED} />,
  play: async ({ canvasElement }: Room) => {
    const card = startsOn(canvasElement)!
    const other = canvasElement.querySelector<HTMLElement>(
      '[data-testid^="poster/1/"]',
    )!
    // The focus is on no card yet.
    await noTrailerFor(1.5 * TRAILER_STILL_MS, canvasElement)
    // Faster than the hero follows, so it keeps the title with the trailer.
    let there = false
    await noTrailerFor(1.5 * TRAILER_STILL_MS, canvasElement, () => {
      there = !there
      ;(there ? card : other).focus()
    })
    card.focus()
    await until('trailer', () => trailerIn(canvasElement))
  },
}

/** Going on to another card ends the trailer too. */
export const TVTrailerLeft = {
  ...tv,
  render: () => <Inicio television shelf={TRAILED} />,
  play: async ({ canvasElement }: Room) => {
    const plays = () => trailerIn(canvasElement)
    startsOn(canvasElement)!.focus()
    await until('trailer', plays)
    canvasElement
      .querySelector<HTMLElement>('[data-testid^="poster/1/"]')!
      .focus()
    await until('hero without it', () => !plays())
  },
}

/** The sheet of a title whose trailer is not on has nothing to stop. */
export const TVNoTrailer = {
  ...tv,
  render: () => <Inicio television />,
  play: async ({ canvasElement }: Room) => {
    await holdOk(startsOn(canvasElement)!)
    if (inSheet('Parar trailer') || inSheet('Ver trailer'))
      throw new Error('The sheet offers a trailer')
  },
}

/** She asked the device for less motion: the still stays, past the moment the
 * trailer would have come. */
export const TVLessMotion = {
  ...tv,
  render: () => <Inicio television shelf={TRAILED} />,
  beforeEach: () => {
    const asked = { ...AccessibilityInfo }
    AccessibilityInfo.isReduceMotionEnabled = async () => true
    return () => {
      Object.assign(AccessibilityInfo, asked)
    }
  },
  play: async ({ canvasElement }: Room) => {
    startsOn(canvasElement)!.focus()
    await noTrailerFor(2 * TRAILER_STILL_MS, canvasElement)
  },
}

/** The phone keeps the still, whatever the title has. */
export const PhoneTrailer = {
  ...phone,
  render: () => <Inicio television={false} shelf={TRAILED} />,
}

const UPCOMING_SHELF: ShelfData = {
  ...SHELF,
  home: {
    shelves: [
      ...SHELF.home!.shelves,
      {
        slug: 'proximos-episodios',
        title: 'Próximos episódios',
        films: [
          {
            ...SHOW,
            watchlist: 'filmes',
            airing: { date: '2026-11-22', season: 2, number: 3, airsAt: null },
          },
          {
            kind: 'show',
            id: 'tt9408201',
            title: 'Luzes do Porto',
            airing: {
              date: '2026-11-23',
              season: 1,
              number: 2,
              airsAt: null,
            },
          },
        ],
      },
    ],
  },
}

function saysNextEpisode({ canvasElement }: Room) {
  const card = canvasElement.querySelector('[data-testid="poster/1/tt9408201"]')
  if (!card?.textContent?.includes('23 nov'))
    throw new Error('The card says ' + card?.textContent)
  if (!card.getAttribute('aria-label')?.includes('T1:E2, 23 nov'))
    throw new Error('Its name is ' + card.getAttribute('aria-label'))
  if (canvasElement.querySelector('[data-testid="poster/1/' + SHOW.id + '"]'))
    throw new Error('The episode in Continue appeared twice')
}

export const PhoneUpcoming = {
  ...phone,
  render: () => <Inicio television={false} shelf={UPCOMING_SHELF} />,
  play: saysNextEpisode,
}

export const TVUpcoming = {
  ...tv,
  render: () => <Inicio television shelf={UPCOMING_SHELF} />,
  play: saysNextEpisode,
}

const LISTED_ONLY = { ...UPCOMING_SHELF, unfinished: [] }

async function leavingRefused(canvas: HTMLElement, site: StateSite) {
  await putAside(canvas, 'Larguei')
  site.answer(true)
  await until('the listed show again', () => !!canvas.querySelector(SERIE))
  await find('[role=button]', TRY_AGAIN)
}

export const PhoneUpcomingUndo = pausing(
  false,
  changesAndBack('Pausado'),
  LISTED_ONLY,
)
export const TVUpcomingUndo = pausing(
  true,
  changesAndBack('Pausado', true),
  LISTED_ONLY,
)
export const PhoneUpcomingRefused = pausing(false, leavingRefused, LISTED_ONLY)
export const TVUpcomingRefused = pausing(true, leavingRefused, LISTED_ONLY)
export const PhoneUpcomingLeft = pausing(
  false,
  changesAndBack('Larguei'),
  LISTED_ONLY,
)
export const TVUpcomingLeft = pausing(
  true,
  changesAndBack('Larguei', true),
  LISTED_ONLY,
)
