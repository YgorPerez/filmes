import black from '../../frontend/src/ui/fixture-posters/black.svg?url'
import white from '../../frontend/src/ui/fixture-posters/white.svg?url'
import { useEffect, useState, type ComponentProps } from 'react'
import type { Href } from 'expo-router'
import * as navigation from './follow-page'
import { useHardwareBack } from './use-exit-hint'
import { screenPath } from './routes'
import { TRY_AGAIN } from './announce'
import { Announcements } from './announcements'
import { useCardMarks, type CardMarks } from './card-marks'
import {
  AccessibilityInfo,
  DeviceEventEmitter,
  Image,
  Text,
  View,
} from 'react-native'
import { Choice } from './access'
import type { Screen, ShelfScreen } from './app-screens'
import { Catalog } from './cinema'
import type { Download, ShelfData } from './client'
import { FailureNotice } from './failure-notice'
import { useArrived } from './follow-page'
import { HomeDownloads } from './home-downloads'
import { CARD_REST_MS, homePlace, type HomeCard } from './home-place'
import type { HomeSession, HomeSessions } from './home-sessions'
import { keptSessions } from './kept-sessions'
import { PhonePage, Routes } from './phone-page'
import { PageSkeleton } from './page-skeleton'
import { SEE_ALL, withoutContinue, withShowState } from './home'
import { newerShelves } from './newer-shelves'
import { REMOVE_CONTINUE } from './remove-continue'
import type { Film } from './screens'
import { cardsWithoutDots, evenCards } from './story-cards'
import { FULL_SHELF } from './story-films'
import { FontScale, ToastAndroid } from './story-react-native'
import { ScreenFrame } from './story-screen'
import { showStateNotice } from './show-state'
import { find, holdOk, inSheet, onTv, pinnedLogo, settles } from './story-press'
import { stateSite, type StateSite } from './story-show-state'
import { hardwareBack } from './story-react-native'
import { framed, framedInBars, phone, tv } from './story-rooms'
import { ANA, FILM, noChoices, SHELF, SHOW } from './story-titles'
import { TRAILER_STILL_MS } from './trailer'
import { ViewingChoices } from './viewing-choices'

// Início on the phone and the TV (#2723, path `/`): her Prateleiras as
// `home-screen.tsx` lays them out. On the phone, the hero over
// Continuar assistindo, O que assistir? and the rows, the tab bar under them;
// on the TV, the rows alone, with the card in focus open at the start of its
// row (#3955), beside the closed menu. On the phone the Notas to settle come first and there are none; its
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
  'dismissInvitation' | 'marks' | 'notice' | 'remove' | 'trailerOf'
> &
  Partial<
    Pick<
      ComponentProps<typeof Catalog>,
      'place' | 'resume' | 'seeAll' | 'select' | 'openStarted'
    >
  >) {
  const [listed, list] = useState(false)
  const [place] = useState(() => {
    const made = homePlace()
    if (left) {
      made.onCard(left)
      made.left()
    }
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

/** The one open card of the TV's page, with its words (#3955). */
function openIn(canvas: HTMLElement) {
  const open = [
    ...canvas.querySelectorAll<HTMLElement>('[data-testid="wide-card"]'),
  ]
  if (open.length !== 1) throw new Error(open.length + ' cards are open')
  return {
    card: open[0]!.closest<HTMLElement>('[data-testid^="poster/"]')!,
    /** What shows in it: its poster and caption stay under it, unseen. */
    shows: open[0]!,
    picture: open[0]!.getBoundingClientRect(),
    words: canvas.querySelector<HTMLElement>('[data-testid="wide-words"]')!,
  }
}

function opened(canvas: HTMLElement, title: string) {
  const says = openIn(canvas).shows.textContent ?? ''
  if (!says.includes(title)) throw new Error('The open card is ' + says)
}

/** The TV's Início (#3955): no hero, and the first card of the page open. The
 * first stop is that card, whole on the page's top, and Up keeps it. */
function opensOnFirstCard({ canvasElement }: Room) {
  const [film] = SHELF.unfinished!
  const card = opensOn(canvasElement, 'poster/0/' + film!.id)
  opened(canvasElement, film!.title!)
  if (canvasElement.querySelector('[data-testid="hero"]'))
    throw new Error('The TV has a hero')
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

export const StartedFromHome = {
  ...tv,
  render: () => <Inicio television openStarted={press} />,
  play: ({ canvasElement }: Room) => {
    const card = opensOn(canvasElement, 'poster/0/' + SHELF.unfinished![0]!.id)
    if (
      card.closest('[data-trap-up="true"]') ||
      !canvasElement.textContent?.includes('Ver todas')
    )
      throw new Error('The remote cannot reach Ver todas above the first card')
  },
}

export const TV = {
  ...tv,
  render: () => <Inicio television />,
  play: opensOnFirstCard,
}

/** A row that opens on a film with its wide picture and its synopsis, a second
 * one on a series, and three more. */
const WIDE: ShelfData = {
  ...SHELF,
  unfinished: [],
  home: {
    shelves: [
      {
        slug: 'para-voce',
        title: 'Para você',
        films: [FILM, ...FULL_SHELF.slice(1)],
      },
      { slug: 'leve', title: 'Leve', films: [SHOW, ...FULL_SHELF.slice(0, 3)] },
      ...SHELF.home!.shelves.slice(2),
    ],
  },
}

/** The open card is 16:9, as tall as the posters beside it, and none of its
 * words is cut across. */
function wholeCard({ canvasElement }: Room) {
  const { card, picture, words } = openIn(canvasElement)
  if (Math.abs(picture.width / picture.height - 16 / 9) > 0.01)
    throw new Error(`The card is ${picture.width} by ${picture.height}`)
  const row = card.dataset.testid!.split('/')[1]
  const beside = [
    ...canvasElement.querySelectorAll<HTMLElement>(
      `[data-testid^="poster/${row}/"]`,
    ),
  ].find((other) => other !== card)
  if (beside) {
    const poster =
      beside.firstElementChild!.firstElementChild!.firstElementChild!
    const { top, height } = poster.getBoundingClientRect()
    if (
      Math.abs(top - picture.top) > 1 ||
      Math.abs(height - picture.height) > 1
    )
      throw new Error(`A poster is ${height} tall beside ${picture.height}`)
  }
  const { bottom } = words.getBoundingClientRect()
  for (const text of words.children)
    if (text.getBoundingClientRect().bottom > bottom + 1)
      throw new Error('Cut: ' + text.textContent)
  for (const text of card.querySelectorAll('*'))
    if (!text.childElementCount && text.textContent) {
      const { top } = text.getBoundingClientRect()
      if (top < picture.top) throw new Error('Cut: ' + text.textContent)
    }
  // "pra você" goes to a line of its own in a larger font.
  for (const text of canvasElement.querySelectorAll('.overflow-hidden > *')) {
    const { left } = text.getBoundingClientRect()
    if (left < text.parentElement!.getBoundingClientRect().left)
      throw new Error('Cut: ' + text.textContent)
  }
}

/** The title in the picture, its facts and its synopsis right below, and the
 * start of the next row in sight (#3955). */
export const TVOpenCard = {
  ...tv,
  render: () => <Inicio television shelf={WIDE} />,
  play: (room: Room) => {
    wholeCard(room)
    opened(room.canvasElement, FILM.title)
    const { picture, words } = openIn(room.canvasElement)
    const facts = FILM.secondTitle + '2012 · 1h44 · IMDb 7,6'
    if (!words.textContent!.startsWith(facts))
      throw new Error('The words are ' + words.textContent)
    if (!words.textContent!.includes(FILM.synopsis!))
      throw new Error('No synopsis')
    if (words.getBoundingClientRect().top - picture.bottom > 12)
      throw new Error('The words are far from the card')
    const next = room.canvasElement
      .querySelector('[data-testid^="poster/1/"]')!
      .getBoundingClientRect()
    if (innerHeight - next.top < 48)
      throw new Error('The next row starts at ' + next.top)
  },
}

/** The system's font at 130% and at its largest: no word is cut. */
const largeWide = (scale: number) => ({
  ...tv,
  render: () => (
    <FontScale value={scale}>
      <Inicio television shelf={WIDE} />
    </FontScale>
  ),
  play: wholeCard,
})
export const TVOpenCardLarge = largeWide(1.3)
export const TVOpenCardLargest = largeWide(2)

/** The open card of a group's home, or of one alone, with its one badge
 * (#3960, #3961): in sight inside the card, clear of the title, and in the label the
 * screen reader says. */
const badged = (
  badge: NonNullable<Film['badge']>,
  { scale = 1, ...film }: Partial<Film> & { scale?: number } = {},
) => ({
  ...tv,
  render: () => (
    <FontScale value={scale}>
      <Inicio
        television
        shelf={{
          ...WIDE,
          home: {
            shelves: [
              {
                slug: 'para-voce',
                title: 'Para você',
                films: [{ ...FILM, ...film, badge }, ...FULL_SHELF.slice(1)],
              },
            ],
          },
        }}
      />
    </FontScale>
  ),
  play: (room: Room) => {
    wholeCard(room)
    const { card, picture } = openIn(room.canvasElement)
    const seals = card.querySelectorAll('[data-testid="card-badge"]')
    if (seals.length !== 1) throw new Error(seals.length + ' badges')
    if (seals[0]!.textContent !== badge.text)
      throw new Error('The badge says ' + seals[0]!.textContent)
    const seal = seals[0]!.firstElementChild!.getBoundingClientRect()
    if (seal.top < picture.top || seal.right > picture.right)
      throw new Error('The badge leaves the card')
    if (!film.backdrop && 'backdrop' in film) {
      const poster = card.querySelector('[data-testid="wide-picture"]')!
      if (seal.right > poster.getBoundingClientRect().left)
        throw new Error('The badge is over the poster')
    }
    for (const text of card.querySelectorAll('[role="presentation"]'))
      if (text.getBoundingClientRect().top < seal.bottom)
        throw new Error('The badge is over the title')
    if (!card.getAttribute('aria-label')!.endsWith(', ' + badge.text))
      throw new Error('The label is ' + card.getAttribute('aria-label'))
  },
})
const SUITS = { kind: 'group', text: 'Combina com Ana e Teo' } as const
export const TVSuits = badged(SUITS)
export const TVSuitsMany = badged(
  { kind: 'group', text: 'Combina com Maria Eduarda, Teo, Iara e Bartolomeu' },
  { backdrop: null },
)
export const TVSuitsLargest = badged(SUITS, {
  scale: 2,
  title: FULL_SHELF[1]!.title,
})
export const TVAward = badged({ kind: 'award', text: 'Palma de Ouro' })
export const TVNextEpisode = badged({
  kind: 'episodes',
  text: 'Próximo episódio: sex, 27 nov',
})

/** Right and Left bring each title of the row to one spot, the last too, and
 * Down brings the next row there; a row keeps the card she left it on, and the
 * remote comes back to it (#3955). */
export const TVFixedSpot = {
  ...tv,
  render: () => <Inicio television shelf={WIDE} />,
  play: async ({ canvasElement }: Room) => {
    const [first, second] = WIDE.home!.shelves
    const cardOf = (row: number, id: string) =>
      canvasElement.querySelector<HTMLElement>(
        `[data-testid="poster/${row}/${id}"]`,
      )!
    const at = () => {
      const { card, picture } = openIn(canvasElement)
      return [
        card.dataset.testid,
        Math.round(picture.left),
        Math.round(picture.top),
      ].join(' ')
    }
    const { card: opens, picture } = openIn(canvasElement)
    const { top } = opens.getBoundingClientRect()
    const spot = ` ${Math.round(picture.left)} ${Math.round(picture.top)}`
    const go = async (row: number, id: string) => {
      const card = cardOf(row, id)
      card.focus({ preventScroll: true })
      // Android scrolls to the row by itself (`scrollSnapAlign`, #3957).
      const page = scrollerOf(card, true)
      page.scrollTop += card.getBoundingClientRect().top - top
      await comes(
        `${card.dataset.testid} is not in the spot${spot}: `,
        () =>
          !!canvasElement.querySelector('[data-testid="wide-card"]') &&
          at() === card.dataset.testid + spot,
      )
      const guide = card.closest<HTMLElement>('[data-goes-to]')
      if (guide?.dataset.goesTo !== card.dataset.testid)
        throw new Error('The row goes back to ' + guide?.dataset.goesTo)
    }
    const ids = first!.films.map(({ id }) => id)
    for (const id of [...ids, ...ids.slice(0, -1).reverse()]) await go(0, id)
    await go(0, ids[2]!)
    const next = cardOf(1, second!.films[0]!.id)
    if (
      next.closest<HTMLElement>('[data-goes-to]')?.dataset.goesTo !==
      next.dataset.testid
    )
      throw new Error('Down does not come to the start of the next row')
    await go(1, second!.films[1]!.id)
    await go(0, ids[2]!)
  },
}

/** The last row comes to the spot too. */
export const TVLastRow = {
  ...tv,
  render: () => <Inicio television shelf={MANY} />,
  play: async ({ canvasElement }: Room) => {
    await comes('No open card', () =>
      canvasElement.querySelector('[data-testid="wide-card"]'),
    )
    const { top } = openIn(canvasElement).picture
    scrollerOf(cardAt(canvasElement, 0, 0)!, true).scrollTop = 1e6
    await comes('No last row', () => cardAt(canvasElement, 13, 0))
    cardAt(canvasElement, 13, 0)!.focus({ preventScroll: true })
    await comes('The last row is not at the top', () => {
      const { card, picture } = openIn(canvasElement)
      return (
        card.dataset.testid === 'poster/13/tt13-0' &&
        Math.abs(picture.top - top) < 1
      )
    })
  },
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

/** Left from Ver todos, which a held Right brought to the spot: the last title
 * comes back there. It was still the open one, and the row stayed (#5024). */
export const TVLeftFromAll = {
  ...tv,
  render: () => <ShowsThatOpen television />,
  play: async ({ canvasElement }: Room) => {
    const all = canvasElement.querySelector<HTMLElement>(
      `[data-testid="poster/1/${SEE_ALL.id}"]`,
    )!
    const last = [
      ...canvasElement.querySelectorAll<HTMLElement>(
        '[data-testid^="poster/1/"]',
      ),
    ].at(-2)!
    const left = () => Math.round(last.getBoundingClientRect().left)
    // A step sooner than this is of an arrow held.
    const rest = () =>
      new Promise((rested) => setTimeout(rested, CARD_REST_MS + 50))
    await rest()
    last.focus({ preventScroll: true })
    await comes(
      'The last title did not open',
      () =>
        canvasElement.querySelector('[data-testid="wide-card"]') &&
        openIn(canvasElement).card === last,
    )
    const row = scrollerOf(last, false)
    const spot = Math.round(row.getBoundingClientRect().left)
    await comes('The last title is not in the spot', () => left() === spot)
    await rest()
    all.focus({ preventScroll: true })
    row.scrollLeft += all.getBoundingClientRect().left - spot
    await comes('Ver todos is not in the spot', () => left() < spot)
    await rest()
    last.focus({ preventScroll: true })
    await comes('The last title did not come back', () => left() === spot)
  },
}

const LEFT = {
  id: SHELF.home!.shelves[2]!.films[1]!.id,
  row: 'da-sua-lista',
  number: 3,
  index: 1,
}

/** Back from a title's page: the card she left, open. */
export const TVBack = {
  ...tv,
  render: () => <Inicio television left={LEFT} />,
  play: async ({ canvasElement }: Room) => {
    opensOn(canvasElement, 'poster/3/' + LEFT.id)
    const { title } = SHELF.home!.shelves[2]!.films[1]!
    opened(canvasElement, title)
    // The focus comes before the page has a layout: Android would bring the
    // page to its top for it (#3963).
    const card = canvasElement.querySelector<HTMLElement>(
      `[data-testid="poster/3/${LEFT.id}"]`,
    )!
    const { dataset } = scrollerOf(card, true)
    if (dataset.bringsFocus !== 'false')
      throw new Error('The page moves as the focus lands')
    card.focus()
    await until('page after her', () => dataset.bringsFocus === 'true')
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

const scene =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="780" height="439"><rect width="780" height="439" fill="#7a5230"/><rect y="300" width="780" height="139" fill="#3d2817"/><rect x="430" y="130" width="230" height="200" rx="110" fill="#1c120a"/><circle cx="545" cy="270" r="60" fill="#e8893b"/></svg>',
  )

/** Continuar assistindo alone with its series, on her Episódio. */
const resuming = (picture: string | undefined): ShelfData => ({
  ...SHELF,
  unfinished: [
    {
      ...SHELF.unfinished!.at(-1)!,
      backdrop: FILM.backdrop,
      ...(picture && { scene: picture }),
    },
    SHELF.unfinished![0]!,
  ],
})

/** The open card of her series shows `picture` and says her Episódio and the
 * time left, and the film after it its own time left (#3962). */
const resumes =
  (picture: string) =>
  async ({ canvasElement }: Room) => {
    const shown = () =>
      canvasElement.querySelector('[data-testid="wide-picture"]')
    const has = () => {
      const piece = shown()
      const image = piece?.matches('img') ? piece : piece?.querySelector('img')
      return image?.getAttribute('src') === picture
    }
    await until('picture', has)
    const says = (title: string, start: string) => {
      const { words } = openIn(canvasElement)
      return (
        words.children[0]?.textContent === title &&
        words.children[1]?.textContent?.startsWith(start)
      )
    }
    if (!says(SHOW.title, 'T2:E4 Fim de estação · faltam 19min'))
      throw new Error('It says ' + openIn(canvasElement).words.textContent)
    wholeCard({ canvasElement })
    const { card } = openIn(canvasElement)
    if (!card.getAttribute('aria-label')!.endsWith(', faltam 19min'))
      throw new Error('It is called ' + card.getAttribute('aria-label'))
    const film = SHELF.unfinished![0]!
    canvasElement
      .querySelector<HTMLElement>(`[data-testid="poster/0/${film.id}"]`)!
      .focus()
    await until(
      'time left of the film',
      () => !!says(film.title, 'faltam 56min · 2019'),
    )
  }

export const TVScene = {
  ...tv,
  render: () => <Inicio television shelf={resuming(scene)} />,
  play: resumes(scene),
}

/** TMDB has no picture of the Episódio, or it does not come: the title's. */
export const TVNoScene = {
  ...tv,
  render: () => <Inicio television shelf={resuming(undefined)} />,
  play: resumes(FILM.backdrop!),
}
export const TVSceneBroken = {
  ...tv,
  render: () => (
    <Inicio television shelf={resuming('data:image/png;base64,AA')} />
  ),
  play: resumes(FILM.backdrop!),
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
    'Continuar assistindo',
    ...(document.querySelector('[data-testid="menu"]')
      ? []
      : ['O que vai ser hoje?']),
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
  else {
    // The row slides to the card as it opens, and a scroll ends the press.
    let left: number | undefined
    await until('the série open and still', () => {
      const was = left
      left = card()!.getBoundingClientRect().left
      return left === was && openIn(canvas).card === card()
    })
    await holdOk(card()!)
  }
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
  render: () => <Inicio television shelf={{ ...NO_PICTURE, unfinished: [] }} />,
  play: wholeCard,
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
      const card = canvasElement.querySelector<HTMLElement>(
        '[data-testid^="poster/0/"]',
      )!
      if (!card.ariaLabel?.includes(LONG_TITLE + ' (2019), ' + OTHER_NAME))
        throw new Error('Missing the pair on ' + card.ariaLabel)
      card.focus()
      await settles(() => {
        if (
          document.activeElement !== card ||
          card.getBoundingClientRect().bottom > innerHeight
        )
          throw new Error('The whole card must stay in focus')
        const { card: open, words } = openIn(canvasElement)
        if (open !== card || !card.textContent?.includes(LONG_TITLE))
          throw new Error('The open card is ' + open.textContent)
        if (
          words.firstElementChild?.textContent !==
          LONG_TITLE + ' · ' + OTHER_NAME
        )
          throw new Error('No second name under the card')
        if (words.scrollHeight > words.clientHeight)
          throw new Error('The words leave their room')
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
    // The first shelf has its open card.
    cardsWithoutDots(canvasElement, '[data-testid^="poster/1/"]'),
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

/** While the router queues the title, the outgoing shelf stays as it was.
 * A fresh answer belongs on the way back, at the same scroll (#4871). */
function ShelfReturn() {
  const [picked, pick] = useState<Film>()
  const [opened, open] = useState(false)
  const [fresh, refresh] = useState(false)
  const asked = picked ?? MANY
  const target = picked ? '/filme/' + picked.id : '/'
  const path = opened ? target : '/'
  const screen = useArrived(asked, Object.is, target, path, false)
  return (
    <Routes
      value={{
        path,
        screen,
        owner: 'test',
        nobody: false,
        inShell: true,
        transient: undefined,
        chrome: { tabs: null, offline: undefined },
        leaving: screen !== asked,
        framed: () => (
          <Inicio
            television={false}
            shelf={MANY}
            notice={<Text>{fresh ? 'Atualizado' : 'Anterior'}</Text>}
            select={(film) => {
              pick(film)
              refresh(true)
            }}
          />
        ),
      }}
    >
      {picked && !opened && (
        <Text testID="cancel" onPress={() => pick(undefined)}>
          Voltar
        </Text>
      )}
      {picked && (
        <Text
          testID="route"
          onPress={() => {
            if (opened) pick(undefined)
            open(!opened)
          }}
        >
          {opened ? picked.title : 'Abrir'}
        </Text>
      )}
      <View style={{ flex: 1, display: opened ? 'none' : 'flex' }}>
        <PhonePage path="/" />
      </View>
    </Routes>
  )
}

export const PhoneShelfReturn = {
  ...phone,
  render: () => <ShelfReturn />,
  play: async ({ canvasElement: root }: Room) => {
    const card = () => cardAt(root, 1, 2)
    await comes('Missing shelf', card)
    const page = scrollerOf(card()!, true)
    const row = scrollerOf(card()!, false)
    page.scrollTop = 340
    row.scrollLeft = 220
    const route = () => root.querySelector<HTMLElement>('[data-testid="route"]')
    card()!.click()
    await comes('No title requested', route)
    if (!root.textContent?.includes('Anterior'))
      throw Error('The outgoing shelf changed before the title opened')
    route()!.click()
    const title = MANY.home!.shelves[1]!.films[2]!.title
    await comes('Wrong title', () => route()?.textContent === title)
    route()!.click()
    await comes(
      'Stale shelf',
      () => !route() && root.textContent?.includes('Atualizado'),
    )
    if (
      scrollerOf(card()!, true).scrollTop !== 340 ||
      scrollerOf(card()!, false).scrollLeft !== 220
    )
      throw Error('Back lost the shelf position')
  },
}

export const PhoneShelfCancel = {
  ...phone,
  render: () => <ShelfReturn />,
  play: async ({ canvasElement: root }: Room) => {
    const cancel = () =>
      root.querySelector<HTMLElement>('[data-testid="cancel"]')
    await comes('Missing shelf', () => cardAt(root, 1, 2))
    cardAt(root, 1, 2)!.click()
    await comes('No pending title', cancel)
    cancel()!.click()
    await comes(
      'Back before arrival left the shelf frozen',
      () => !cancel() && root.textContent?.includes('Atualizado'),
    )
  },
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

/** The longest shelf Início draws whole at rest (#4277), over a short one. */
const LONGEST: ShelfData = {
  ...MANY,
  home: {
    shelves: MANY.home!.shelves.slice(0, 2).map((shelf, row) => ({
      ...shelf,
      films: Array.from({ length: row ? 12 : 24 }, (_, index) => ({
        ...FULL_SHELF[index % FULL_SHELF.length]!,
        title: `Filme ${index + 1}`,
        id: `tt${row}-${index}`,
      })),
    })),
  },
}

/** Says which title a press opened. */
function LongShelf() {
  const [did, say] = useState('')
  return (
    <>
      <Inicio
        television
        shelf={LONGEST}
        select={({ title }) => say('Abre ' + title)}
      />
      <Text testID="did" className="absolute opacity-0">
        {did}
      </Text>
    </>
  )
}

/** Along a long shelf the card an arrow goes to is always there (#4408): one
 * by one to both ends, turning around on the way, in a run with a stop, back
 * from the menu and under OK. */
export const TVLongShelf = {
  ...tv,
  render: () => <LongShelf />,
  play: async ({ canvasElement }: Room) => {
    await comes('No open card', () =>
      canvasElement.querySelector('[data-testid="wide-card"]'),
    )
    const last = LONGEST.home!.shelves[0]!.films.length - 1
    const spot = Math.round(openIn(canvasElement).picture.left)
    /** One arrow: the card has to be there already, as Android looks for it
     * the moment she presses. */
    const step = (index: number) => {
      const card = cardAt(canvasElement, 0, index)
      if (!card) throw new Error(`Card ${index} is not there for the arrow`)
      card.focus({ preventScroll: true })
    }
    const stops = (index: number) =>
      comes(
        `Card ${index} is not open in the spot`,
        () =>
          canvasElement.querySelector('[data-testid="wide-card"]') &&
          openIn(canvasElement).card === cardAt(canvasElement, 0, index) &&
          Math.round(openIn(canvasElement).picture.left) === spot,
      )
    let at = 0
    const walk = async (to: number, each: boolean) => {
      while (at !== to) {
        at += Math.sign(to - at)
        step(at)
        if (each) await stops(at)
        else await new Promise(requestAnimationFrame)
      }
      await stops(at)
    }
    // Every place a window of cards may end at, both ways.
    await walk(last, true)
    await walk(0, true)
    // Turning around on the way, and a run that ends on a stop.
    for (const to of [9, 6, 14, 11, last, last - 6, last]) await walk(to, false)
    await walk(12, false)
    const guide = cardAt(canvasElement, 0, at)!.closest<HTMLElement>(
      '[data-goes-to]',
    )
    canvasElement
      .querySelector<HTMLElement>('[data-testid="menu/you"]')!
      .focus()
    if (guide?.dataset.goesTo !== `poster/0/tt0-${at}`)
      throw new Error('The menu goes back to ' + guide?.dataset.goesTo)
    step(at)
    await stops(at)
    cardAt(canvasElement, 0, at)!.click()
    await comes(
      'OK did not open the title',
      () =>
        canvasElement.querySelector('[data-testid="did"]')?.textContent ===
        `Abre Filme ${at + 1}`,
    )
    await walk(0, false)
  },
}

const pictureAt = (index: number) => `${white}#${index}`

/** The pictures of the titles beside the open card are on their way before she
 * steps to them (#4275), each asked for once. */
export const TVFetchesAhead = {
  ...tv,
  render: () => (
    <Inicio
      television
      shelf={{
        ...MANY,
        home: {
          shelves: MANY.home!.shelves.map((row) => ({
            ...row,
            films: row.films.map((film, index) => ({
              ...film,
              backdrop: pictureAt(index),
            })),
          })),
        },
      }}
    />
  ),
  play: async ({ canvasElement }: Room) => {
    const fetch = Image.prefetch
    const asked: string[] = []
    Object.assign(Image, {
      prefetch: (picture: string) => {
        asked.push(picture)
        return Promise.resolve(true)
      },
    })
    try {
      await comes('No card', () => cardAt(canvasElement, 0, 8))
      cardAt(canvasElement, 0, 6)!.focus()
      await comes('Nothing on its way', () => asked.length >= 3)
      cardAt(canvasElement, 0, 7)!.focus()
      await comes('The next one is not', () => asked.includes(pictureAt(9)))
    } finally {
      Object.assign(Image, { prefetch: fetch })
    }
    for (const index of [5, 7, 8, 9])
      if (asked.filter((picture) => picture === pictureAt(index)).length !== 1)
        throw new Error(`Title ${index} was not asked for once`)
  },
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
/** No wide picture: the poster whole in a card of the same size (#3955). */
export const TVPosterOnly = {
  ...tv,
  render: () => <Inicio television shelf={POSTER_ONLY} />,
  play: (room: Room) => {
    wholeCard(room)
    const { picture } = openIn(room.canvasElement)
    const poster = room.canvasElement
      .querySelector('[data-testid="wide-picture"]')!
      .getBoundingClientRect()
    if (poster.top < picture.top || poster.bottom > picture.bottom)
      throw new Error('The poster is cut')
  },
}

const drawn = (width: number, height: number) =>
  'data:image/svg+xml,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 500 160"><text x="250" y="70" fill="#f4d58d" font-family="Georgia, serif" font-size="64" text-anchor="middle">O FAROL</text><text x="250" y="140" fill="#f4d58d" font-family="Georgia, serif" font-size="56" text-anchor="middle">DE AREIA</text></svg>`,
  )

const cardWith = (film: Partial<Film>) => ({
  ...tv,
  render: () => <Inicio television shelf={heroOf(film)} />,
})

/** The film's logo in the typed title's place, whole in the card, which a
 * screen reader hears by its title (#3959). */
const showsLogo = async (room: Room) => {
  const logo = () =>
    room.canvasElement.querySelector('[data-testid="film-logo"]')
  await until('logo', () => !!logo())
  const { card, shows, picture } = openIn(room.canvasElement)
  const { top, bottom, left, right } = logo()!.getBoundingClientRect()
  if (top < picture.top || bottom > picture.bottom || right > picture.right)
    throw new Error('The logo is cut')
  const poster = room.canvasElement.querySelector(
    '[data-testid="wide-picture"]',
  )
  const alone = poster!.getBoundingClientRect()
  if (alone.left > left && right > alone.left)
    throw new Error('The logo runs over the poster')
  if (shows.textContent?.includes(FILM.title))
    throw new Error('The typed title is still there')
  if (!card.getAttribute('aria-label')?.startsWith(FILM.title))
    throw new Error('The card has no name')
}
const LOGO = { title: FILM.title, logo: drawn(500, 160) }
export const TVLogo = { ...cardWith(LOGO), play: showsLogo }
export const TVLogoOverWhite = {
  ...cardWith({ ...LOGO, backdrop: white }),
  play: showsLogo,
}
export const TVLogoPosterOnly = {
  ...cardWith({ ...LOGO, backdrop: undefined }),
  play: showsLogo,
}

/** Until the logo is read, and without one that reads, the title is typed. */
const typed = async (room: Room) => {
  // The card's own title, as its picture arrives.
  await until('picture', () =>
    Boolean(room.canvasElement.querySelector('[data-testid="wide-picture"]')),
  )
  opened(room.canvasElement, FILM.title)
  if (room.canvasElement.querySelector('[data-testid="film-logo"]'))
    throw new Error('A logo took the place of the title')
}
export const TVLogoLate = {
  ...cardWith({ ...LOGO, logo: 'late' }),
  play: typed,
}
export const TVLogoUnread = {
  ...cardWith({ ...LOGO, logo: 'unread' }),
  play: typed,
}
export const TVLogoBroken = {
  ...cardWith({ ...LOGO, logo: 'data:image/png;base64,AA' }),
  play: typed,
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

/** The hero, the TV's open card or Sessão de hoje comes in the box its skeleton had. */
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
  play: sameBox('wide-card'),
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

/** A step along a row leaves nothing of its movement behind (#3957): every card
 * in its place, and only the new title in the open one. The stories' `Animated`
 * is at its end at once. */
export const TVSettles = {
  ...tv,
  render: () => <Inicio television shelf={WIDE} />,
  play: async ({ canvasElement }: Room) => {
    const cards = [
      ...canvasElement.querySelectorAll<HTMLElement>(
        '[data-testid^="poster/0/"]',
      ),
    ]
    const [first, second] = WIDE.home!.shelves[0]!.films
    cards[0]!.focus()
    cards[1]!.focus()
    await until(
      'end',
      () =>
        !!canvasElement
          .querySelector('[data-testid="wide-card"]')
          ?.textContent?.includes(second!.title) &&
        !canvasElement.querySelector('[data-testid="under"]'),
    )
    opened(canvasElement, second!.title)
    const { card, words } = openIn(canvasElement)
    if ((card.textContent + words.textContent!).includes(first!.title))
      throw new Error('The title before is still there')
    for (const at of cards) {
      const { opacity, transform } = getComputedStyle(at.parentElement!)
      if (opacity !== '1' || new DOMMatrix(transform).m41)
        throw new Error(at.dataset.testid + ' is out of place')
    }
  },
}

/** A card that opens and closes keeps its poster and its caption: to draw them
 * again slowed each arrow on the Fire TV (#4410). Open, they do not show. */
export const TVKeepsPosters = {
  ...tv,
  render: () => <Inicio television shelf={WIDE} />,
  play: async ({ canvasElement }: Room) => {
    await comes('No open card', () =>
      canvasElement.querySelector('[data-testid="wide-card"]'),
    )
    const { films } = WIDE.home!.shelves[0]!
    const [first, second] = films.map(({ id }) =>
      canvasElement.querySelector<HTMLElement>(
        `[data-testid="poster/0/${id}"]`,
      ),
    )
    const { title } = films[1]!
    const caption = () =>
      [...second!.querySelectorAll('*')].find(
        (piece) =>
          !piece.closest('[data-testid="wide-card"]') &&
          !piece.children.length &&
          piece.textContent === title,
      )
    const drawn = caption()
    if (!drawn?.checkVisibility({ opacityProperty: true }))
      throw new Error('The closed card has no caption')
    second!.focus({ preventScroll: true })
    await comes(
      'The second card is not open',
      () =>
        canvasElement.querySelector('[data-testid="wide-card"]') &&
        openIn(canvasElement).card === second,
    )
    if (caption() !== drawn) throw new Error('It opened without its poster')
    if (drawn.checkVisibility({ opacityProperty: true }))
      throw new Error('The caption shows in the open card')
    first!.focus({ preventScroll: true })
    await comes(
      'The first card is not open',
      () =>
        canvasElement.querySelector('[data-testid="wide-card"]') &&
        openIn(canvasElement).card === first,
    )
    if (caption() !== drawn) throw new Error('It drew its poster again')
    if (!drawn.checkVisibility({ opacityProperty: true }))
      throw new Error('The closed card does not show')
  },
}

const trailerIn = (canvas: HTMLElement) =>
  canvas.querySelector<HTMLElement>('[data-testid="trailer"]')

const inSight = (piece?: HTMLElement | null) =>
  !!piece?.checkVisibility({ opacityProperty: true })

/** After a still moment the trailer of the card in focus plays in the card,
 * muted, with the title over it (#3956). The card's sheet stops it, the still
 * is back, and the same button plays it again. */
export const TVTrailer = {
  ...tv,
  render: () => <Inicio television shelf={TRAILED} />,
  play: async ({ canvasElement }: Room) => {
    const trailer = () => trailerIn(canvasElement)
    const card = startsOn(canvasElement)!
    card.focus()
    if (trailer()) throw new Error('The trailer plays with no still moment')
    await until('trailer', () => inSight(trailer()))
    if (document.activeElement !== card) throw new Error('The focus moved')
    if (trailer()!.ariaLabel !== 'sem som')
      throw new Error('The trailer is not muted')
    const { picture, shows } = openIn(canvasElement)
    const box = trailer()!.getBoundingClientRect()
    for (const side of ['top', 'left', 'width', 'height'] as const)
      if (Math.abs(box[side] - picture[side]) > 1)
        throw new Error(`The ${side} of the trailer is ${box[side]}`)
    const { title } = TRAILED.home!.shelves[0]!.films[0]!
    const words = [...shows.querySelectorAll('*')].find(
      (piece) => !piece.childElementCount && piece.textContent === title,
    )!
    if (
      !(
        trailer()!.compareDocumentPosition(words) &
        Node.DOCUMENT_POSITION_FOLLOWING
      )
    )
      throw new Error('The trailer covers the title')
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
 * there is none as Início opens, nor while the remote moves. It comes once she
 * rests on the title. */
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
    let there = false
    await noTrailerFor(1.5 * TRAILER_STILL_MS, canvasElement, () => {
      there = !there
      ;(there ? card : other).focus()
    })
    card.focus()
    await until('trailer', () => !!trailerIn(canvasElement))
  },
}

/** Another card, the menu and the player each end the trailer (#3956). */
export const TVTrailerLeft = {
  ...tv,
  render: () => <Inicio television shelf={TRAILED} />,
  play: async ({ canvasElement }: Room) => {
    const card = startsOn(canvasElement)!
    const plays = async () => {
      card.focus()
      await until('trailer', () => !!trailerIn(canvasElement))
    }
    const ends = (where: string) =>
      until('card without it ' + where, () => !trailerIn(canvasElement))
    await plays()
    canvasElement
      .querySelector<HTMLElement>('[data-testid^="poster/1/"]')!
      .focus()
    await ends('on another card')
    await plays()
    // As the TV tells it (FinderHost.kt).
    card.blur()
    DeviceEventEmitter.emit('FinderFocus', 'menu/today')
    await ends('in the menu')
    await plays()
    await holdOk(card)
    inSheet('Assistir')!.click()
    await ends('under the player')
  },
}

/** So does what is no card, as the button of Sessão de hoje and those of the
 * last Sessão (#3963). */
export const TVTrailerSession = {
  ...tv,
  render: () => <Inicio television shelf={TRAILED} sessions={TONIGHT} />,
  play: async ({ canvasElement }: Room) => {
    const card = canvasElement.querySelector<HTMLElement>(
      '[data-testid^="poster/0/"]',
    )!
    for (const name of ['Voltar para a Sessão', 'Ver']) {
      card.focus()
      await until('trailer', () => !!trailerIn(canvasElement))
      const button = stopsOf(canvasElement).find(
        ({ textContent }) => textContent === name,
      )!
      button.focus()
      await until('card without it on ' + name, () => !trailerIn(canvasElement))
    }
  },
}

/** What the page asked the trailer of, in order. */
const askedFor: string[] = []

/** A title that came with no trailer has it asked for once she rests on its
 * card (#4004): once, never for a card she passes, and never on another. */
export const TVTrailerAsked = {
  ...tv,
  render: () => (
    <Inicio
      television
      trailerOf={async (film) => {
        askedFor.push(film)
        return 'https://www.youtube.com/watch?v=abcDEF123'
      }}
    />
  ),
  play: async ({ canvasElement }: Room) => {
    askedFor.length = 0
    const card = startsOn(canvasElement)!
    const other = canvasElement.querySelector<HTMLElement>(
      '[data-testid^="poster/1/"]',
    )!
    let there = false
    await noTrailerFor(1.5 * TRAILER_STILL_MS, canvasElement, () => {
      there = !there
      ;(there ? card : other).focus()
    })
    if (askedFor.length) throw new Error('It asked for a card she passed')
    card.focus()
    const id = card.dataset.testid!.split('/').at(-1)
    const start = performance.now()
    await until('trailer', () => !!trailerIn(canvasElement))
    // It does not wait for another still moment once the answer is here.
    if (performance.now() - start > 1.8 * TRAILER_STILL_MS)
      throw new Error('The trailer waited twice')
    if (askedFor.join() !== id) throw new Error('It asked for ' + askedFor)
    other.focus()
    await until('card without it', () => !trailerIn(canvasElement))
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

/** The sheet of a title with no trailer has nothing to stop. */
export const TVNoTrailer = {
  ...tv,
  render: () => <Inicio television />,
  play: async ({ canvasElement }: Room) => {
    await holdOk(startsOn(canvasElement)!)
    if (inSheet('Parar trailer') || inSheet('Ver trailer'))
      throw new Error('The sheet offers a trailer')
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

function QueuedTitle() {
  const [asked, ask] = useState<Screen>({ ...HOME, shelf: MANY })
  const [path, arrive] = useState('/')
  const [queue, update] = useState<string[]>([])
  const target = screenPath(asked, false)
  const screen = navigation.useArrived(asked, Object.is, target, path, false)
  const enqueue = (to: Href) => {
    if (typeof to !== 'string') throw Error('Expected a path')
    update((before) => [...before, to])
  }
  const tab = ({ payload }: { payload: { index: number } }) =>
    payload.index === 0 ? '/' : '/explorar'
  navigation.useFollowPage({
    navigating: queue.length > 0,
    path: target,
    pathname: path,
    television: false,
    router: { push: enqueue, dismissTo: enqueue, replace: enqueue },
    container: {
      getRootState: () => ({ type: 'tab', routes: [{ name: 'index' }] }),
      dispatch: (action: Parameters<typeof tab>[0]) => enqueue(tab(action)),
      dispatchSync: (action: Parameters<typeof tab>[0]) => arrive(tab(action)),
    } as unknown as Parameters<typeof navigation.useFollowPage>[0]['container'],
  })
  const { atHome } = useHardwareBack({
    screen,
    next: asked,
    setScreen: ask,
    back: (): boolean => atHome(),
    television: false,
    hasShell: true,
  })
  return (
    <>
      <Text
        testID="explore"
        onPress={() => ask({ ...HOME, search: { query: '' } })}
      >
        Explorar
      </Text>
      <Text
        testID="profile"
        onPress={() => ask({ ...HOME, chooser: { ...ANA, person: 'teo' } })}
      >
        Trocar perfil
      </Text>
      <Text testID="owner">
        {screen.kind === 'shelf' && screen.chooser.person}
      </Text>
      <Text testID="destination">{target}</Text>
      <Text testID="visible">{screenPath(screen, false)}</Text>
      <Text testID="location">{path}</Text>
      {queue.length > 0 && (
        <Text
          testID="deliver"
          onPress={() => {
            for (const to of queue) arrive(to)
            update([])
          }}
        >
          Avançar
        </Text>
      )}
      <Inicio
        television={false}
        shelf={MANY}
        select={(film) => ask({ ...HOME, shelf: MANY, film })}
      />
    </>
  )
}

export const PhoneBackBeforeTitle = {
  ...phone,
  render: () => <QueuedTitle />,
  play: async ({ canvasElement: root }: Room) => {
    const card = () => cardAt(root, 1, 2)
    const read = (id: string) =>
      root.querySelector<HTMLElement>(`[data-testid="${id}"]`)
    await comes('Missing shelf', card)
    scrollerOf(card()!, true).scrollTop = 340
    scrollerOf(card()!, false).scrollLeft = 220
    card()!.click()
    await comes(
      'No queued title',
      () =>
        read('deliver') && read('destination')?.textContent === '/filme/tt1-2',
    )
    const show = ToastAndroid.show
    const hints: string[] = []
    ToastAndroid.show = (message?: string) => {
      if (message) hints.push(message)
      return undefined
    }
    try {
      if (!hardwareBack()) throw Error('Back left the app')
      await comes(
        'Back left a title pending',
        () => read('destination')?.textContent === '/',
      )
      read('deliver')!.click()
      await comes('The queue never drained', () => !read('deliver'))
      if (
        read('location')?.textContent !== '/' ||
        read('visible')?.textContent !== '/'
      )
        throw Error('A cancelled title arrived')
      if (
        scrollerOf(card()!, true).scrollTop !== 340 ||
        scrollerOf(card()!, false).scrollLeft !== 220
      )
        throw Error('Back lost the shelf position')
      if (
        hints.length ||
        !hardwareBack() ||
        hints[0] !== 'Volte de novo para sair' ||
        hardwareBack()
      )
        throw Error('Cancellation counted towards exit')
    } finally {
      ToastAndroid.show = show
    }
    cardAt(root, 1, 3)!.click()
    await comes('No second push', () => read('deliver'))
    read('deliver')!.click()
    await comes(
      'Wrong next title',
      () => read('visible')?.textContent === '/serie/tt1-3',
    )
  },
}

const beforeDrain = (
  tap: (root: HTMLElement) => void,
  path: string,
  owner = ANA.person,
) => ({
  ...phone,
  render: () => <QueuedTitle />,
  play: async ({ canvasElement: root }: Room) => {
    const read = (id: string) =>
      root.querySelector<HTMLElement>(`[data-testid="${id}"]`)
    await comes('Missing shelf', () => cardAt(root, 1, 2))
    cardAt(root, 1, 2)!.click()
    await comes('No pending title', () => read('deliver'))
    if (!hardwareBack()) throw Error('Back left the app')
    await comes(
      'Title still pending',
      () => read('destination')?.textContent === '/',
    )
    tap(root)
    await comes(
      'Next destination not requested',
      () =>
        read('destination')?.textContent === path &&
        read('owner')?.textContent === owner,
    )
    read('deliver')!.click()
    await comes('Queue still pending', () => !read('deliver'))
    if (
      read('location')?.textContent !== path ||
      read('visible')?.textContent !== path ||
      read('owner')?.textContent !== owner
    )
      throw Error('The cancelled title or Home reset displaced the next choice')
  },
})

export const PhoneExploreBeforeDrain = beforeDrain(
  (root) => root.querySelector<HTMLElement>('[data-testid="explore"]')!.click(),
  '/explorar',
)

export const PhoneTitleBeforeDrain = beforeDrain(
  (root) => cardAt(root, 1, 3)!.click(),
  '/serie/tt1-3',
)

export const PhoneProfileBeforeDrain = beforeDrain(
  (root) => root.querySelector<HTMLElement>('[data-testid="profile"]')!.click(),
  '/',
  'teo',
)
