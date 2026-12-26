import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { DownloadAction } from './downloads'
import { EPISODE_MENU } from './episode-marks'
import { BackLink } from './page-parts'
import { PlayLabel } from './play-action'
import { PlayRow } from './play-row'
import { phoneDestination } from './send-to-phone'
import { readable, titleOnScreen, uncut } from './story-fit'
import { menuOver } from './story-menu'
import { pinnedLogo, settles } from './story-press'
import { ScreenFrame } from './story-screen'
import { framed, framedLargeText, phone, tv } from './story-rooms'
import {
  account,
  ANA,
  downloads,
  FILM,
  FILM_PAGE,
  listen,
  noChoices,
  titleClient,
} from './story-titles'
import { SuppliedChoice } from './supplied-choice'
import type { RareActions } from './title-actions'
import { TitleHeader } from './title-header'
import { TitleSections } from './title-sections'
import { TvAction } from './tv-action'
import { TvBar } from './tv-bar'
import { catalogLayout, pageRoom, pageWidth } from './viewport'
import { useViewport } from './viewport-root'
import { TITLE_PAGE } from './title-page'
import { ViewingChoices } from './viewing-choices'

// The title page of a film on the phone and the TV (#2723, path
// `/filme/$id`), in the order of `title-screen.tsx`: the header with the
// IMDb's note and the previsto, Assistir, her marks and her stars (#2948),
// with the rare actions in the ⋯, then the tabs (title-scroll.tsx) with what
// they open (title-sections.tsx) as the server built it. The phone plays under
// the header and reads the synopsis first in Sobre; the TV puts them all beside
// the poster and offers Baixar no celular.

export default {
  title: 'Screens/Filme',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined
const done = async () => undefined

const client = titleClient(FILM_PAGE)
/** A page that does not come. */
const never = { ...client, title: () => new Promise<never>(() => undefined) }

/** Baixar no celular asks nothing before she presses it. */
const sendToPhone = phoneDestination(
  'casa-demo',
  ANA.person,
  (words, run) => (
    <Choice onPress={run}>
      <Text className={label}>{words}</Text>
    </Choice>
  ),
  async () => ({ name: ANA.name, phones: [], items: [] }),
)

/** What the ⋯ holds beside Nunca mais. */
const rareFor =
  (television: boolean): RareActions =>
  (menu) => [
    <DownloadAction
      key="baixar"
      client={downloads}
      mode="single"
      title={television ? 'Baixar nesta TV' : EPISODE_MENU.toPhone}
      description={FILM.title + ' · ' + ANA.name}
      save={done}
    />,
    television ? (
      sendToPhone(FILM.id)
    ) : (
      <SuppliedChoice key="proprio" inSheet={menu} />
    ),
  ]

/** `tvOpen`: Finder is open on a TV that remembers this phone (#3037). */
function Filme({
  television,
  tvOpen = false,
  reads = client,
  film = FILM,
}: {
  television: boolean
  tvOpen?: boolean
  reads?: typeof client
  film?: typeof FILM
}) {
  const { width } = useViewport()
  const { posterWidth } = catalogLayout(
    pageWidth(width, television),
    television,
  )
  return (
    <ScreenFrame
      television={television}
      tab="today"
      scrolls={false}
      bar={
        tvOpen && (
          <TvBar title="Controlar a TV" detail="TV da sala" open={press} />
        )
      }
    >
      <TitleSections
        title={FILM.title}
        group={false}
        rare={rareFor(television)}
        watched={done}
        account={account}
        name={ANA.name}
        listen={listen}
        person={ANA.person}
        film={FILM.id}
        client={reads}
        television={television}
        open={press}
        askSimilar={press}
        room={pageRoom(pageWidth(width, television), television, 'film')}
        synopsis={film.synopsis}
      >
        {({ page, actions, more, draw, cutSynopsis }) =>
          draw(
            <>
              {!television && (
                <View className="flex-row items-center justify-between">
                  <BackLink label="Voltar" onPress={press} />
                  {more}
                </View>
              )}
              <TitleHeader
                film={film}
                page={page}
                posterWidth={posterWidth}
                television={television}
                more={more}
                actions={actions}
                cutSynopsis={cutSynopsis}
                play={
                  <PlayRow
                    tv={tvOpen && <TvAction play={press} />}
                    play={
                      <Choice primary preferred onPress={press}>
                        <PlayLabel>
                          {television ? 'Assistir nesta TV' : 'Assistir'}
                        </PlayLabel>
                      </Choice>
                    }
                  />
                }
              />
              <ViewingChoices person={ANA.person} request={noChoices} />
            </>,
          )
        }
      </TitleSections>
    </ScreenFrame>
  )
}

type Play = {
  canvas: {
    findByText: (text: string) => Promise<HTMLElement>
    getByLabelText: (text: string) => HTMLElement
    queryByText: (text: string) => HTMLElement | null
    getByRole: (role: string, options?: { name: string }) => HTMLElement
  }
  userEvent: {
    click: (element: HTMLElement) => Promise<void>
    keyboard: (keys: string) => Promise<void>
  }
}

/** The sections come once the page is read. */
const sections = async ({ canvas }: Play) => {
  await canvas.findByText('Onde assistir')
}

/** A button by its name; the ⋯'s are in a Modal, outside the canvas. */
function button(words: string) {
  const found = [
    ...document.querySelectorAll<HTMLElement>('[role="button"]'),
  ].find(
    (node) => (node.getAttribute('aria-label') ?? node.textContent) === words,
  )
  if (!found) throw new Error('No ' + words)
  return found
}

/** Her marks and her stars, all in view without scrolling. */
async function firstScreen(play: Play) {
  await sections(play)
  const tab = await play.canvas.findByText('Início')
  const fold = tab.getBoundingClientRect().top
  for (const words of ['Assistir', 'Minha lista', 'Já vi', '5 de 5 estrelas'])
    if (button(words).getBoundingClientRect().bottom > fold)
      throw new Error(words + ' is under the fold')
}

export const Phone = {
  ...phone,
  render: () => <Filme television={false} />,
  play: firstScreen,
}

/** The ⋯: what the page seldom needs. */
export const PhoneMenu = {
  ...phone,
  render: () => <Filme television={false} />,
  play: async (play: Play) => {
    await sections(play)
    await play.userEvent.click(play.canvas.getByLabelText('Mais opções'))
    await new Promise(requestAnimationFrame)
    for (const words of [
      EPISODE_MENU.toPhone,
      'Usar arquivo ou link próprio',
      'Nunca mais',
    ])
      button(words)
  },
}

/** Elenco in its tab, which stays at the top as she reads on. */
export const PhoneElenco = {
  ...phone,
  render: () => <Filme television={false} />,
  play: async (play: Play) => {
    await sections(play)
    // A screen reader finds one row of tabs, wherever the page is.
    const row = () => play.canvas.getByRole('tablist')
    const scroller = scrollerOf(row())
    scroller.scrollTop = 700
    const atTop = () => {
      const top = Math.round(
        row().getBoundingClientRect().top -
          scroller.getBoundingClientRect().top,
      )
      if (top !== 0) throw new Error(`The tabs are ${top} from the top`)
    }
    await settles(atTop)
    await play.userEvent.click(play.canvas.getByRole('tab', { name: 'Elenco' }))
    await play.canvas.findByText('Marina Duarte')
    await settles(atTop)
    if (play.canvas.queryByText('Onde assistir')?.offsetParent)
      throw new Error('Sobre still shows under Elenco')
  },
}

function scrollerOf(node: HTMLElement): HTMLElement {
  const parent = node.parentElement!
  return parent.scrollHeight > parent.clientHeight &&
    getComputedStyle(parent).overflowY !== 'visible'
    ? parent
    : scrollerOf(parent)
}

/** The last of the Parecidos is in view. */
function similar() {
  const last = [...document.querySelectorAll<HTMLElement>('[role="button"]')]
    .filter((node) => node.textContent.includes('A Volta do Mar'))
    .at(-1)
  if (!last?.offsetParent) throw new Error('No Parecidos')
}

/** Parecidos, with the Nova Sessão parecida over them. */
export const PhoneParecidos = {
  ...phone,
  render: () => <Filme television={false} />,
  play: async (play: Play) => {
    await sections(play)
    await play.canvas.findByText('Parecidos')
    await play.userEvent.click(
      play.canvas.getByRole('tab', { name: 'Parecidos' }),
    )
    button('O que assistir parecido com este?')
    similar()
  },
}

/** Finder is open on a TV that remembers this phone (#3037). */
export const PhoneTvOpen = {
  ...phone,
  render: () => <Filme television={false} tvOpen />,
  play: async (play: Play) => {
    await firstScreen(play)
    button('Assistir na TV')
  },
}

type TvPlay = Play & { canvasElement: HTMLElement }

/** Her first screen on the TV (#3553), and the lines under it. */
export const TV = {
  ...tv,
  render: () => <Filme television />,
  play: async (play: TvPlay) => {
    await sections(play)
    pinnedLogo()
    titleOnScreen(play.canvasElement, FILM.synopsis!)
    readable(play.canvasElement)
    // It fits: Sobre does not say it again.
    await shownIn(FILM.synopsis!, [true])
  },
}

/** A title of two lines and the trailer's two buttons still leave the tabs on
 * the first screen. */
export const TVTrailer = {
  ...tv,
  render: () => (
    <Filme
      television
      film={{
        ...FILM,
        title: 'O Farol de Areia e a Última Noite de Verão na Ilha',
        trailer: 'https://www.youtube.com/watch?v=abcDEF123',
      }}
    />
  ),
  play: async (play: TvPlay) => {
    await sections(play)
    for (const start = performance.now(); ;) {
      if (document.body.textContent.includes('Parar trailer')) break
      if (performance.now() - start > 15_000) throw new Error('No trailer')
      await new Promise(requestAnimationFrame)
    }
    titleOnScreen(play.canvasElement, FILM.synopsis!)
  },
}

/** The system's font at its largest: the page scrolls, and no words of its
 * header are cut. */
export const TVLargeText = {
  ...tv,
  decorators: [framedLargeText],
  render: () => <Filme television />,
  play: async (play: TvPlay) => {
    await sections(play)
    uncut(play.canvasElement.querySelector('[data-testid="title-header"]')!)
  },
}

/** More of it than the header's three lines hold (#3576). */
const LONG = {
  ...FILM,
  synopsis: Array.from({ length: 4 }, () => FILM.synopsis).join(' '),
}

/** Whether each place that shows the words has them whole, from the top. */
const placesOf = (words: string) =>
  [...document.querySelectorAll<HTMLElement>('[dir="auto"]')]
    .filter(
      (piece) =>
        piece.textContent === words && getComputedStyle(piece).opacity !== '0',
    )
    .map((piece) => piece.scrollHeight <= piece.clientHeight + 2)

/** The words show in these places and no other. */
async function shownIn(words: string, places: boolean[]) {
  // The header is measured after it is drawn.
  for (let frame = 0; frame < 10; frame++)
    await new Promise(requestAnimationFrame)
  const found = placesOf(words)
  if (String(found) !== String(places))
    throw new Error(`Whole: ${found.join()}, and not ${places.join()}`)
}

/** What the header cuts, Sobre has whole, and the remote gets there. */
export const TVLongSynopsis = {
  ...tv,
  render: () => <Filme television film={LONG} />,
  play: async (play: TvPlay) => {
    await sections(play)
    titleOnScreen(play.canvasElement, LONG.synopsis)
    await shownIn(LONG.synopsis, [false, true])
    const row = [
      ...play.canvasElement.querySelectorAll<HTMLElement>('[tabindex="0"]'),
    ].find((node) => node.textContent === LONG.synopsis)
    if (!row) throw new Error('The remote does not reach it')
  },
}

/** With a larger font the header has it whole, and Sobre does not repeat it. */
export const TVLongSynopsisLargeText = {
  ...tv,
  decorators: [framedLargeText],
  render: () => <Filme television film={LONG} />,
  play: async (play: TvPlay) => {
    await sections(play)
    await shownIn(LONG.synopsis, [true])
  },
}

/** While the page is read, the ⋯ is already where it will be, and Baixar is
 * not on the page to go from under the remote (#3419). */
export const TVReading = {
  ...tv,
  render: () => <Filme television reads={never} />,
  play: async ({ canvas }: Play) => {
    await canvas.findByText('Assistir nesta TV')
    canvas.getByLabelText(TITLE_PAGE.more)
    if (document.body.textContent.includes('Baixar nesta TV'))
      throw new Error('Baixar stands on the page')
  },
}

/** The remote opens Elenco and stays on the row of tabs. */
export const TVElenco = {
  ...tv,
  render: () => <Filme television />,
  play: async (play: Play) => {
    await sections(play)
    const tab = play.canvas.getByRole('tab', { name: 'Elenco' })
    tab.focus()
    await play.userEvent.keyboard('{Enter}')
    await play.canvas.findByText('Marina Duarte')
    if (document.activeElement !== tab) throw new Error('The focus left Elenco')
  },
}

/** The remote opens Parecidos. */
export const TVParecidos = {
  ...tv,
  render: () => <Filme television />,
  play: async (play: Play) => {
    await sections(play)
    await play.canvas.findByText('Parecidos')
    play.canvas.getByRole('tab', { name: 'Parecidos' }).focus()
    await play.userEvent.keyboard('{Enter}')
    similar()
  },
}

export const TVMenuOver = {
  ...tv,
  render: () => <Filme television />,
  play: async (play: Play & { canvasElement: HTMLElement }) => {
    await sections(play)
    await menuOver('Início')(play)
  },
}
