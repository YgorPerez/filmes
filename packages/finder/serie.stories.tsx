import { useState, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { DownloadAction } from './downloads'
import { EPISODE_MENU, episodeMark } from './episode-marks'
import { BackLink } from './page-parts'
import { PhoneEpisode, SeasonCards, SeasonSelector } from './phone-episodes'
import { PlayLabel } from './play-action'
import { phoneDestination } from './send-to-phone'
import { EpisodePicker } from './screens'
import { readable, titleOnScreen, uncut } from './story-fit'
import { menuOver } from './story-menu'
import { ScreenFrame } from './story-screen'
import { find, press as pressing, type Play } from './story-press'
import { framed, framedLargeText, phone, tv } from './story-rooms'
import {
  account,
  ANA,
  downloads,
  FILM,
  listen,
  noChoices,
  SEASONS,
  SHOW,
  SHOW_PAGE,
  SHELF,
  SHOW_PROGRESS,
  titleClient,
} from './story-titles'
import { SuppliedChoice } from './supplied-choice'
import { cardInfo } from './title-card'
import {
  chooseEpisode,
  seasonFor,
  seasonStart,
  showAction,
  type ShowProgressView,
} from './title-page'
import { TitleHeader } from './title-header'
import { TITLE_PAGE } from './title-page'
import { TitleSections } from './title-sections'
import { TvAction } from './tv-action'
import { catalogLayout, pageRoom, pageWidth } from './viewport'
import { useViewport } from './viewport-root'
import { ViewingChoices } from './viewing-choices'

// The page of a series on the phone and the TV (#2723, path `/serie/$id`),
// in the order of `title-screen.tsx`: the header
// with her next episode to play, then the page's sections with the
// episodes in the tab it opens on. The episodes are
// `ShowEpisodes` (`show-episodes.tsx`), which reads her
// history from the server: `Episodes` below draws the same pieces from the
// story's seasons and history. Continuar T2:E4 and Escolher episódio, on
// the TV who is watching, her progress, and the season she is on, each
// episode with its ⋯ (`episode-menu.tsx`, #2977).

export default {
  title: 'Screens/Serie',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined
const done = async () => undefined

const client = titleClient(SHOW_PAGE)

/** The IMDb lists the series twice (#3377): the link to its other release. */
const twice = titleClient({
  ...SHOW_PAGE,
  about: {
    ...SHOW_PAGE.about,
    otherRelease: {
      words: TITLE_PAGE.otherRelease({
        title: SHOW.title,
        year: 2024,
        shown: false,
      }),
      card: { id: 'tt9000791', kind: 'show', title: SHOW.title, year: 2024 },
    },
  },
})

/** Where she stopped, from Continuar assistindo. */
const resume = SHELF.unfinished?.find((item) => item.id === SHOW.id)
const INTERRUPTED = {
  episode: resume?.episode?.episode,
  position: resume?.position,
}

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

/** `ShowEpisodes` of `show-episodes.tsx`, from the story's seasons and her history. */
function Episodes({
  television,
  tvOpen,
  viewer,
  layout,
}: {
  television: boolean
  tvOpen: boolean
  layout: (parts: {
    play: ReactNode
    under: ReactNode
    episodes: ReactNode
  }) => ReactNode
  viewer?: ShowProgressView
}) {
  const [current, setCurrent] = useState<number>()
  const [undo, setUndo] = useState<string>()
  const progress = SHOW_PROGRESS
  const { play: primary } = showAction(
    SEASONS.flatMap((s) => s.episodes.filter((e) => e.playable)),
    viewer,
    INTERRUPTED.episode,
  )
  const chosen = seasonFor(SEASONS, current, {
    interrupted: INTERRUPTED.episode,
    next: viewer?.next,
  })!
  const total = SEASONS.reduce((sum, row) => sum + row.episodes.length, 0)
  return layout({
    play: (
      <View className="flex-row flex-wrap items-center gap-2">
        {primary && (
          <Choice primary preferred onPress={press}>
            <PlayLabel>{primary.label}</PlayLabel>
          </Choice>
        )}
        {tvOpen && <TvAction play={press} />}
        <Choice onPress={press}>
          <Text className={label}>{chooseEpisode}</Text>
        </Choice>
      </View>
    ),
    under: null,
    episodes: (
      <View className="gap-4">
        <Text accessibilityLiveRegion="polite" className={label}>
          {progress.name} · {progress.watched.length} de {total} vistos
          {' · Próximo: ' + progress.next}
        </Text>
        <EpisodePicker
          seasons={[chosen]}
          resume={INTERRUPTED.episode}
          season={(number, rows) => (
            <View key={number} className="gap-group">
              <SeasonSelector
                seasons={SEASONS}
                chosen={chosen}
                select={setCurrent}
                download={
                  <DownloadAction
                    client={downloads}
                    mode="season"
                    title={'Baixar temporada ' + chosen.number}
                    short="Baixar temporada"
                    save={done}
                  />
                }
              />
              <SeasonCards
                key={number}
                start={
                  viewer &&
                  seasonStart(chosen.episodes, {
                    interrupted: INTERRUPTED.episode,
                    next: viewer.next,
                  })
                }
              >
                {rows}
              </SeasonCards>
            </View>
          )}
          row={(item, resumed) => {
            const { episode } = item
            const next = viewer ? viewer.next === item.code : resumed
            const watched = progress.watched.includes(episode)
            const state = episodeMark(episode, { ...progress, undo })
            return (
              <PhoneEpisode
                key={item.episode}
                preferred={false}
                item={
                  item.number % 2 ? item : { ...item, still: FILM.backdrop! }
                }
                seriesImage={SHOW.backdrop}
                watched={watched}
                percent={resumed && resume ? cardInfo(resume).percent : 0}
                next={next}
                television={television}
                history={
                  state && {
                    state,
                    name: progress.name,
                    press: () =>
                      setUndo(state === 'undo' ? undefined : episode),
                  }
                }
                more={() => (
                  <>
                    {tvOpen && <TvAction play={press} />}
                    <DownloadAction
                      client={downloads}
                      mode="single"
                      title={
                        television ? EPISODE_MENU.toTv : EPISODE_MENU.toPhone
                      }
                      save={done}
                    />
                    {television ? (
                      sendToPhone(SHOW.id, item.season, episode)
                    ) : (
                      <SuppliedChoice inSheet />
                    )}
                  </>
                )}
                position={resumed ? INTERRUPTED.position : undefined}
                play={press}
              />
            )
          }}
        />
      </View>
    ),
  })
}

/** `tvOpen`: Finder is open on a TV that remembers this phone (#3037). */
function Serie({
  television,
  tvOpen = false,
  reads = client,
  film = SHOW,
}: {
  television: boolean
  tvOpen?: boolean
  reads?: typeof client
  film?: typeof SHOW
}) {
  const { width } = useViewport()
  const { posterWidth } = catalogLayout(
    pageWidth(width, television),
    television,
  )
  return (
    <ScreenFrame television={television} tab="today" scrolls={false}>
      <TitleSections
        title={SHOW.title}
        group={false}
        rare={() => []}
        account={account}
        name={ANA.name}
        listen={listen}
        person={ANA.person}
        film={SHOW.id}
        client={reads}
        television={television}
        open={press}
        askSimilar={press}
        show
        synopsis={SHOW.synopsis}
        room={pageRoom(pageWidth(width, television), television, 'film')}
      >
        {({ page, actions, more, draw }) => (
          <Episodes
            television={television}
            tvOpen={tvOpen}
            viewer={page?.viewerProgress}
            layout={({ play, under, episodes }) =>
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
                    play={play}
                    more={more}
                    actions={actions}
                  />
                  <ViewingChoices person={ANA.person} request={noChoices} />
                  {under}
                </>,
                episodes,
              )
            }
          />
        )}
      </TitleSections>
    </ScreenFrame>
  )
}

type Page = Play & {
  canvas: {
    findByText: (
      text: string,
      options?: { exact: boolean },
    ) => Promise<HTMLElement>
  }
}

/** The episodes come with her progress, once the page is read. */
const episodes = async ({ canvas }: Page) => {
  await canvas.findByText('Continuar T2:E4')
}

/** The ⋯ of the episode she is on: marked, Vi até aqui is its own undo,
 * and back (#2918). */
async function menu(page: Page) {
  await episodes(page)
  const click = pressing(page.userEvent)
  await click('Mais sobre T2:E4')
  await click(`Vi até aqui, T2:E4, ${ANA.name}`)
  await click(`Desfazer Vi até aqui, T2:E4, ${ANA.name}`)
  await find('[role=button]', `Vi até aqui, T2:E4, ${ANA.name}`)
}

/** The Elenco (#3178): a photo, and the initial of who has none. */
async function cast(page: Page) {
  await episodes(page)
  await page.userEvent.click(await find('[role=tab]', 'Elenco'))
  await page.canvas.findByText('Rosa Amaral')
}

/** Sobre, down to the link to the other release (#3377). */
async function other(page: Page) {
  await episodes(page)
  await page.userEvent.click(await find('[role=tab]', 'Sobre'))
  const link = await page.canvas.findByText(
    `Outro lançamento: ${SHOW.title} (2024)`,
  )
  link.scrollIntoView({ block: 'center' })
}

const phonePage = { ...phone, render: () => <Serie television={false} /> }
const tvPage = { ...tv, render: () => <Serie television /> }

export const Phone = { ...phonePage, play: episodes }
export const PhoneMenu = { ...phonePage, play: menu }
export const PhoneCast = { ...phonePage, play: cast }
export const PhoneOtherRelease = {
  ...phone,
  render: () => <Serie television={false} reads={twice} />,
  play: other,
}
/** Finder is open on a TV that remembers this phone (#3037). */
const tvOpenPage = {
  ...phone,
  render: () => <Serie television={false} tvOpen />,
}
export const PhoneTvOpen = { ...tvOpenPage, play: episodes }
/** The sheet of an episode sends it to that TV. */
export const PhoneTvOpenMenu = {
  ...tvOpenPage,
  play: async (page: Page) => {
    await episodes(page)
    await pressing(page.userEvent)('Mais sobre T2:E4')
    await find('[role=dialog] [role=button]', 'Assistir na TV')
  },
}
type TvPage = Page & { canvasElement: HTMLElement }

/** A series with both its notes. */
const NOTED = titleClient({
  ...SHOW_PAGE,
  you: {
    ...SHOW_PAGE.you!,
    predicted: {
      value: 8.4,
      confidence: 0.72,
      caption: 'Nota prevista para você: 8,4, com 72% de confiança.',
    },
  },
})
const noted = () => (
  <Serie television reads={NOTED} film={{ ...SHOW, imdbRating: 8.1 }} />
)

/** Her first screen on the TV (#3553), and the lines of Sobre. */
export const TV = {
  ...tv,
  render: noted,
  play: async (page: TvPage) => {
    await episodes(page)
    titleOnScreen(page.canvasElement, SHOW.synopsis!)
    readable(page.canvasElement)
  },
}
export const TVAbout = {
  ...tv,
  render: noted,
  play: async (page: TvPage) => {
    await episodes(page)
    await page.userEvent.click(await find('[role=tab]', 'Sobre'))
    await page.canvas.findByText('Rotten Tomatoes', { exact: false })
    readable(page.canvasElement)
  },
}
export const TVLargeText = {
  ...tv,
  decorators: [framedLargeText],
  render: noted,
  play: async (page: TvPage) => {
    await episodes(page)
    uncut(page.canvasElement.querySelector('[data-testid="title-header"]')!)
  },
}
export const TVMenuOver = {
  ...tvPage,
  play: async (page: TvPage) => {
    await episodes(page)
    await menuOver('Início')(page)
  },
}
export const TVMenu = { ...tvPage, play: menu }
export const TVCast = { ...tvPage, play: cast }
export const TVOtherRelease = {
  ...tv,
  render: () => <Serie television reads={twice} />,
  play: other,
}
