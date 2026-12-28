import { useState } from 'react'
import { ALL_SCORES, SOME_SCORES } from './story-anime-scores'
import type { AnimeScores } from './title-page'
import { AccessibilityInfo, Linking, Text, View } from 'react-native'
import { Choice, label } from './access'
import { DownloadAction } from './downloads'
import { receiveFailures } from './failure-report'
import type { Filters } from './discovery'
import { EPISODE_MENU } from './episode-marks'
import { BackLink } from './page-parts'
import { PageSeen } from './page-seen'
import { PlayLabel } from './play-action'
import { PlayRow } from './play-row'
import { PREVIEW } from './preview-words'
import { phoneDestination } from './send-to-phone'
import { fingerOn } from './story-finger'
import { readable, titleOnScreen, uncut } from './story-fit'
import { menuOver } from './story-menu'
import { TRY_AGAIN } from './announce'
import { find, onTv, pinnedLogo, settles } from './story-press'
import { hardwareBack } from './story-react-native'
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
  WRITTEN,
  writtenReader,
} from './story-titles'
import { SuppliedChoice } from './supplied-choice'
import type { RareActions } from './title-actions'
import { TitleHeader } from './title-header'
import { TitleSections } from './title-sections'
import type { WriteupsReader } from './title-writeups'
import { TvAction } from './tv-action'
import { TvBar } from './tv-bar'
import { catalogLayout, pageRoom, pageWidth } from './viewport'
import { useViewport } from './viewport-root'
import { TITLE_PAGE, type CreditVisit, type TitlePage } from './title-page'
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
  film = FILM,
  reads = client,
  returned,
  open = press,
  openName = press,
  similar: similarOf = {},
  reader = writtenReader(press),
}: {
  television: boolean
  tvOpen?: boolean
  film?: typeof FILM
  reads?: typeof client
  returned?: CreditVisit
  open?: () => void
  openName?: (visit: CreditVisit) => void
  similar?: { filters?: Filters; failed?: boolean }
  reader?: WriteupsReader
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
      <TitleSections
        title={FILM.title}
        attendees={[ANA.person]}
        rare={rareFor(television)}
        watched={done}
        account={account}
        name={ANA.name}
        listen={listen}
        person={ANA.person}
        film={FILM.id}
        client={reads}
        television={television}
        open={open}
        openName={openName}
        returned={returned}
        askSimilar={press}
        similarList={similarList}
        explore={press}
        reader={reader}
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

/** The Finder's Resenhas (#3832), under Onde assistir; with none, no
 * section, as on the pages below. */
const WRITTEN_PAGE = {
  ...FILM_PAGE,
  outside: true,
  writeups: {
    total: WRITTEN.length,
    canReact: true,
    items: WRITTEN.slice(0, 3),
  },
}
const written = titleClient(WRITTEN_PAGE)
const writeups = async (play: Play) => {
  await sections(play)
  const heading = await play.canvas.findByText('Resenhas do Finder')
  await play.canvas.findByLabelText('Ver tudo: Resenhas do Finder')
  heading.scrollIntoView()
}

/** Notícias (#3850, #4537), after the Resenhas and the ones from Trakt
 * (#3833): a card an article, whole, under the warning. */
const reported = titleClient({ ...WRITTEN_PAGE, news: true })
const follows = (before: Node, after: Node) =>
  before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING
const news = async (play: Play) => {
  await sections(play)
  const order = await Promise.all(
    ['Resenhas do Finder', 'Resenhas do Trakt', 'Notícias'].map((title) =>
      play.canvas.findByText(title),
    ),
  )
  if (order.some((section, i) => i && !follows(order[i - 1]!, section)))
    throw new Error('Out of order')
  order[2]!.scrollIntoView()
  const review = await play.canvas.findByText(
    'The Sand Lighthouse review – a slow burn',
  )
  play.canvas.getByLabelText('Powered by The Guardian')
  await settles(() => {
    const drawn = articlesBy(review).filter(({ textContent }) => textContent)
    // The third has no photo, and the one of the fourth does not load.
    const photos = drawn.map((card) => !!card.querySelector('img'))
    if (photos.length < 3 || photos.some((has, i) => has !== i < 2))
      throw new Error('Photos: ' + photos.join())
    for (const card of drawn)
      if (card.scrollHeight > card.clientHeight)
        throw new Error('Cut: ' + card.ariaLabel)
  })
}
/** The cards of the rail `headline` is in. */
const articlesBy = (headline: Element) => [
  ...headline
    .closest('[role="list"]')!
    .querySelectorAll<HTMLElement>('[role="listitem"] [role="button"]'),
]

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

export const PhoneResenhas = {
  ...phone,
  render: () => <Filme television={false} reads={written} />,
  play: writeups,
}

export const PhoneNoticias = {
  ...phone,
  render: () => <Filme television={false} reads={reported} />,
  play: news,
}

export const PhoneNoticiasFonteGrande = {
  ...phone,
  decorators: [framedLargeText],
  render: () => <Filme television={false} reads={reported} />,
  play: news,
}

/** The Guardian had nothing or did not answer, or our server failed: no
 * section. */
const noNews = async (play: Play) => {
  await sections(play)
  play.canvas.queryByText('Notícias')?.scrollIntoView()
  await settles(() => {
    if (play.canvas.queryByText('Notícias')) throw new Error('Still there')
  })
}
export const PhoneNoticiasNenhuma = {
  ...phone,
  render: () => (
    <Filme
      television={false}
      reads={{ ...reported, titleNews: async () => [] }}
    />
  ),
  play: noNews,
}
export const PhoneNoticiasFalha = {
  ...phone,
  render: () => (
    <Filme
      television={false}
      reads={{
        ...reported,
        titleNews: () => Promise.reject(new Error('no answer')),
      }}
    />
  ),
  play: noNews,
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

export const TVNotSaved = {
  ...tv,
  render: () => <Filme television reads={losesOne()} />,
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
    if (play.canvas.queryByText('Resenhas do Finder'))
      throw new Error('Nobody wrote of it')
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

/** The title of a section, once Sobre has it, brought into view. */
const section = async (play: Play, title: string) => {
  await sections(play)
  const heading = await play.canvas.findByText(title)
  heading.scrollIntoView()
}

/** Everything a section has, in the sheet of its "Ver tudo". */
const whole = async (play: Play, title: string) => {
  await play.userEvent.click(
    (await find('[role=button]', PREVIEW.allOf(title))) as HTMLElement,
  )
  await settles(() => {
    if (!document.querySelector('[role="dialog"]')) throw new Error('No sheet')
  })
  return (words: string) =>
    [...document.querySelectorAll<HTMLElement>('[role="dialog"] *')].find(
      ({ textContent, children: inside }) =>
        textContent === words && !inside.length,
    )
}

/** Estreias em outros países (#3812), as a timeline (#4522). */
export const PhoneEstreias = {
  ...phone,
  render: () => <Filme television={false} />,
  play: async (play: Play) => {
    await section(play, FOREIGN)
    await play.canvas.findByText(/^No Brasil: 14 jun 2012 nos cinemas/)
    await play.userEvent.click(await play.canvas.findByText('20 abr 2012'))
    await play.canvas.findByText('Pré-estreia · TP')
  },
}

const VIDEOS = 'Vídeos'
/** The TV's header would play it. */
const withTrailer = (about: TitlePage['about']) =>
  titleClient({
    ...FILM_PAGE,
    about: {
      ...about,
      trailer: 'https://www.youtube.com/watch?v=storyTrailer',
    },
  }) as typeof client
const TEASER = 'O Farol de Areia | Teaser'
/** Its still does not load. */
const FAILED = 'Marina Duarte apresenta a ilha'

/** Vídeos (#3838, #4520): each by its still, the trailer first and largest.
 * Without a still the card has its name and its type. */
export const PhoneVideos = {
  ...phone,
  render: () => (
    <Filme television={false} reads={withTrailer(FILM_PAGE.about)} />
  ),
  play: async (play: Play) => {
    await section(play, VIDEOS)
    const trailer = await find('[role=button]', FILM.title + ', Trailer')
    const teaser = await find('[role=button]', TEASER + ', Teaser')
    const failed = await find('[role=button]', FAILED + ', Especial')
    if (!follows(trailer, teaser)) throw new Error('The trailer is not first')
    if (trailer.clientWidth <= teaser.clientWidth)
      throw new Error('The trailer is not the largest')
    await settles(() => {
      for (const card of [trailer, teaser])
        if (!card.querySelector('img')) throw new Error('No still')
      if (failed.querySelector('img')) throw new Error('A broken still')
    })
    for (const words of [FAILED, 'Especial'])
      if (!failed.textContent.includes(words)) throw new Error('No ' + words)
    if (play.canvas.queryByText('Ver o trailer'))
      throw new Error('The trailer is still at the foot of the page')
  },
}

/** A title whose only video is the trailer. */
export const PhoneSoTrailer = {
  ...phone,
  render: () => (
    <Filme
      television={false}
      reads={{
        ...withTrailer(undated),
        otherVideos: () => Promise.reject(new Error('Asked for a list')),
      }}
    />
  ),
  play: async (play: Play) => {
    await section(play, VIDEOS)
    await find('[role=button]', FILM.title + ', Trailer')
  },
}

/** The largest font keeps the words in the cards. */
export const PhoneVideosFonteGrande = {
  ...phone,
  decorators: [framedLargeText],
  render: () => (
    <Filme television={false} reads={withTrailer(FILM_PAGE.about)} />
  ),
  play: async (play: Play) => {
    await section(play, VIDEOS)
    for (const name of [FILM.title + ', Trailer', TEASER + ', Teaser']) {
      const card = await find('[role=button]', name)
      const { bottom } = card.getBoundingClientRect()
      for (const words of card.querySelectorAll('[dir=auto]'))
        if (words.getBoundingClientRect().bottom > bottom + 1)
          throw new Error(words.textContent + ' leaves its card')
    }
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
    await section(play, VIDEOS)
    await play.userEvent.click(
      (await find('[role=button]', TEASER + ', Teaser')) as HTMLElement,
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
      reads={{ ...client, filmReleases: failsOnce() }}
    />
  ),
  play: async (play: Play) => {
    await section(play, FOREIGN)
    await play.canvas.findByText('Não deu para carregar as estreias.')
    await play.userEvent.click(button(PREVIEW.again))
    await play.canvas.findByText('20 abr 2012')
  },
}

function failsOnce() {
  let failed = false
  return async () => {
    if (failed) return client.filmReleases()
    failed = true
    throw new Error('offline')
  }
}

/** Outros títulos (#3815), as cards (#4523), and the countries in the sheet. */
export const PhoneOutrosTitulos = {
  ...phone,
  render: () => <Filme television={false} />,
  play: async (play: Play) => {
    await section(play, NAMES)
    await play.canvas.findByText('Der Sandleuchtturm')
    const said = await whole(play, NAMES)
    if (!said('Alemanha') || !said('País não informado'))
      throw new Error('Not all of them')
  },
}

/** Sobre, in the order of the spec #4515, the same as the site's. */
const ORDER = [
  'Onde assistir',
  'Vídeos',
  'Resenhas do Finder',
  'Resenhas do Trakt',
  'Notícias',
  'Sagas e coleções',
  'Ficha técnica',
  FOREIGN,
  NAMES,
]
const inOrder = async (play: Play, titles: readonly string[]) => {
  await sections(play)
  const found = await Promise.all(
    titles.map((title) => play.canvas.findByText(title)),
  )
  found.forEach((title, i) => {
    if (i && !follows(found[i - 1]!, title))
      throw new Error(titles[i] + ' is out of order')
  })
}
export const PhoneOrdem = {
  ...phone,
  render: () => <Filme television={false} reads={reported} />,
  play: (play: Play) => inOrder(play, ORDER),
}
export const TVOrdem = {
  ...tv,
  render: () => <Filme television reads={reported} />,
  play: (play: Play) =>
    inOrder(
      play,
      ORDER.filter((title) => title !== VIDEOS),
    ),
}

const {
  brazil: _dates,
  foreignReleases: _others,
  otherTitles: _names,
  otherVideos: _videos,
  trailer: _trailer,
  ...undated
} = FILM_PAGE.about

/** TMDB has no date of it, nor a video (#3838), nor IMDb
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

type TvPlay = Play & { canvasElement: HTMLElement }

/** Her first screen on the TV (#3553), and the lines under it. */
export const TV = {
  ...tv,
  render: () => <Filme television />,
  play: async (play: TvPlay) => {
    await sections(play)
    pinnedLogo()
    // There is no pinch: the poster is only a picture (#3497).
    if (document.querySelector(`[aria-label="${ENLARGE}"]`))
      throw new Error('The remote stops on the poster')
    titleOnScreen(play.canvasElement, FILM.synopsis!)
    readable(play.canvasElement)
    await play.canvas.findByText(/^No Brasil: 14 jun 2012 nos cinemas/)
    await play.canvas.findByText(FOREIGN)
    await play.canvas.findByText(NAMES)
    await play.canvas.findByText(VIDEOS)
    // It fits: Sobre does not say it again.
    await shownIn(FILM.synopsis!, [true])
  },
}

export const TVResenhas = {
  ...tv,
  render: () => <Filme television reads={written} />,
  play: writeups,
}

/** OK on an article shows its QR: the article stays with its publisher. */
export const TVNoticias = {
  ...tv,
  render: () => <Filme television reads={reported} />,
  play: async (play: Play) => {
    await news(play)
    await play.userEvent.click(
      await play.canvas.findByText('The Sand Lighthouse review – a slow burn'),
    )
    await until(
      'the article QR',
      () => !!document.querySelector('[aria-label="QR para abrir no celular"]'),
    )
  },
}

export const TVNoticiasCarregando = {
  ...tv,
  render: () => (
    <Filme
      television
      reads={{ ...reported, titleNews: () => new Promise<never>(() => {}) }}
    />
  ),
  play: async (play: Play) => {
    await sections(play)
    const pending = await play.canvas.findByLabelText('Notícias, Carregando…')
    pending.scrollIntoView()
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

/** The page's own trailer stops while a video of the title plays over it
 * (#4521), and plays again after. */
export const TVVideos = {
  ...tv,
  render: () => <Filme television reads={withTrailer(FILM_PAGE.about)} />,
  play: async (play: Play) => {
    await section(play, VIDEOS)
    const playing = (room: string) =>
      document.querySelectorAll(`${room} [data-testid="trailer"]`).length
    await until('the trailer plays', () => playing('') === 1)
    const teaser = await find('[role=button]', TEASER + ', Teaser')
    await play.userEvent.click(teaser as HTMLElement)
    await until(
      'the video plays alone',
      () => playing('[role="dialog"]') === 1 && playing('') === 1,
    )
    hardwareBack()
    await until(
      'the trailer is back',
      () => playing('[role="dialog"]') === 0 && playing('') === 1,
    )
    // The page was covered, and the remote is where it was.
    await until('the card is back', () => document.activeElement === teaser)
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

/** The title and the page of a name over it (#4518). The phone keeps the
 * title mounted under it, and the TV mounts it again. */
function NameTrip({ television }: { television: boolean }) {
  const [visit, setVisit] = useState<CreditVisit>()
  const [returned, setReturned] = useState<CreditVisit>()
  const back = () => {
    setReturned(visit)
    setVisit(undefined)
  }
  return (
    <>
      {visit && (
        <Choice onPress={back}>
          <Text>Voltar de {visit.name}</Text>
        </Choice>
      )}
      {(!television || !visit) && (
        <PageSeen value={!visit}>
          <View className={visit ? 'hidden' : 'flex-1'}>
            <Filme
              television={television}
              openName={setVisit}
              returned={television ? returned : undefined}
            />
          </View>
        </PageSeen>
      )}
    </>
  )
}

/** OK on a name of the Ficha técnica and on a face of Elenco opens its page,
 * and Back lands on the same name. */
export const TVNome = {
  ...tv,
  render: () => <NameTrip television />,
  play: (play: Play) =>
    onTv(async () => {
      await sections(play)
      const visits = async (words: string, name: string) => {
        const piece = await play.canvas.findByLabelText(words)
        piece.focus()
        await play.userEvent.keyboard('{Enter}')
        await play.userEvent.click(
          await play.canvas.findByText('Voltar de ' + name),
        )
        await until(
          'the focus on ' + name,
          () => document.activeElement?.getAttribute('aria-label') === words,
        )
      }
      await visits('Helena Prates, Direção, Roteiro', 'Helena Prates')
      await play.userEvent.click(
        play.canvas.getByRole('tab', { name: 'Elenco' }),
      )
      await visits('Marina Duarte, Lia', 'Marina Duarte')
    }),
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
    // The next ones come by themselves, and the filters stay on the phone.
    await play.canvas.findByText(NEXT)
    if (play.canvas.queryByLabelText('Filtros'))
      throw new Error('Filters on the TV')
  },
}

/** The remote opens "Por tema" and stays on it. */
export const TVParecidosPorTema = {
  ...tv,
  render: () => <Filme television />,
  play: async (play: Play) => {
    await sections(play)
    await play.canvas.findByText('Parecidos')
    play.canvas.getByRole('tab', { name: 'Parecidos' }).focus()
    await play.userEvent.keyboard('{Enter}')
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
  play: async (play: Play & { canvasElement: HTMLElement }) => {
    await sections(play)
    await menuOver('Início')(play)
  },
}

const wholeCrew = titleClient(WHOLE_CREW_PAGE)

/** The ten roles of the Ficha técnica (#3813): three as portraits (#4524),
 * each other in its row. */
async function tenRoles(play: Play) {
  await sections(play)
  for (const { label: role, value, look } of WHOLE_CREW_PAGE.about.ficha!) {
    if (look) continue
    await play.canvas.findByText(role)
    await play.canvas.findByText(value)
  }
  await play.canvas.findByLabelText('Helena Prates, Direção, Roteiro')
  await play.canvas.findByLabelText('Fábio Nunes, Música')
  play.canvas.queryByText('Figurino')?.scrollIntoView({ block: 'end' })
}

export const PhoneFicha = {
  ...phone,
  render: () => <Filme television={false} reads={wholeCrew} />,
  play: tenRoles,
}

const WHOLE_CREW = 'Ver toda a equipe'

const crewSheet = () => document.querySelector<HTMLElement>('[role="dialog"]')
const crewSays = (words: string) => !!crewSheet()?.textContent.includes(words)

/** The crew's list, which the chips are over. */
function crewList() {
  let node = button('Helena Prates, Direção, Roteiro, Produção').parentElement
  while (node && !(node.scrollHeight > node.clientHeight + 60))
    node = node.parentElement
  if (!node || node.contains(crewSheet())) throw new Error('No list to scroll')
  return node
}

async function openCrew(play: Play) {
  await sections(play)
  await play.userEvent.click(button(WHOLE_CREW))
  await until('the crew is listed', () =>
    crewSays('Direção, Roteiro, Produção'),
  )
  await until('the current department', () => isCurrent('Direção'))
}

/** The chip has the look of the chosen one: react-native-web drops the state a
 * screen reader hears. */
const isCurrent = (department: string) =>
  !!button(department).querySelector('.bg-brand-tint')

/** The title of a department stands at the top of the list. */
const leads = (list: HTMLElement, department: string) => {
  const title = [...list.querySelectorAll('[role="heading"]')].find(
    (node) => node.textContent === department,
  )
  if (!title) return false
  const gap =
    title.getBoundingClientRect().top - list.getBoundingClientRect().top
  return gap >= 0 && gap < 40
}

/** No words of a person go out of the room her line has. */
function crewFits(list: HTMLElement) {
  for (const card of list.querySelectorAll('[aria-label]')) {
    const line = card.parentElement!.parentElement!
    const over =
      card.getBoundingClientRect().bottom - line.getBoundingClientRect().bottom
    if (over > 0)
      throw new Error(`${card.getAttribute('aria-label')} is ${over} over`)
  }
}

/** The portraits, then who has no photo. A linked name opens its page, and
 * Back finds the crew where she left it. */
export const PhoneEquipe = {
  ...phone,
  render: () => <NameTrip television={false} />,
  play: async (play: Play) => {
    await openCrew(play)
    // Caio Quadros has no photo: his name alone, after the portraits.
    if (crewSays('CQ')) throw new Error('Initials in the compact list')
    if (crewSays('Zuleica Maia')) throw new Error('It draws the whole list')
    const helena = () => button('Helena Prates, Direção, Roteiro, Produção')
    const caio = [...crewSheet()!.querySelectorAll('[aria-label]')].find(
      (node) => node.ariaLabel?.startsWith('Caio Quadros'),
    )!
    if (
      caio.getBoundingClientRect().top < helena().getBoundingClientRect().bottom
    )
      throw new Error('A name stands over the portraits')
    crewFits(crewList())
    let heard = false
    crewList().addEventListener('scroll', () => (heard = true), { once: true })
    crewList().scrollTop = 60
    await until('she scrolled', () => heard)
    await new Promise(requestAnimationFrame)
    helena().click()
    await until('her page alone', () => !crewSheet())
    await play.userEvent.click(
      await play.canvas.findByText('Voltar de Helena Prates'),
    )
    await until('back to the crew', () =>
      crewSays('Direção, Roteiro, Produção'),
    )
    await until(
      'the crew where it was',
      () => Math.round(crewList().scrollTop) === 60,
    )
    await play.userEvent.click(button('Fechar'))
    await until('it closes', () => !crewSheet())
  },
}

/** A chip leads to its department, and scrolling marks the current one. Only
 * the photos near what she sees are asked for. */
export const PhoneEquipeDepartamentos = {
  ...phone,
  render: () => <Filme television={false} reads={wholeCrew} />,
  play: async (play: Play) => {
    await openCrew(play)
    const list = crewList()
    const near = () => {
      const photos = list.querySelectorAll('img').length
      if (photos > 40) throw new Error(`${photos} photos at once`)
    }
    near()
    await play.userEvent.click(button('Efeitos visuais'))
    await until('Efeitos visuais on top', () => leads(list, 'Efeitos visuais'))
    if (!isCurrent('Efeitos visuais')) throw new Error('Its chip is not marked')
    near()
    crewFits(list)
    // Too short to reach the top.
    await play.userEvent.click(button('Outras funções'))
    await until('the last one', () => crewSays('Zuleica Maia'))
    if (!isCurrent('Outras funções')) throw new Error('Its chip is not marked')
    list.scrollTop = 0
    await until('Direção again', () => isCurrent('Direção'))
    list.scrollTop = list.scrollHeight
    await until('the end', () => isCurrent('Outras funções'))
    await play.userEvent.click(button('Fotografia'))
    await until('Fotografia on top', () => leads(list, 'Fotografia'))
  },
}

/** A large font: two on a line, and nothing cut. */
export const PhoneEquipeLetraGrande = {
  ...phone,
  decorators: [framedLargeText],
  render: () => <Filme television={false} reads={wholeCrew} />,
  play: async (play: Play) => {
    await openCrew(play)
    crewFits(crewList())
  },
}

/** The remote: OK on a chip lands on its department's first person, OK on her
 * opens her page, and Back finds her. Back in the list goes to the chips. */
export const TVEquipe = {
  ...tv,
  render: () => <NameTrip television />,
  play: (play: Play) =>
    onTv(async () => {
      const on = () => document.activeElement?.ariaLabel ?? ''
      await openCrew(play)
      const opener = button('Direção')
      await until('the first chip', () => document.activeElement === opener)
      button('Som e música').focus()
      await play.userEvent.keyboard('{Enter}')
      const first = 'Ana Luz, Edição de som, Mixagem de som'
      await until('its first person', () => on() === first)
      if (!isCurrent('Som e música')) throw new Error('Its chip is not marked')
      await play.userEvent.keyboard('{Enter}')
      await play.userEvent.click(
        await play.canvas.findByText('Voltar de Ana Luz'),
      )
      await until('back on her', () => on() === first)
      if (!isCurrent('Som e música')) throw new Error('Another department')
      hardwareBack()
      await until(
        'the chips',
        () => document.activeElement === button('Som e música'),
      )
      hardwareBack()
      await until('it closes', () => !crewSheet())
    }),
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

export const TVFicha = {
  ...tv,
  render: () => <Filme television reads={wholeCrew} />,
  play: tenRoles,
}

const anime = titleClient({
  ...FILM_PAGE,
  anime: true,
  about: {
    ...FILM_PAGE.about,
    watchOrder: [
      {
        card: { id: 'tt9016501', title: 'Cais' },
        label: '1. Cais · Já vi',
        next: false,
      },
      {
        card: { id: 'tt9016502', title: 'Cais 2' },
        label: '2. Cais 2 · Próximo',
        next: true,
      },
      {
        card: { id: 'tt9016503', title: 'Cais 3' },
        label: '3. Cais 3 · Resumo',
        next: false,
      },
    ],
    animeThemes: [
      {
        label: 'Abertura · Ep. 1-12',
        name: 'DREAM SOLISTER',
        artist: 'TRUE',
        song: 'https://open.spotify.com/track/59Swm876fBPn9qGsRByJNV',
        video: 'https://animethemes.moe/anime/hibike_euphonium/OP1-NCBD1080',
      },
      {
        label: 'Encerramento · Ep. 8',
        name: 'Música oculta para evitar spoilers',
        artist: '',
        song: null,
        video: null,
      },
    ],
  },
})

export const PhoneAnimeThemes = {
  ...phone,
  render: () => <Filme television={false} reads={anime} />,
  play: async ({ canvas }: Play) => {
    await canvas.findByText('DREAM SOLISTER')
    await canvas.findByText('Música oculta para evitar spoilers')
    button('2. Cais 2 · Próximo')
    button('Ouvir · DREAM SOLISTER')
    button('AnimeThemes · DREAM SOLISTER')
  },
}

export const TVAnimeThemes = {
  ...tv,
  render: () => <Filme television reads={anime} />,
  play: async ({ canvas }: TvPlay) => {
    const name = await canvas.findByText('DREAM SOLISTER')
    button('2. Cais 2 · Próximo')
    if (!name.closest('[tabindex="0"]'))
      throw new Error('The song cannot receive focus')
    if (canvas.queryByText('Ouvir') || canvas.queryByText('AnimeThemes'))
      throw new Error('The TV offers a link')
  },
}

function scoresStory(television: boolean, scores?: AnimeScores) {
  const reads = titleClient({
    ...FILM_PAGE,
    anime: true,
    about: { ...FILM_PAGE.about, ...(scores ? { animeScores: scores } : {}) },
  })
  return {
    ...(television ? tv : phone),
    render: () => <Filme television={television} reads={reads} />,
    play: async ({ canvas, userEvent }: Play) => {
      if (!scores) {
        await canvas.findByText('Onde assistir')
        if (canvas.queryByText('Notas do público'))
          throw new Error('Empty section')
        return
      }
      await canvas.findByText('Notas do público')
      for (const item of scores.visible) button(item.label)
      if (!scores.more.length) {
        if (canvas.queryByText('Mais notas'))
          throw new Error('Empty disclosure')
        return
      }
      if (canvas.queryByText(/Simkl/))
        throw new Error('Extra score already open')
      await userEvent.click(button('Mais notas'))
      for (const item of scores.more) button(item.label)
      await userEvent.click(button('Menos notas'))
    },
  }
}
export const PhoneAnimeScores = scoresStory(false, ALL_SCORES)
export const TVAnimeScores = scoresStory(true, ALL_SCORES)
export const PhoneSomeScores = scoresStory(false, SOME_SCORES)
export const TVSomeScores = scoresStory(true, SOME_SCORES)
export const PhoneNoScores = scoresStory(false)
export const TVNoScores = scoresStory(true)
