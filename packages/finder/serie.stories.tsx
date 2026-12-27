import { useState, type ComponentProps, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { DownloadAction } from './downloads'
import type { EpisodeRange } from './episode-ranges'
import { EPISODE_MENU, episodeMark } from './episode-marks'
import { BackLink } from './page-parts'
import type { Season, ShelfData } from './client'
import type { ShowProgress } from './personal'
import { SeasonSelector } from './phone-episodes'
import { PlayLabel, TvPlay } from './play-action'
import { phoneDestination } from './send-to-phone'
import type { Film } from './screens'
import {
  firstCard,
  SeasonRowView,
  SeasonSheet,
  useKeptSeason,
  type EpisodesPart,
} from './season-part'
import { onScreen, readable, uncut } from './story-fit'
import { menuOver } from './story-menu'
import { ScreenFrame } from './story-screen'
import {
  columnLine,
  comesInTo,
  columnSays,
  goIn,
  opensBeside,
  remoteOnLine,
} from './story-columns'
import { find, press as pressing, settles, type Play } from './story-press'
import {
  firstScreen,
  goBack,
  line,
  listSays,
  remote,
  remoteOn,
  ShownPage,
  vertical,
} from './story-title-list'
import { framed, framedLargeText, phone, tv } from './story-rooms'
import { useStorySimilar } from './story-similar'
import {
  account,
  ANA,
  downloads,
  FILM,
  listen,
  LONG_PAGE,
  LONG_PROGRESS,
  LONG_SEASONS,
  LONGEST_PROGRESS,
  LONGEST_SEASONS,
  MANY_SEASONS,
  LONGER_SEASONS,
  LONG_SHOW,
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
import { seasonLines, seasonPlace, seasonRows } from './title-rows'
import { TitleSections } from './title-sections'
import { TvAction } from './tv-action'
import { TvTitleHeader } from './tv-title-header'
import { type EpisodesLine, StartOver } from './tv-title-list'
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
  // The long Temporada has a file of its own.
  excludeStories: ['Serie', 'LONG', 'LONGER', 'LONGEST', 'LOOKED_FOR'],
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

/** The same with 350, and a second Temporada. */
export const LONGER: Series = { ...LONG, seasons: LONGER_SEASONS }

/** A Temporada of 1,180 Episódios (#3967), and she is on its 600th. */
export const LONGEST: Series = {
  ...LONG,
  seasons: LONGEST_SEASONS,
  progress: LONGEST_PROGRESS,
  reads: titleClient({ ...LONG_PAGE, viewerProgress: LONGEST_PROGRESS }),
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
    line: EpisodesLine
    episodes: EpisodesPart
  }) => ReactNode
  viewer?: ShowProgressView
}) {
  const { show, seasons, resume, lookupCode } = series
  const interrupted = resume?.episode?.episode
  const [current, setCurrent] = useState<number>()
  const [undo, setUndo] = useState<string>()
  // The TV's remote goes to a card: hers, or the first there is.
  const [landing, land] = useState<'hers' | 'first' | undefined>(
    lookupCode ? 'hers' : undefined,
  )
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
  const { target, ...places } = seasonPlace(chosen.episodes, {
    lookupCode,
    interrupted,
    viewer: now,
  })
  const kept = useKeptSeason(chosen, places, { television, lookupCode })
  const rows = seasonRows(kept, {
    progress: true,
    next: seasons[seasons.indexOf(chosen) + 1]?.number,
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
  const select = (number: number) => {
    land(undefined)
    setCurrent(number)
    kept.choseSeason()
  }
  const selector = {
    seasons,
    chosen,
    select,
    ranges: kept.whole.ranges,
    first: kept.window.first,
    selectRange: (range: EpisodeRange) => {
      land('first')
      kept.chooseRange(range)
    },
    reading: kept.reading,
    television,
  }
  const landsOn =
    landing && (landing === 'first' ? firstCard(rows) : target?.episode)
  const choose = () => {
    open()
    kept.reach(target?.episode)
    land('hers')
  }
  return layout({
    line: { press: choose, preferred: !primary },
    play: television ? (
      primary && (
        <>
          <TvPlay preferred press={press}>
            {primary.label}
          </TvPlay>
          {primary.stopped && <StartOver press={press} />}
        </>
      )
    ) : (
      <View className="flex-row flex-wrap items-center gap-2">
        {primary && (
          <Choice primary preferred onPress={press}>
            <PlayLabel>{primary.label}</PlayLabel>
          </Choice>
        )}
        {tvOpen && <TvAction play={press} />}
        <Choice onPress={choose}>
          <Text className={label}>{chooseEpisode}</Text>
        </Choice>
      </View>
    ),
    under: null,
    episodes: {
      rows,
      seasons: {
        lines: seasonLines(seasons),
        open: chosen.number,
        choose: select,
      },
      going: kept.going(rows, target),
      landing: landsOn,
      long: kept.whole.ranges.length
        ? { reading: kept.reading, bar: <SeasonSelector {...selector} /> }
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
              {...selector}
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
          landing={landsOn}
          landed={() => land(undefined)}
          onward={(to) => {
            land('first')
            if ('season' in to) setCurrent(to.season)
            kept.wentOn('range' in to ? to.range : undefined)
          }}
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
  const similarList = useStorySimilar({ television })
  const { width } = useViewport()
  const { posterWidth } = catalogLayout(
    pageWidth(width, television),
    television,
  )
  return (
    <ScreenFrame television={television} tab="today" scrolls={false}>
      <ShownPage />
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
        similarList={similarList}
        openWeb={press}
        explore={press}
        show
        synopsis={show.synopsis}
        room={pageRoom(pageWidth(width, television), television, 'film')}
      >
        {({ page, actions, more, draw, openTab, cutSynopsis, list, away }) => (
          <Episodes
            open={() => openTab('episodes')}
            television={television}
            tvOpen={tvOpen}
            plays={plays}
            series={series}
            viewer={page?.viewerProgress}
            layout={({ play, under, line, episodes }) =>
              draw(
                <>
                  {television ? (
                    <TvTitleHeader
                      film={show}
                      page={page}
                      away={away}
                      cutSynopsis={cutSynopsis}
                    >
                      {(trailer) => list({ play, episodes: line, trailer })}
                    </TvTitleHeader>
                  ) : (
                    <>
                      <View className="flex-row items-center justify-between">
                        <BackLink label="Voltar" onPress={press} />
                        {more}
                      </View>
                      <TitleHeader
                        film={show}
                        page={page}
                        posterWidth={posterWidth}
                        play={play}
                        actions={actions}
                      />
                    </>
                  )}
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

/** The episodes come with her progress, once the page is read. With 100 or
 * fewer in the season, nothing offers its ranges (#3475). */
const episodes = async ({ canvas }: Page) => {
  await canvas.findByText('Continuar T2:E4')
  if (document.querySelector('[aria-label^="Escolher faixa"]'))
    throw new Error('A short season has ranges')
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

/** Opens a part of the page: its tab, or its line on the TV. */
async function part(page: Page, name: string) {
  await episodes(page)
  await page.userEvent.click(
    document.querySelector('[data-testid="title-list"]')
      ? line(name)
      : await find('[role=tab]', name),
  )
}

/** The Elenco (#3178): a photo, and the initial of who has none. */
async function cast(page: Page) {
  await part(page, 'Elenco')
  await page.canvas.findByText('Rosa Amaral')
}

/** Sobre, down to the link to the other release (#3377). */
async function other(page: Page) {
  await part(page, 'Sobre')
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

/** Her first screen on the TV (#3964): Continuar and Episódios come first. */
export const TV = {
  ...remote,
  render: noted,
  play: async (page: TvPage) => {
    await episodes(page)
    await remoteOn('Continuar T2:E4')
    await listSays([
      'Continuar T2:E4',
      'Começar do início',
      'Episódios',
      'Minha lista, Na lista',
      'Já vi, Visto',
      'Sua nota, 4 de 5 estrelas',
      'Por que',
      'Sobre',
      'Elenco',
      'Parecidos',
      'Nunca mais',
    ])
    vertical()
    firstScreen(page.canvasElement, SHOW.synopsis!)
    readable(page.canvasElement)
  },
}
export const TVAbout = {
  ...tv,
  render: noted,
  play: async (page: TvPage) => {
    await part(page, 'Sobre')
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
export const TVMenu = {
  ...tvPage,
  play: async (page: TvPage) => {
    await part(page, 'Episódios')
    await menu(page)
  },
}
/** Episódios opens on her Temporada and her Episódio (#3967), with the remote
 * on it. Back comes to the Temporada's line and then to the list's, as many
 * times as she goes. */
export const TVEpisodes = {
  ...tvPage,
  ...remote,
  play: async (page: TvPage) => {
    for (let time = 0; time < 2; time++) {
      await part(page, 'Episódios')
      await remoteOn('Continuar T2:E4 · Fim de estação')
      await settles(() => onScreen([document.activeElement!]))
      await columnSays(['Temporada 1, 6 episódios', 'Temporada 2, 6 episódios'])
      goBack()
      await remoteOnLine('Temporada 2, 6 episódios')
      goBack()
      await remoteOn('Episódios')
      await settles(() => {
        if (!line('Continuar').offsetParent) throw new Error('No list')
      })
    }
  },
}
const MANY: Series = { ...VILA, seasons: MANY_SEASONS }

/** She passes over Temporadas: only the one the remote rests on is drawn, with
 * no OK, and Right goes to its first Episódio, or to hers. */
export const TVSeasons = {
  ...remote,
  render: () => <Serie television series={MANY} />,
  play: async (page: TvPage) => {
    const season = (number: number) => `Temporada ${number}, 6 episódios`
    await part(page, 'Episódios')
    await remoteOn('Continuar T2:E4')
    goBack()
    await remoteOnLine(season(2))
    const drawn = new Set<string>()
    const see = new MutationObserver(() => {
      for (const card of document.querySelectorAll(
        '[data-testid="columns-content"] [aria-label*=":E"]',
      ))
        drawn.add(/T\d+/.exec(card.ariaLabel!)![0])
    })
    see.observe(document.body, { childList: true, subtree: true })
    for (const number of [3, 4, 5, 6]) columnLine(season(number)).focus()
    await opensBeside(season(6), 'T6:E1')
    see.disconnect()
    if ([...drawn].join() !== 'T6') throw new Error('Drawn: ' + [...drawn])
    await remoteOnLine(season(6))
    await comesInTo('Reproduzir T6:E1 · A chegada')
    goIn()
    await remoteOn('Reproduzir T6:E1')
    goBack()
    await remoteOnLine(season(6))
    columnLine(season(2)).focus()
    await opensBeside(season(2), 'T2:E4')
    goIn()
    await remoteOn('Continuar T2:E4')
  },
}
export const TVCast = { ...tvPage, play: cast }
export const TVOtherRelease = {
  ...tv,
  render: () => <Serie television series={TWICE} />,
  play: other,
}
