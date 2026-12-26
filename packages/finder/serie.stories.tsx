import { useState, type ComponentProps, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { DownloadAction } from './downloads'
import { EPISODE_MENU, episodeMark } from './episode-marks'
import { BackLink } from './page-parts'
import type { Season, ShelfData } from './client'
import type { ShowProgress } from './personal'
import { SeasonSelector } from './phone-episodes'
import { PlayLabel } from './play-action'
import { phoneDestination } from './send-to-phone'
import type { Film } from './screens'
import {
  SeasonRowView,
  SeasonSheet,
  useKeptSeason,
  type EpisodesPart,
} from './season-part'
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
  LONG_PAGE,
  LONG_PROGRESS,
  LONG_SEASONS,
  LONG_SHOW,
  longSynopsis,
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
  showAction,
  type ShowProgressView,
} from './title-page'
import { TitleHeader } from './title-header'
import { TITLE_PAGE } from './title-page'
import { seasonPlace, seasonRows } from './title-rows'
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
// story's seasons and history, with the same rows (`title-rows.ts`). Continuar T2:E4 and Escolher episódio, on
// the TV who is watching, her progress, and the season she is on, each
// episode with its ⋯ (`episode-menu.tsx`, #2977).

export default {
  title: 'Screens/Serie',
  // The phone's long Temporada has a file of its own.
  excludeStories: ['Serie', 'LONG', 'LOOKED_FOR'],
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

/** What a story of a series shows. */
type Series = {
  show: Film
  seasons: readonly Season[]
  progress: ShowProgress
  reads: typeof client
  /** Where she stopped, from Continuar assistindo. */
  resume?: NonNullable<ShelfData['unfinished']>[number]
  /** The code she looked for (T1E250). */
  lookupCode?: string
}

const VILA: Series = {
  show: SHOW,
  seasons: SEASONS,
  progress: SHOW_PROGRESS,
  reads: client,
  resume: SHELF.unfinished?.find((item) => item.id === SHOW.id),
}

const TWICE: Series = { ...VILA, reads: twice }

/** One Temporada of 291 Episódios (#3471), and she is on the 250th. */
export const LONG: Series = {
  show: LONG_SHOW,
  seasons: LONG_SEASONS,
  progress: LONG_PROGRESS,
  reads: titleClient(LONG_PAGE),
}

/** She never saw it, and looked for its 250th Episódio. */
export const LOOKED_FOR: Series = {
  ...LONG,
  progress: { ...LONG_PROGRESS, watched: [], next: 'T1:E1' },
  reads: titleClient({
    ...LONG_PAGE,
    viewerProgress: { watched: [], next: 'T1:E1' },
  }),
  lookupCode: 'T1:E250',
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

/** Her history once Vi até aqui marked up to `through`. */
function marked(
  { seasons, progress }: Series,
  through: string | undefined,
): ShowProgress {
  const all = seasons.flatMap((season) => season.episodes)
  const at = all.findIndex((item) => item.episode === through)
  if (at < 0) return progress
  return {
    ...progress,
    watched: all.slice(0, at + 1).map((item) => item.episode),
    next: all[at + 1]?.code ?? null,
  }
}

/** `ShowEpisodes` of `show-episodes.tsx`, from the story's seasons and her history. */
function Episodes({
  television,
  tvOpen,
  plays,
  series,
  viewer,
  open,
  layout,
}: {
  television: boolean
  tvOpen: boolean
  plays: boolean
  series: Series
  /** Opens Episódios. */
  open: () => void
  layout: (parts: {
    play: ReactNode
    under: ReactNode
    episodes: EpisodesPart
  }) => ReactNode
  viewer?: ShowProgressView
}) {
  const { show, seasons, resume, lookupCode } = series
  const interrupted = resume?.episode?.episode
  const [current, setCurrent] = useState<number>()
  const [undo, setUndo] = useState<string>()
  const [turn, setTurn] = useState(lookupCode ? 1 : 0)
  const progress = marked(series, undo)
  const now = viewer && progress
  const { play: primary } = showAction(
    seasons.flatMap((s) => s.episodes.filter((e) => e.playable)),
    now,
    interrupted,
  )
  const chosen = seasonFor(seasons, current, {
    interrupted,
    next: now?.next,
  })!
  const total = seasons.reduce((sum, row) => sum + row.episodes.length, 0)
  const { start, target } = seasonPlace(chosen.episodes, {
    lookupCode,
    interrupted,
    viewer: now,
  })
  const kept = useKeptSeason(chosen.number, start, television)
  const rows = seasonRows(chosen, {
    progress: true,
    earlier: kept.earlier,
    // Every other one has a still, at an address of its own.
    details: new Map(
      chosen.episodes
        .filter((item) => item.number % 2 === 0)
        .map((item) => [
          item.episode,
          { ...item, still: FILM.backdrop! + '#' + item.number },
        ]),
    ),
    viewer: now,
    watched: new Set(progress.watched),
    resume: resume && {
      episode: interrupted,
      position: resume.position,
      percent: cardInfo(resume).percent,
    },
    target,
    markOf: (episode) => episodeMark(episode, { ...progress, undo }),
  })
  const shared: Omit<ComponentProps<typeof SeasonSheet>, 'rows'> = {
    kept,
    television,
    history: ({ key, mark }) =>
      mark && {
        state: mark,
        name: progress.name,
        press: () => setUndo(mark === 'undo' ? undefined : key),
      },
    more: plays
      ? (item) => (
          <>
            {tvOpen && <TvAction play={press} />}
            <DownloadAction
              client={downloads}
              mode="single"
              title={television ? EPISODE_MENU.toTv : EPISODE_MENU.toPhone}
              save={done}
            />
            {television ? (
              sendToPhone(show.id, item.season, item.episode)
            ) : (
              <SuppliedChoice inSheet />
            )}
          </>
        )
      : undefined,
  }
  return layout({
    play: (
      <View className="flex-row flex-wrap items-center gap-2">
        {primary && (
          <Choice primary preferred onPress={press}>
            <PlayLabel>{primary.label}</PlayLabel>
          </Choice>
        )}
        {tvOpen && <TvAction play={press} />}
        <Choice
          onPress={() => {
            open()
            setTurn((now) => now + 1)
          }}
        >
          <Text className={label}>{chooseEpisode}</Text>
        </Choice>
      </View>
    ),
    under: null,
    episodes: {
      rows,
      going:
        target && turn > 0
          ? { row: target.episode, turn, opening: turn === 1 && !!lookupCode }
          : undefined,
      draw: (row) => (
        <SeasonRowView
          {...shared}
          row={row}
          progress={
            <Text accessibilityLiveRegion="polite" className={label}>
              {progress.name} · {progress.watched.length} de {total} vistos
              {' · Próximo: ' + progress.next}
            </Text>
          }
          controls={
            <SeasonSelector
              seasons={seasons}
              chosen={chosen}
              select={setCurrent}
              download={
                plays && (
                  <DownloadAction
                    client={downloads}
                    mode="season"
                    title={'Baixar temporada ' + chosen.number}
                    short="Baixar temporada"
                    save={done}
                  />
                )
              }
            />
          }
          play={press}
          seriesImage={show.backdrop}
        />
      ),
      over: <SeasonSheet {...shared} rows={rows} />,
    },
  })
}

/** `tvOpen`: Finder is open on a TV that remembers this phone (#3037).
 * `plays`: false in a Casa that does not play (#2610). */
export function Serie({
  television,
  tvOpen = false,
  plays = true,
  series = VILA,
}: {
  television: boolean
  tvOpen?: boolean
  plays?: boolean
  series?: Series
}) {
  const { show, reads } = series
  const { width } = useViewport()
  const { posterWidth } = catalogLayout(
    pageWidth(width, television),
    television,
  )
  return (
    <ScreenFrame television={television} tab="today" scrolls={false}>
      <TitleSections
        title={show.title}
        group={false}
        rare={() => []}
        account={account}
        name={ANA.name}
        listen={listen}
        person={ANA.person}
        film={show.id}
        client={reads}
        television={television}
        open={press}
        askSimilar={press}
        show
        synopsis={show.synopsis}
        room={pageRoom(pageWidth(width, television), television, 'film')}
      >
        {({ page, actions, more, draw, openTab }) => (
          <Episodes
            open={() => openTab('episodes')}
            television={television}
            tvOpen={tvOpen}
            plays={plays}
            series={series}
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
                    film={show}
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

/** The Episódios on the page, in order, by what their cards say. */
const shown = () =>
  [...document.querySelectorAll('[aria-label]')]
    .map((node) => /^Reproduzir (\S+)/.exec(node.getAttribute('aria-label')!))
    .flatMap((found) => found?.[1] ?? [])

function opensOn(first: string, count: number) {
  const codes = shown()
  if (codes[0] !== first || codes.length !== count)
    throw new Error(
      `${codes.length} from ${codes[0]}, not ${count} from ${first}`,
    )
}

/** 291 Episódios (#3471): her next one first, and the 249 before it one press
 * away, there and back. The TV draws them all until its own ticket (#3473). */
async function long(page: Page) {
  await page.canvas.findByText('Assistir T1:E250')
  const click = pressing(page.userEvent)
  opensOn('T1:E250', 42)
  await click('Ver os 249 episódios anteriores')
  opensOn('T1:E1', 291)
  await click('Recolher os anteriores')
  opensOn('T1:E250', 42)
}

/** What she opened in a tab is as she left it: the Episódios before hers, and
 * a role's names in Sobre. */
async function tabs(page: Page) {
  await page.canvas.findByText('Assistir T1:E250')
  const click = pressing(page.userEvent)
  const tab = async (name: string) =>
    page.userEvent.click(await find('[role=tab]', name))
  await click('Ver os 249 episódios anteriores')
  await tab('Sobre')
  await click('Roteiro: mais 2')
  await tab('Episódios')
  opensOn('T1:E1', 291)
  await tab('Sobre')
  await page.canvas.findByText(
    'Helena Prates, Caio Vilela, Iara Souto, Dora Lins, Beto Maia',
  )
}

/** What of the page says `words`, one node for each time it is drawn. */
const saying = (words: string) =>
  [...document.querySelectorAll<HTMLElement>('div, span, h1, h2, h3')].filter(
    (node) => !node.childElementCount && node.textContent === words,
  )

/** A synopsis is on its card once, and one that two lines cut is read whole
 * (#3471): in the sheet, or, for an Episódio with nothing to do, in the card. */
async function synopsis(page: Page) {
  await page.canvas.findByText('Assistir T1:E250')
  const click = pressing(page.userEvent)
  await click('Ver os 249 episódios anteriores')
  // Nothing to do on it but Vi até aqui, and its synopsis is whole.
  await find('[role=button]', `Vi até aqui, T1:E250, ${ANA.name}`)
  // This one is cut, so it has a sheet too.
  await find('[role=button]', 'Mais sobre T1:E252')
  // She saw it: nothing at all to do.
  const [seen, ...copies] = saying(longSynopsis(249))
  if (!seen || copies.length) throw new Error(`${copies.length} copies`)
  // Drawn whole once its lines were told, some frames after the press.
  const cut = () => seen.scrollHeight > seen.clientHeight
  for (let i = 0; i < 60 && cut(); i++) await new Promise(requestAnimationFrame)
  if (cut()) throw new Error('The synopsis is cut, with nowhere to read it')
  await click('Mais sobre T1:E252')
  await find('[role=dialog] *', longSynopsis(252))
}

const phonePage = { ...phone, render: () => <Serie television={false} /> }
const tvPage = { ...tv, render: () => <Serie television /> }

export const Phone = { ...phonePage, play: episodes }
export const PhoneMenu = { ...phonePage, play: menu }
export const PhoneCast = { ...phonePage, play: cast }
export const PhoneOtherRelease = {
  ...phone,
  render: () => <Serie television={false} series={TWICE} />,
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
const NOTED: Series = {
  ...VILA,
  show: { ...SHOW, imdbRating: 8.1 },
  reads: titleClient({
    ...SHOW_PAGE,
    you: {
      ...SHOW_PAGE.you!,
      predicted: {
        value: 8.4,
        confidence: 0.72,
        caption: 'Nota prevista para você: 8,4, com 72% de confiança.',
      },
    },
  }),
}
const noted = () => <Serie television series={NOTED} />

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
  render: () => <Serie television series={TWICE} />,
  play: other,
}
/** One Temporada of 291 Episódios. */
const tvLong = { ...tv, render: () => <Serie television series={LONG} /> }
export const TVLong = { ...tvLong, play: long }
export const TVLongTabs = { ...tvLong, play: tabs }
/** A Casa that does not play: no episode has downloads. */
export const TVSynopsis = {
  ...tv,
  render: () => <Serie television series={LONG} plays={false} />,
  play: synopsis,
}
