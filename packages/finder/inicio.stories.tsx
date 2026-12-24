import black from '../../frontend/src/ui/fixture-posters/black.svg?url'
import white from '../../frontend/src/ui/fixture-posters/white.svg?url'
import { useState, type ComponentProps } from 'react'
import type { CardMarks } from './card-marks'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { Catalog } from './cinema'
import type { Download, ShelfData } from './client'
import { FailureNotice } from './failure-notice'
import { HomeDownloads } from './home-downloads'
import { deviceDestinations } from './navigation'
import type { HomeSession, HomeSessions } from './home-sessions'
import { PageSkeleton } from './page-skeleton'
import type { Film } from './screens'
import { evenCards } from './story-cards'
import { FULL_SHELF } from './story-films'
import { ScreenFrame } from './story-screen'
import { framed, framedInBars, phone, tv } from './story-rooms'
import { ANA, noChoices, SHELF } from './story-titles'
import { ViewingChoices } from './viewing-choices'

// Início on the phone and the TV (#2723, path `/`): her Prateleiras as
// `home-screen.tsx` lays them out. On the phone, the hero over
// Continuar assistindo, Pedir filme and the rows, the tab bar under them;
// on the TV, the focused title's preview over the rows, with the Catálogo's
// own rail. The Notas to settle come first and there are none; the phone's
// Pedidos (PhoneInbox) show nothing with no request, so they stay out.

export default {
  title: 'Screens/Inicio',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const OFFSET = { x: 0, y: 0, index: 0 }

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
  more = [],
  ...rest
}: {
  television: boolean
  /** The menu's items after the destinations, on the TV. */
  more?: ComponentProps<typeof Catalog>['menu']
  shelf?: ShelfData
  sessions?: Partial<HomeSessions>
} & Pick<
  ComponentProps<typeof Catalog>,
  'dismissInvitation' | 'marks' | 'notice' | 'saved'
>) {
  const [listed, list] = useState(false)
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
    see: async () => 'Salvo.',
    undo: () => undefined,
  }
  const menu = deviceDestinations({
    television,
    person: ANA.person,
    account: ANA.person,
  }).map(({ id, label, icon }) => ({ id, name: label, icon, go: press }))
  return (
    // The TV's Catálogo draws its own rail, so the shell gives none there.
    <ScreenFrame
      television={television}
      tab={television ? undefined : 'today'}
      scrolls={false}
    >
      <ViewingChoices person={ANA.person} request={noChoices} />
      <Catalog
        chooser={ANA.name}
        attendees={[ANA.name]}
        sessions={answer}
        openSession={press}
        ask={press}
        repeatSession={async () => undefined}
        offset={OFFSET}
        saveOffset={press}
        resume={press}
        select={press}
        marks={marks}
        {...rest}
        shelf={shelf}
        tv={television}
        menu={[...menu, ...more]}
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
async function heroWorks({ canvasElement }: Room) {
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
  play: heroWorks,
}

/** Under the phone's system bars (#2885): the page starts below the status
 * bar, and the tab bar paints under the gesture bar. */
export const PhoneInBars = {
  ...phone,
  decorators: [framedInBars],
  render: () => <Inicio television={false} />,
}

export const TV = { ...tv, render: () => <Inicio television /> }

/** The TV's menu has the logo over its items (#3263): closed, only the F
 * shows, over the icons; the remote on an item opens it, and the name joins
 * the F, over the names, with nothing moving. */
async function menuHasLogo({ canvasElement }: Room) {
  const items = [
    ...canvasElement.querySelectorAll<HTMLElement>('[data-testid^="menu/"]'),
  ]
  const [first] = items
  const logo = canvasElement.querySelector<HTMLElement>('[aria-label="Finder"]')
  if (!first || !logo) throw new Error('No logo in the menu')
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
  const open = shown()
  if (open.left !== closed.left || open.top !== closed.top)
    throw new Error('The logo jumps when the menu opens')
  if (open.right < at.right) throw new Error('The open menu cuts the name')
  const name = first.lastElementChild!.getBoundingClientRect()
  if (Math.abs(x(85.4) - name.left) > 1)
    throw new Error('The name is not over the names')
  if (logo.closest('[tabindex]')) throw new Error('The logo takes the focus')
  // The TV's safe area: 5% of the height at each edge.
  const last = items.at(-1)!.getBoundingClientRect()
  if (open.top < innerHeight * 0.05 || last.bottom > innerHeight * 0.95)
    throw new Error('The menu leaves the safe area')
  if (open.bottom > first.getBoundingClientRect().top)
    throw new Error('The logo covers the first item')
}

/** Every item the menu can have: a TV the phone can send to has seven. */
export const TVMenu = {
  ...tv,
  render: () => (
    <Inicio
      television
      more={[
        { name: 'Receber do celular', icon: 'receiver', go: press },
        { name: 'Relatar problema', icon: 'flag', go: press },
      ]}
    />
  ),
  play: menuHasLogo,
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

export const TVPolicy = {
  ...tv,
  render: () => <Inicio television notice={policyChanged} />,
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

/** Shelves kept on the TV, with newer ones to load: beside the title, so the
 * first row's heading stays on the page (#2918). */
export const TVSaved = {
  ...tv,
  render: () => (
    <Inicio
      television
      saved={
        <>
          <Text className={label}>Salvo em 22/12/2026, 23:18</Text>
          <Choice onPress={press}>
            <Text className={label}>Atualizar Prateleiras</Text>
          </Choice>
        </>
      }
    />
  ),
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
}

/** The last Sessão ends the page, after every shelf (#2944). */
function endsWithSession({ canvasElement }: Room) {
  const titles = [
    ...canvasElement.querySelectorAll<HTMLElement>('[role="heading"], h1, h2'),
  ].map((title) => title.textContent)
  const order = [
    'O que vai ser hoje?',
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

export const TVInvitation = {
  ...tv,
  render: () => <Inicio television dismissInvitation={press} />,
}

export const PhoneEmpty = {
  ...phone,
  render: () => <Inicio television={false} shelf={NO_SHELF} />,
}

export const TVEmpty = {
  ...tv,
  render: () => <Inicio television shelf={NO_SHELF} />,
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
  play: cardsAreEven,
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
  play: heroWorks,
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
const Opening = ({ television }: { television: boolean }) => (
  <>
    <View className="absolute inset-0">
      <PageSkeleton shape="home" poster={116} tv={television} />
    </View>
    <View className="opacity-0">
      <Inicio television={television} />
    </View>
  </>
)

/** The hero comes in the box its skeleton had. */
function sameBox({ canvasElement }: Room) {
  const box = (node: Element | null | undefined) => {
    if (!node) throw new Error('No hero or no skeleton')
    const { top, left, width, height } = node.getBoundingClientRect()
    return [top, left, width, height].map(Math.round).join(' ')
  }
  const part = (id: string) =>
    canvasElement.querySelector(`[data-testid="${id}"]`)
  const hero = part('hero')
  const waiting = part('hero-skeleton')
  if (box(hero) !== box(waiting))
    throw new Error('The hero moves: ' + box(waiting) + ' to ' + box(hero))
}

export const PhoneOpening = {
  ...phone,
  render: () => <Opening television={false} />,
  play: sameBox,
}
export const TVOpening = {
  ...tv,
  render: () => <Opening television />,
  play: sameBox,
}

const TRAILED = heroOf({ trailer: 'https://www.youtube.com/watch?v=abcDEF123' })

const until = async (what: string, found: () => boolean) => {
  for (const start = performance.now(); !found();) {
    if (performance.now() - start > 15_000) throw new Error('No ' + what)
    await new Promise(requestAnimationFrame)
  }
}

/** After a still moment the trailer plays over the picture, muted, and the
 * remote stays on Assistir; the sound is the button after Minha lista
 * (#2971). */
export const TVTrailer = {
  ...tv,
  render: () => <Inicio television shelf={TRAILED} />,
  play: async ({ canvasElement }: Room) => {
    const trailer = () =>
      canvasElement.querySelector<HTMLElement>('[data-testid="trailer"]')
    const watch = buttonOf(canvasElement, 'Assistir')
    watch.focus()
    if (trailer()) throw new Error('The trailer plays with no still moment')
    await until(
      'trailer',
      () => !!trailer()?.checkVisibility({ opacityProperty: true }),
    )
    if (document.activeElement !== watch) throw new Error('The focus moved')
    const says = (text: string) =>
      [...canvasElement.querySelectorAll('[role="button"]')].find(
        (button) => button.textContent === text,
      ) as HTMLElement | undefined
    const sound = says('Ligar o som')
    if (!sound || trailer()!.ariaLabel !== 'sem som')
      throw new Error('The trailer is not muted, or the sound has no button')
    sound.click()
    await until('sound', () => trailer()?.ariaLabel === 'com som')
    if (!says('Desligar o som')) throw new Error('The sound does not turn off')
    // She stops it (#2947): the still is back, and one button plays it again.
    says('Parar trailer')!.click()
    await until('still', () => !trailer() && !says('Desligar o som'))
    says('Ver trailer')!.click()
    await until('trailer again', () => !!says('Ligar o som'))
  },
}

/** The phone keeps the still, whatever the title has. */
export const PhoneTrailer = {
  ...phone,
  render: () => <Inicio television={false} shelf={TRAILED} />,
}
