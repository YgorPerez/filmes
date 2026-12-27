import type { ComponentProps, ReactNode } from 'react'
import { AccessibilityInfo, Linking, Text, View } from 'react-native'
import { Choice, label } from './access'
import { DownloadAction } from './downloads'
import { receiveFailures } from './failure-report'
import type { Filters } from './discovery'
import { EPISODE_MENU } from './episode-marks'
import { BackLink } from './page-parts'
import { PlayLabel, TvPlay } from './play-action'
import { PlayRow } from './play-row'
import { phoneDestination } from './send-to-phone'
import { fingerOn } from './story-finger'
import {
  columnLine,
  columnSays,
  drawnInside,
  goIn,
  opensBeside,
  remoteInside,
  remoteOnLine,
  waits,
} from './story-columns'
import { onScreen, readable, uncut } from './story-fit'
import { menuOver } from './story-menu'
import { NOT_SAVED, TRY_AGAIN } from './announce'
import { find, pinnedLogo, settles } from './story-press'
import {
  firstScreen as tvFirstScreen,
  goBack,
  line,
  listSays,
  remote,
  remoteOn,
  ShownPage,
  vertical,
} from './story-title-list'
import type { Film } from './screens'
import { ScreenFrame } from './story-screen'
import { framed, framedLargeText, phone, tv } from './story-rooms'
import { useStorySimilar } from './story-similar'
import {
  account,
  ANA,
  downloads,
  FILM,
  FILM_PAGE,
  listen,
  noChoices,
  titleClient,
  WHOLE_CREW_PAGE,
} from './story-titles'
import { SuppliedChoice } from './supplied-choice'
import type { RareActions } from './title-actions'
import { TitleHeader } from './title-header'
import { TitleSections } from './title-sections'
import { TvAction } from './tv-action'
import { TvBar } from './tv-bar'
import { TvTitleHeader } from './tv-title-header'
import { StartOver } from './tv-title-list'
import { catalogLayout, pageRoom, pageWidth } from './viewport'
import { useViewport } from './viewport-root'
import { ViewingChoices } from './viewing-choices'

// The title page of a film on the phone and the TV (#2723, path
// `/filme/$id`), in the order of `title-screen.tsx`: the header with the
// IMDb's note and the previsto, Assistir, her marks and her stars (#2948),
// with the rare actions in the ⋯, then the tabs (title-scroll.tsx) with what
// they open (title-sections.tsx) as the server built it. The TV has the words over
// the picture and one list under them (#3964), which opens the sections.

export default {
  title: 'Screens/Filme',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined
const done = async () => undefined

const client = titleClient(FILM_PAGE)
const { you, ...unread } = FILM_PAGE
/** Nothing but what Sobre says. */
const bare = titleClient({
  ...unread,
  you: { ...you!, predicted: undefined, breakdown: undefined, why: [] },
  about: { ...FILM_PAGE.about, cast: undefined },
})
bare.similarTitles = async () => []
const fails: typeof client = {
  ...client,
  title: () => Promise.reject(new Error('no network')),
}
const manySimilar = Array.from({ length: 200 }, (_, at) => ({
  id: 'tt' + (9100000 + at),
  title: `Parecido ${at + 1}`,
}))
const many: typeof client = {
  ...titleClient({
    ...FILM_PAGE,
    about: {
      ...FILM_PAGE.about,
      cast: Array.from({ length: 300 }, (_, at) => ({
        name: `Pessoa ${at + 1}`,
      })),
    },
  }),
  similarTitles: async () => manySimilar.slice(0, 20),
}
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
  film = FILM,
  reads = client,
  plays = true,
  stopped = false,
  startOver = press,
  registration,
  openWeb = press,
  similar: similarOf = {},
}: {
  television: boolean
  tvOpen?: boolean
  film?: typeof FILM
  reads?: ComponentProps<typeof TitleSections>['client']
  /** False in a Casa that does not play (#2610). */
  plays?: boolean
  /** She stopped it in the middle. */
  stopped?: boolean
  startOver?: () => void
  /** A Casa of two or more: what stands in Já vi's place. */
  registration?: ReactNode
  openWeb?: (path: string) => void
  similar?: { filters?: Filters; failed?: boolean; all?: readonly Film[] }
}) {
  const similarList = useStorySimilar({ television, ...similarOf })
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
      <ShownPage />
      <TitleSections
        title={film.title}
        group={!!registration}
        registration={registration}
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
        similarList={similarList}
        openWeb={openWeb}
        explore={press}
        room={pageRoom(pageWidth(width, television), television, 'film')}
        synopsis={film.synopsis}
      >
        {({ page, actions, more, draw, cutSynopsis, list, away }) =>
          draw(
            <>
              {television ? (
                <TvTitleHeader
                  film={film}
                  page={page}
                  away={away}
                  cutSynopsis={cutSynopsis}
                >
                  {(trailer) =>
                    list({
                      trailer,
                      play: plays && (
                        <>
                          <TvPlay preferred press={press}>
                            {stopped
                              ? 'Continuar de 42:10'
                              : 'Assistir nesta TV'}
                          </TvPlay>
                          {stopped && <StartOver press={startOver} />}
                        </>
                      ),
                    })
                  }
                </TvTitleHeader>
              ) : (
                <>
                  <View className="flex-row items-center justify-between">
                    <BackLink label="Voltar" onPress={press} />
                    {more}
                  </View>
                  <TitleHeader
                    film={film}
                    page={page}
                    posterWidth={posterWidth}
                    actions={actions}
                    play={
                      <PlayRow
                        tv={tvOpen && <TvAction play={press} />}
                        play={
                          <Choice primary preferred onPress={press}>
                            <PlayLabel>Assistir</PlayLabel>
                          </Choice>
                        }
                      />
                    }
                  />
                </>
              )}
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
    findByText: (text: string | RegExp) => Promise<HTMLElement>
    findByLabelText: (text: string) => Promise<HTMLElement>
    getByLabelText: (text: string) => HTMLElement
    queryByLabelText: (text: string) => HTMLElement | null
    getByText: (text: string) => HTMLElement
    queryByText: (text: string | RegExp) => HTMLElement | null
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

const isRated = (rated: boolean) => () => {
  const on = button('4 de 5 estrelas').getAttribute('aria-selected') === 'true'
  if (on !== rated) throw new Error(rated ? 'No Nota' : 'The Nota stayed')
}

/** The first write is lost, the second one never answers. */
function losesOne(): typeof client {
  let tries = 0
  return {
    ...client,
    rateTitle: () =>
      ++tries === 1
        ? Promise.reject(new Error('no network'))
        : new Promise(() => undefined),
  }
}

/** A Nota shows at once (#3789). Not saved, it goes back, and she may try
 * again there. */
async function triesAgain(play: Play) {
  await sections(play)
  await play.userEvent.click(button('4 de 5 estrelas'))
  await find('[role=button]', TRY_AGAIN)
  await settles(isRated(false))
  await play.userEvent.click(button(TRY_AGAIN))
  await settles(isRated(true))
}

export const PhoneNotSaved = {
  ...phone,
  render: () => <Filme television={false} reads={losesOne()} />,
  play: triesAgain,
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

const parecidos = async (play: Play) => {
  await sections(play)
  await play.canvas.findByText('Parecidos')
  await play.userEvent.click(
    play.canvas.getByRole('tab', { name: 'Parecidos' }),
  )
}
const NEXT = 'Aquele Querido Mês de Agosto em que Ninguém Voltou para Casa'

/** Explorar's filters over the longer list (#3841): Já vi leaves three of
 * them, and Não vi none, which says so and gives the way back. */
export const PhoneParecidosFiltros = {
  ...phone,
  render: () => <Filme television={false} />,
  play: async (play: Play) => {
    await parecidos(play)
    await play.canvas.findByLabelText('Filtros')
    await play.canvas.findByText(NEXT)
    await play.userEvent.click(play.canvas.getByLabelText('Já vi'))
    await play.canvas.findByText('3 resultados')
    if (play.canvas.queryByText(NEXT)) throw new Error('The filter left it')
  },
}
export const PhoneParecidosNenhum = {
  ...phone,
  render: () => (
    <Filme television={false} similar={{ filters: { visto: 'nao' } }} />
  ),
  play: async (play: Play) => {
    await parecidos(play)
    await play.canvas.findByText('Nenhum parecido com esses filtros')
    await play.userEvent.click(play.canvas.getByText('Limpar filtros'))
    similar()
  },
}
/** The list did not come: the first ones stay, with nothing to filter. */
export const PhoneParecidosSemLista = {
  ...phone,
  render: () => <Filme television={false} similar={{ failed: true }} />,
  play: async (play: Play) => {
    await parecidos(play)
    similar()
    if (play.canvas.queryByLabelText('Filtros'))
      throw new Error('Filters over a list that did not come')
  },
}

/** What a filter leaves did not come (#3808): she asks again, or takes it
 * out. */
export const PhoneParecidosFiltroNaoAbriu = {
  ...phone,
  render: () => (
    <Filme
      television={false}
      similar={{ filters: { visto: 'sim' }, failed: true }}
    />
  ),
  play: async (play: Play) => {
    await parecidos(play)
    const failed = 'Não deu para abrir os títulos agora.'
    await play.canvas.findByText(failed)
    play.canvas.getByLabelText('Filtros, 1 ligados')
    await play.userEvent.click(play.canvas.getByText('Tentar de novo'))
    await play.canvas.findByText('3 resultados')
    if (play.canvas.queryByText(failed)) throw new Error('It came')
  },
}

/** "Por tema" (#3842), a row per theme with its name over it. */
export const PhoneParecidosPorTema = {
  ...phone,
  render: () => <Filme television={false} />,
  play: async (play: Play) => {
    await sections(play)
    await play.canvas.findByText('Parecidos')
    await play.userEvent.click(
      play.canvas.getByRole('tab', { name: 'Parecidos' }),
    )
    await play.canvas.findByText('Por tema')
    await play.userEvent.click(
      play.canvas.getByRole('tab', { name: 'Por tema' }),
    )
    button('Cidade pequena')
    button('Família')
    button('Cidade pequena, família, aconchegante')
    similar()
  },
}

const FOREIGN = 'Estreias em outros países'
const NAMES = 'Outros títulos'

/** Estreias em outros países (#3812), closed until she opens it: by type and
 * date, or by country. */
export const PhoneEstreias = {
  ...phone,
  render: () => <Filme television={false} />,
  play: async (play: Play) => {
    const { canvas, userEvent } = play
    await sections(play)
    await canvas.findByText(/^No Brasil: 14 jun 2012 nos cinemas/)
    if (canvas.queryByText('Pré-estreia')) throw new Error('It is open')
    await userEvent.click(button(FOREIGN))
    await canvas.findByText('Pré-estreia')
    const pick = (name: string) => canvas.getByRole('radio', { name })
    if (pick('Por data').getAttribute('aria-checked') !== 'true')
      throw new Error('Not by date')
    await userEvent.click(pick('Por país'))
    await canvas.findByText('Limitada: 1 jun 2012 · PG-13')
    if (canvas.queryByText('Pré-estreia'))
      throw new Error('Still by type of release')
    await userEvent.click(button(FOREIGN))
    if (canvas.queryByText('Limitada: 1 jun 2012 · PG-13'))
      throw new Error('It did not close')
    await userEvent.click(button(FOREIGN))
    await canvas.findByText('Pré-estreia')
    button(FOREIGN).scrollIntoView()
  },
}

const VIDEOS = 'Vídeos'

/** Vídeos (#3838), closed until she opens it: each with its type. */
export const PhoneVideos = {
  ...phone,
  render: () => <Filme television={false} />,
  play: async (play: Play) => {
    await sections(play)
    if (play.canvas.queryByText('O Farol de Areia | Teaser'))
      throw new Error('It is open')
    await play.userEvent.click(button(VIDEOS))
    await play.canvas.findByText('O Farol de Areia | Teaser')
    await play.canvas.findByText('Bastidores')
    button(VIDEOS).scrollIntoView()
  },
}

const refused: unknown[] = []

/** The device opens no link: the failure leaves its reason (#3808). */
export const PhoneVideoNaoAbre = {
  ...phone,
  beforeEach: () => {
    refused.length = 0
    const openURL = Linking.openURL.bind(Linking)
    Linking.openURL = () => Promise.reject(new TypeError('No Activity'))
    const stop = receiveFailures({
      leaves: async () => true,
      send: (failure) => refused.push(failure),
    })
    return () => {
      Linking.openURL = openURL
      stop()
    }
  },
  render: () => <Filme television={false} />,
  play: async (play: Play) => {
    await sections(play)
    await play.userEvent.click(button(VIDEOS))
    await play.userEvent.click(
      await play.canvas.findByText('O Farol de Areia | Teaser'),
    )
    await until('it says why', () => refused.length === 1)
  },
}

/** The dates did not come: she asks again. */
export const PhoneEstreiasFailed = {
  ...phone,
  render: () => (
    <Filme
      television={false}
      reads={{ ...client, foreignReleases: failsOnce() }}
    />
  ),
  play: async (play: Play) => {
    await sections(play)
    await play.userEvent.click(button(FOREIGN))
    await play.canvas.findByText('Não deu para carregar as estreias.')
    await play.userEvent.click(button('Tentar de novo'))
    await play.canvas.findByText('Pré-estreia')
  },
}

function failsOnce() {
  let failed = false
  return async () => {
    if (failed) return client.foreignReleases()
    failed = true
    throw new Error('offline')
  }
}

/** Outros títulos (#3815), closed until she opens it. */
export const PhoneOutrosTitulos = {
  ...phone,
  render: () => <Filme television={false} />,
  play: async (play: Play) => {
    const { canvas, userEvent } = play
    await sections(play)
    if (canvas.queryByText('Der Sandleuchtturm')) throw new Error('It is open')
    await userEvent.click(button(NAMES))
    await canvas.findByText('Der Sandleuchtturm')
    await canvas.findByText('Alemanha, Áustria, Suíça')
    const arabic = await canvas.findByText('منارة الرمال (الجزء 1)')
    if (getComputedStyle(arabic).direction !== 'rtl')
      throw new Error('The Arabic title does not read from the right')
    const german = await canvas.findByText('Der Sandleuchtturm')
    if (
      arabic.getBoundingClientRect().left !==
      german.getBoundingClientRect().left
    )
      throw new Error('The Arabic title is away from its countries')
    button(NAMES).scrollIntoView()
  },
}

const {
  brazil: _dates,
  foreignReleases: _others,
  otherTitles: _names,
  otherVideos: _videos,
  ...undated
} = FILM_PAGE.about

/** TMDB has no date of it, nor other videos (#3838), nor IMDb
 * another name (#3815). */
export const PhoneNoDates = {
  ...phone,
  render: () => (
    <Filme
      television={false}
      reads={titleClient({ ...FILM_PAGE, about: undated })}
    />
  ),
  play: async (play: Play) => {
    await sections(play)
    if (
      play.canvas.queryByText(/No Brasil/) ||
      play.canvas.queryByText(FOREIGN) ||
      play.canvas.queryByText(NAMES) ||
      play.canvas.queryByText(VIDEOS)
    )
      throw new Error('It has dates, names or videos')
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

const ENLARGE = `Ampliar o pôster de ${FILM.title}`

/** Waits for `holds`, a frame at a time. */
async function until(what: string, holds: () => boolean) {
  for (let i = 0; i < 240; i++) {
    if (holds()) return
    await new Promise(requestAnimationFrame)
  }
  throw new Error('Never: ' + what)
}

/** The poster over the whole screen, which is outside the canvas. */
const stage = () =>
  document.querySelector<HTMLElement>(`[aria-label="Pôster de ${FILM.title}"]`)

/** A tap on the page's poster, then the large one: what hears her fingers,
 * and how wide the poster is and where its middle is, from the screen's. */
async function enlarged({ userEvent }: Play) {
  await userEvent.click(button(ENLARGE))
  await until('the poster is open', () => !!stage()?.firstElementChild)
  const screen = stage()!
  const middle = (node: Element) => {
    const { left, top, width, height } = node.getBoundingClientRect()
    return { x: left + width / 2, y: top + height / 2, width }
  }
  return {
    screen,
    place: () => {
      const at = middle(screen.firstElementChild!)
      const of = middle(screen)
      return { x: at.x - of.x, y: at.y - of.y, near: at.width / of.width }
    },
  }
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.02

async function twoTaps(node: HTMLElement, at?: { x: number; y: number }) {
  for (let i = 0; i < 2; i++) {
    const finger = fingerOn(node, at)
    finger.down()
    finger.up()
    await new Promise(requestAnimationFrame)
  }
}

/** The poster over the whole screen (#3497): two taps bring it twice as
 * close, a drag moves it, two more bring the whole of it back, and Fechar
 * leaves the page where it was. */
export const PhonePoster = {
  ...phone,
  render: () => <Filme television={false} />,
  play: async (play: Play) => {
    await sections(play)
    const page = scrollerOf(play.canvas.getByRole('tablist'))
    page.scrollTop = 60
    const { screen, place } = await enlarged(play)
    if (!same(place().near, 1)) throw new Error('Not from edge to edge')
    await twoTaps(screen, { x: 50, y: 0 })
    await until('twice as close', () => same(place().near, 2))
    // What she tapped is still under her finger.
    if (Math.abs(place().x + 50) > 1) throw new Error('It went elsewhere')
    const finger = fingerOn(screen)
    finger.down()
    finger.move(20, 0)
    await new Promise(requestAnimationFrame)
    const before = place().x
    finger.move(60, 0)
    await until('it follows the finger', () => place().x - before > 35)
    // Its left edge stops at the screen's.
    finger.move(2000, 0)
    await until('it stops at its edge', () => {
      const { left } = screen.getBoundingClientRect()
      const poster = screen.firstElementChild!.getBoundingClientRect()
      return Math.abs(poster.left - left) < 1
    })
    finger.up()
    await twoTaps(screen)
    await until('whole again', () => same(place().near, 1))
    await play.userEvent.click(button('Fechar'))
    await until('the poster is closed', () => !stage())
    if (page.scrollTop !== 60) throw new Error('The page moved')
  },
}

/** Two fingers that open, up to four times as close, and Back, which is Esc
 * in a browser. */
export const PhonePosterPinched = {
  ...phone,
  render: () => <Filme television={false} />,
  play: async (play: Play) => {
    await sections(play)
    const { screen, place } = await enlarged(play)
    const one = fingerOn(screen, { x: -20, y: 0 })
    const other = fingerOn(screen, { x: 20, y: 0 }, 8)
    const open = async (by: number) => {
      one.move(-by, 0)
      other.move(by, 0)
      await new Promise(requestAnimationFrame)
    }
    one.down()
    other.down()
    await open(20)
    await open(40)
    await until('closer', () => place().near > 1.1)
    const { near, x } = place()
    if (near >= 4) throw new Error('At its closest too soon')
    if (Math.abs(x) > 5) throw new Error('It left the fingers')
    for (const by of [80, 120, 180]) await open(by)
    await until('at its closest', () => same(place().near, 4))
    one.up()
    other.up()
    // A Modal hears it once it has come in.
    await until('the poster is closed', () => {
      document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape' }))
      return !stage()
    })
    button(ENLARGE)
  },
}

/** She asked the phone for less motion: two taps bring it at once. */
export const PhonePosterLessMotion = {
  ...phone,
  render: () => <Filme television={false} />,
  beforeEach: () => {
    const asked = { ...AccessibilityInfo }
    AccessibilityInfo.isReduceMotionEnabled = async () => true
    return () => {
      Object.assign(AccessibilityInfo, asked)
    }
  },
  play: async (play: Play) => {
    await sections(play)
    const { screen, place } = await enlarged(play)
    await twoTaps(screen)
    const seen: number[] = []
    await until('twice as close', () => {
      seen.push(place().near)
      return same(place().near, 2)
    })
    if (seen.some((near) => !same(near, 1) && !same(near, 2)))
      throw new Error('It came slowly: ' + seen.join())
  },
}

/** Nothing to enlarge in a picture that did not come. */
export const PhonePosterBroken = {
  ...phone,
  render: () => (
    <Filme
      television={false}
      film={{ ...FILM, poster: 'data:image/png;base64,AAAA' }}
    />
  ),
  play: async (play: Play) => {
    await sections(play)
    await until(
      'the poster is only a cover',
      () => !document.querySelector(`[aria-label="${ENLARGE}"]`),
    )
  },
}

type TvPage = Play & { canvasElement: HTMLElement }

/** The page is read once her marks are in the list, and Parecidos after it. */
const read = () => settles(() => void line('Parecidos'))

const FIRST = 'Assistir nesta TV'
const LIST = [
  FIRST,
  'Minha lista, Fora da lista',
  'Já vi, Não visto',
  'Sua nota, Sem nota',
  'Por que',
  'Sobre',
  'Elenco',
  'Parecidos',
]
const RARE = ['Baixar nesta TV', 'Baixar no celular', 'Nunca mais']

/** The words and one list (#3964): the first screen has the start of it, and
 * Down reaches every line. */
export const TV = {
  ...remote,
  render: () => <Filme television />,
  play: async (play: TvPage) => {
    await listSays([...LIST, ...RARE])
    vertical()
    pinnedLogo()
    tvFirstScreen(play.canvasElement, FILM.synopsis!)
    readable(play.canvasElement)
    if (
      play.canvasElement.querySelector(
        '[role="tablist"]:not([data-testid="menu"], [data-testid="menu"] *)',
      )
    )
      throw new Error('The TV has tabs')
    await remoteOn(FIRST)
    // Brazil's dates alone (#3812).
    await play.canvas.findByText(/^No Brasil: 14 jun 2012 nos cinemas/)
  },
}

/** Two lines of title and the trailer behind the words still leave the start
 * of the list on the first screen. What stops it is a line, and stopped it
 * may play again. */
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
  play: async (play: TvPage) => {
    await read()
    const shown = () => document.querySelector('[data-testid="trailer"]')
    // It waits for a still moment (`use-trailer.ts`).
    await find('[role=button]', 'Parar trailer', 900)
    tvFirstScreen(play.canvasElement, FILM.synopsis!)
    await listSays([...LIST, 'Parar trailer', 'Ligar o som', ...RARE])
    await play.userEvent.click(line('Parar trailer'))
    await settles(() => {
      line('Ver trailer')
      if (shown()) throw new Error('It plays on')
    })
    await play.userEvent.click(line('Ver trailer'))
    await find('[role=button]', 'Parar trailer', 900)
    // It does not play behind a section.
    await play.userEvent.click(line('Elenco'))
    await settles(() => {
      if (shown()) throw new Error('It plays behind Elenco')
    })
  },
}

/** The film's logo where the title goes, and a screen reader hears the
 * title. */
export const TVLogo = {
  ...tv,
  render: () => <Filme television film={{ ...FILM, logo: LOGO }} />,
  play: async (play: TvPage) => {
    await read()
    await settles(() => {
      if (!document.querySelector('[data-testid="film-logo"]'))
        throw new Error('No logo')
      tvFirstScreen(play.canvasElement, FILM.synopsis!)
    })
    play.canvas.getByRole('heading', { name: FILM.title })
  },
}

const LOGO =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="160" viewBox="0 0 500 160"><text x="250" y="70" fill="#f4d58d" font-family="Georgia, serif" font-size="64" text-anchor="middle">O FAROL</text><text x="250" y="140" fill="#f4d58d" font-family="Georgia, serif" font-size="56" text-anchor="middle">DE AREIA</text></svg>',
  )

/** With no wide picture the poster is whole at the right, clear of the
 * words. */
export const TVNoWidePicture = {
  ...tv,
  render: () => <Filme television film={{ ...FILM, backdrop: undefined }} />,
  play: async (play: TvPage) => {
    await read()
    const picture = document
      .querySelector('[data-testid="title-still"] img')!
      .getBoundingClientRect()
    const words = play.canvasElement
      .querySelector('[data-testid="title-header"]')!
      .getBoundingClientRect()
    if (picture.left < words.right || picture.right > 960)
      throw new Error('The poster is not beside the words')
  },
}

/** The system's font at its largest: the page scrolls, and no words of it are
 * cut. */
export const TVLargeText = {
  ...tv,
  decorators: [framedLargeText],
  render: () => <Filme television />,
  play: async (play: TvPage) => {
    await read()
    uncut(play.canvasElement.querySelector('[data-testid="title-header"]')!)
    uncut(play.canvasElement.querySelector('[data-testid="title-list"]')!)
    vertical()
    const page = scrollerOf(line(FIRST))
    page.scrollTop = page.scrollHeight
    await settles(() => {
      if (line('Nunca mais').getBoundingClientRect().bottom > 540)
        throw new Error('The page does not reach its last line')
    })
  },
}

let startedOver = 0

/** Stopped in the middle (#3965): the remote starts on Continuar, and Começar
 * do início is the line right under it. */
export const TVStopped = {
  ...remote,
  render: () => <Filme television stopped startOver={() => startedOver++} />,
  play: async (play: TvPage) => {
    startedOver = 0
    await listSays([
      'Continuar de 42:10',
      'Começar do início',
      ...LIST.slice(1),
      ...RARE,
    ])
    vertical()
    tvFirstScreen(play.canvasElement, FILM.synopsis!)
    await remoteOn('Continuar de 42:10')
    await play.userEvent.click(line('Começar do início'))
    await settles(() => {
      if (startedOver !== 1) throw new Error('It did not start over')
    })
  },
}

/** A Casa that does not play: the rest of the list is there, and the remote
 * starts on its first line. */
export const TVNoPlay = {
  ...remote,
  render: () => <Filme television plays={false} />,
  play: async () => {
    await listSays([...LIST.slice(1), ...RARE])
    await remoteOn('Minha lista')
  },
}

/** A Casa of two or more registers for all, in the list's place of Já vi. */
export const TVGroup = {
  ...tv,
  render: () => (
    <Filme
      television
      registration={
        <Choice onPress={press}>
          <Text className={label}>Registrar que vimos</Text>
        </Choice>
      }
    />
  ),
  play: () =>
    listSays([
      ...LIST.slice(0, 2),
      'Registrar que vimos',
      ...LIST.slice(4),
      ...RARE,
    ]),
}

/** More of it than the header's three lines hold (#3576). */
const LONG = {
  ...FILM,
  synopsis: Array.from({ length: 4 }, () => FILM.synopsis).join(' '),
}

/** Whether the places that show the words have them whole. */
const placesOf = (words: string) =>
  [...document.querySelectorAll<HTMLElement>('[dir="auto"]')]
    .filter(
      (piece) =>
        piece.textContent === words &&
        piece.offsetParent &&
        getComputedStyle(piece).opacity !== '0',
    )
    .map((piece) => piece.scrollHeight <= piece.clientHeight + 2)

const shownIn = (words: string, places: boolean[]) =>
  settles(() => {
    const found = placesOf(words)
    if (String(found) !== String(places))
      throw new Error(`Whole: ${found.join()}, and not ${places.join()}`)
  })

/** What the header cuts, Sobre has whole, and the remote gets there. */
export const TVLongSynopsis = {
  ...tv,
  render: () => <Filme television film={LONG} />,
  play: async (play: TvPage) => {
    await read()
    await shownIn(LONG.synopsis, [false])
    tvFirstScreen(play.canvasElement, LONG.synopsis)
    await play.userEvent.click(line('Sobre'))
    await shownIn(LONG.synopsis, [true])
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
  play: async (play: TvPage) => {
    await read()
    await shownIn(LONG.synopsis, [true])
    await play.userEvent.click(line('Sobre'))
    await shownIn(LONG.synopsis, [])
  },
}

/** While the page is read, what needs no answer is already there. */
export const TVReading = {
  ...tv,
  render: () => <Filme television reads={never} />,
  play: () =>
    listSays([FIRST, 'Sobre', 'Baixar nesta TV', 'Baixar no celular']),
}

const COLUMN = ['Por que', 'Sobre', 'Elenco', 'Parecidos']
const BESIDE = [
  ['Por que', 'Por que pode ser para você'],
  ['Sobre', 'Onde assistir'],
  ['Elenco', 'Marina Duarte'],
  ['Parecidos', 'O que assistir parecido com este?'],
] as const

/** A line opens the two columns (#3966) on its section, in the list's place.
 * What is beside follows the remote down them, with no OK. Right goes into it,
 * Back comes out of it, and Back again goes to the line she left. */
export const TVSections = {
  ...remote,
  render: () => <Filme television />,
  play: async (play: TvPage) => {
    await read()
    for (const [name, holds] of BESIDE) {
      line(name).focus()
      await play.userEvent.keyboard('{Enter}')
      await remoteOnLine(name)
      await columnSays(COLUMN)
      await opensBeside(name, holds)
      if (
        document.querySelector<HTMLElement>('[data-testid="title-list"]')!
          .offsetParent
      )
        throw new Error('The list shows with ' + name)
      const [other, there] = BESIDE.find(([one]) => one !== name)!
      columnLine(other).focus()
      await opensBeside(other, there)
      goIn()
      await remoteInside()
      goBack()
      await remoteOnLine(other)
      goBack()
      await listSays([...LIST, ...RARE])
      await remoteOn(name)
      onScreen([line(name)])
    }
  },
}

/** A film with no reasons, no Elenco and no Parecidos has only Sobre. */
export const TVOnlyAbout = {
  ...remote,
  render: () => <Filme television reads={bare} />,
  play: async (play: TvPage) => {
    await settles(() => void line('Minha lista'))
    await play.userEvent.click(line('Sobre'))
    await opensBeside('Sobre', 'Onde assistir')
    await columnSays(['Sobre'])
  },
}

const late: { answer?: () => void } = {}
const slow: typeof client = {
  ...client,
  title: () =>
    new Promise((answer) => {
      late.answer = () => answer(FILM_PAGE)
    }),
}

/** Sobre opened before the page is read: its shape, in its column only. What
 * comes leaves the remote where it is. */
export const TVSlow = {
  ...remote,
  render: () => <Filme television reads={slow} />,
  play: async (play: TvPage) => {
    await play.userEvent.click(line('Sobre'))
    await waits()
    await remoteOnLine('Sobre')
    await columnSays(['Sobre'])
    late.answer!()
    await opensBeside('Sobre', 'Onde assistir')
    await columnSays(COLUMN)
    await remoteOnLine('Sobre')
  },
}

/** The page that did not open says so beside Sobre too. */
export const TVNotOpened = {
  ...remote,
  render: () => <Filme television reads={fails} />,
  play: async (play: TvPage) => {
    await play.userEvent.click(line('Sobre'))
    await opensBeside('Sobre', 'Os detalhes não abriram')
  },
}

/** An Elenco of 300 and 200 Parecidos, which come as she nears the end of the
 * first ones: only what is near is drawn, and she
 * gets to the last. */
export const TVLongLists = {
  ...remote,
  render: () => (
    <Filme television reads={many} similar={{ all: manySimilar }} />
  ),
  play: async (play: TvPage) => {
    await read()
    for (const [name, first, last] of [
      ['Elenco', 'Pessoa 1', 'Pessoa 300'],
      ['Parecidos', 'Parecido 1', 'Parecido 200'],
    ] as const) {
      await play.userEvent.click(line(name))
      await opensBeside(name, first)
      const near = () => {
        if (drawnInside() > 60) throw new Error(`${drawnInside()} are drawn`)
      }
      await settles(near)
      const scroller = scrollerOf(
        document.querySelector<HTMLElement>(
          '[data-testid="columns-content"] [tabindex="0"]',
        )!,
      )
      await settles(() => {
        scroller.scrollTop = scroller.scrollHeight
        const piece = [...scroller.querySelectorAll('[tabindex="0"]')].at(-1)!
        if (!piece.textContent.includes(last)) throw new Error('No ' + last)
        onScreen([piece])
      })
      near()
      goBack()
      await remoteOn(name)
    }
  },
}

/** The system's font at its largest: no line of the left column is cut. */
export const TVSectionsLargeText = {
  ...remote,
  decorators: [framedLargeText],
  render: () => <Filme television />,
  play: async (play: TvPage) => {
    await read()
    await play.userEvent.click(line('Elenco'))
    await opensBeside('Elenco', 'Marina Duarte')
    uncut(document.querySelector('[data-testid="columns-lines"]')!)
  },
}

/** Each section by itself, as she sees it. */
const opened = (name: string, holds: string) => ({
  ...remote,
  render: () => <Filme television />,
  play: async (play: TvPage) => {
    await read()
    await play.userEvent.click(line(name))
    await opensBeside(name, holds)
    readable(play.canvasElement)
  },
})
export const TVPorQue = opened(...BESIDE[0])
export const TVSobre = opened(...BESIDE[1])
export const TVElenco = opened(...BESIDE[2])
export const TVParecidos = opened(...BESIDE[3])

/** The site as a play drives it: each write waits until it is told how it
 * ended. */
function told() {
  const waiting: { rating?: number; end: (saved: boolean) => void }[] = []
  let page = FILM_PAGE
  const write = (you: Partial<NonNullable<typeof page.you>>, rating?: number) =>
    new Promise<{ notice: string; page: typeof page }>((resolve, reject) =>
      waiting.push({
        rating,
        end: (saved) => {
          if (!saved) return reject(new Error('no network'))
          page = { ...page, you: { ...page.you!, ...you } }
          resolve({ notice: '', page })
        },
      }),
    )
  return {
    waiting,
    reads: {
      ...client,
      rateTitle: (_person: string, _film: string, rating: number) =>
        write({ rating, watched: true }, rating),
      titleAction: (
        _person: string,
        _film: string,
        { kind }: { kind: string },
      ) =>
        write({
          actions: [
            { kind: kind === 'want' ? 'unwant' : 'want' },
            { kind: 'veto' },
          ],
        }),
    },
  }
}

const answers = told()

/** Sua nota turns into stars on its own line: they open in the middle, Right
 * goes by a half, Back leaves the Nota as it was and OK saves the half she is
 * on, which the line says at once. */
export const TVStars = {
  ...remote,
  render: () => <Filme television reads={answers.reads} />,
  play: async (play: TvPage) => {
    answers.waiting.length = 0
    await read()
    const asked = () => answers.waiting.map(({ rating }) => rating).join()
    const { top, height } = line('Sua nota').getBoundingClientRect()
    const opens = async () => {
      line('Sua nota').focus()
      await play.userEvent.keyboard('{Enter}')
      await remoteOn('3 de 5 estrelas')
    }
    await opens()
    const half = button('3,5 de 5 estrelas')
    const box = half.getBoundingClientRect()
    if (Math.abs(box.top + box.height / 2 - top - height / 2) > 4)
      throw new Error('The stars are not on the line')
    half.focus()
    goBack()
    await remoteOn('Sua nota, Sem nota')
    if (asked()) throw new Error('Back saved ' + asked())
    await opens()
    button('3,5 de 5 estrelas').focus()
    await play.userEvent.keyboard('{Enter}')
    await remoteOn('Sua nota, 3,5 de 5 estrelas')
    line('Já vi, Visto')
    if (asked() !== '7') throw new Error('Asked to save ' + asked())
  },
}

/** The stars, open, as she sees them. */
export const TVStarsOpen = {
  ...remote,
  render: () => <Filme television />,
  play: async (play: TvPage) => {
    await read()
    await play.userEvent.click(line('Sua nota'))
    button('4 de 5 estrelas').focus()
  },
}

/** Minha lista says her pick before the site answers. Not saved, the line goes
 * back and says so, and she may try again there. */
export const TVNotSaved = {
  ...remote,
  render: () => <Filme television reads={answers.reads} />,
  play: async (play: TvPage) => {
    answers.waiting.length = 0
    await read()
    const ends = async (saved: boolean) => {
      await settles(() => {
        if (!answers.waiting.length) throw new Error('Nothing was asked')
      })
      answers.waiting.shift()!.end(saved)
    }
    await play.userEvent.click(line('Minha lista'))
    await settles(() => void line('Minha lista, Na lista'))
    await ends(false)
    await settles(() => void line('Minha lista, Fora da lista'))
    const notice = await play.canvas.findByText(NOT_SAVED)
    const under = notice.getBoundingClientRect()
    if (
      under.top < line('Minha lista').getBoundingClientRect().bottom - 7 ||
      under.bottom > line('Já vi').getBoundingClientRect().top + 7
    )
      throw new Error('It is not said under the line')
    await play.userEvent.click(line(TRY_AGAIN))
    await settles(() => void line('Minha lista, Na lista'))
    await ends(true)
    await settles(() => {
      line('Minha lista, Na lista')
      if (play.canvas.queryByText(NOT_SAVED)) throw new Error('Still said')
    })
    await play.userEvent.click(line('Sua nota'))
    await play.userEvent.click(button('4 de 5 estrelas'))
    await settles(() => void line('Sua nota, 4 de 5 estrelas'))
    await ends(false)
    await settles(() => void line('Sua nota, Sem nota'))
    await play.canvas.findByText(NOT_SAVED)
  },
}

/** The longer list and the themes (#3841, #3842) are beside Parecidos: the
 * next ones come by themselves, the filters stay on the phone, and the remote
 * opens "Por tema" and stays on it. */
export const TVParecidosPorTema = {
  ...remote,
  render: () => <Filme television />,
  play: async (play: TvPage) => {
    await read()
    await play.userEvent.click(line('Parecidos'))
    await opensBeside('Parecidos', NEXT)
    if (play.canvas.queryByLabelText('Filtros'))
      throw new Error('Filters on the TV')
    await play.canvas.findByText('Por tema')
    const tab = play.canvas.getByRole('tab', { name: 'Por tema' })
    tab.focus()
    await play.userEvent.keyboard('{Enter}')
    button('Cidade pequena')
    button('Família')
    button('Cidade pequena, família, aconchegante')
    similar()
    if (!document.activeElement?.textContent.includes('Por tema'))
      throw new Error('The focus left Por tema')
  },
}

export const TVMenuOver = {
  ...tv,
  render: () => <Filme television />,
  play: async (play: TvPage) => {
    await read()
    await menuOver('Início')(play)
  },
}

const wholeCrew = titleClient(WHOLE_CREW_PAGE)

/** The ten roles of the Ficha técnica (#3813), each in its row. */
async function tenRoles(play: Play) {
  await sections(play)
  for (const { label: role, value } of WHOLE_CREW_PAGE.about.ficha!) {
    await play.canvas.findByText(role)
    await play.canvas.findByText(value)
  }
  play.canvas.queryByText('Figurino')?.scrollIntoView({ block: 'end' })
}

export const PhoneFicha = {
  ...phone,
  render: () => <Filme television={false} reads={wholeCrew} />,
  play: tenRoles,
}

const WHOLE_CREW = 'Ver toda a equipe'

const wentTo: string[] = []

/** Ver toda a equipe (#3814): a sheet of more than a hundred people, of whom
 * only those near the screen are drawn; a person with a page opens it on the
 * site, and the focus goes back to the button after. */
export const PhoneEquipe = {
  ...phone,
  render: () => (
    <Filme television={false} openWeb={(path) => wentTo.push(path)} />
  ),
  play: async (play: Play) => {
    await sections(play)
    const opener = button(WHOLE_CREW)
    opener.focus()
    await play.userEvent.click(opener)
    const sheet = () => document.querySelector('[role="dialog"]')
    const says = (words: string) => sheet()?.textContent.includes(words)
    await until(
      'the crew is listed',
      () => !!says('Direção, Roteiro, Produção'),
    )
    // Caio Quadros has no photo.
    if (!says('CQ')) throw new Error('No initials')
    if (says('Zuleica Maia')) throw new Error('It draws the whole list')
    wentTo.length = 0
    await play.userEvent.click(
      button('Helena Prates, Direção, Roteiro, Produção'),
    )
    if (wentTo.join() !== '/nome/Q9000001') throw new Error('No page of hers')
    await play.userEvent.click(button('Fechar'))
    await until('the focus is back', () => document.activeElement === opener)
    await play.userEvent.click(opener)
    await until('it opens again', () => !!says('Helena Prates'))
  },
}

/** The crew did not come: she asks again. */
export const PhoneEquipeFailed = {
  ...phone,
  render: () => <Filme television={false} reads={crewFailsOnce()} />,
  play: async (play: Play) => {
    await sections(play)
    await play.userEvent.click(button(WHOLE_CREW))
    const says = (words: string) =>
      !!document.querySelector('[role="dialog"]')?.textContent.includes(words)
    await until('it says so', () => says('Não deu para carregar a equipe.'))
    await play.userEvent.click(button('Tentar de novo'))
    await until('the crew is listed', () => says('Helena Prates'))
  },
}

function crewFailsOnce(): typeof client {
  let failed = false
  return {
    ...client,
    fullCrew: async () => {
      if (failed) return client.fullCrew()
      failed = true
      throw new Error('offline')
    },
  }
}

/** The ring of a row in the right column stands clear of its words, and the
 * column does not cut it (#3968). */
function ringsClear(content: Element) {
  const scroll = [...content.querySelectorAll('*')].find(
    (piece) => getComputedStyle(piece).overflowX !== 'visible',
  )!
  const cut = scroll.getBoundingClientRect().left
  const rows = [...content.querySelectorAll('[tabindex="0"]')].filter(
    ({ textContent }) => textContent,
  )
  if (!rows.length) throw new Error('No row in the column')
  for (const row of rows) {
    const { left } = row.getBoundingClientRect()
    const words = document.createRange()
    words.selectNodeContents(row)
    if (left < cut) throw new Error(row.textContent + ' is cut by the column')
    if (words.getBoundingClientRect().left - left < 6)
      throw new Error('The ring is on the words of ' + row.textContent)
  }
}

export const TVFicha = {
  ...remote,
  render: () => <Filme television reads={wholeCrew} />,
  play: async (play: TvPage) => {
    await read()
    await play.userEvent.click(line('Sobre'))
    await tenRoles(play)
    ringsClear(
      play.canvasElement.querySelector('[data-testid="columns-content"]')!,
    )
    // The long lists are not for the remote (#3812, #3814, #3815), and of the
    // videos it has the trailer alone (#3838).
    for (const words of [FOREIGN, NAMES, VIDEOS, WHOLE_CREW])
      if (play.canvas.queryByText(words)) throw new Error('The TV has ' + words)
  },
}
