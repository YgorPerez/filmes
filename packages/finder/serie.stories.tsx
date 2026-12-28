import { useState, type ComponentProps, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { DownloadAction } from './downloads'
import type { EpisodeRange } from './episode-ranges'
import { episodeCommentTarget } from './social-views'
import { viewingSelection } from './handoff'
import { ConversationButton, EpisodeComments } from './episode-comments'
import { EPISODE_MENU, episodeMark, partMark, partKey } from './episode-marks'
import { PartSelector } from './part-selector'
import { partsOver } from './story-parts'
import { BackLink } from './page-parts'
import type { Season, ShelfData } from './client'
import type { ShowProgress } from './personal'
import { SeasonSelector } from './phone-episodes'
import { PlayLabel } from './play-action'
import { phoneDestination } from './send-to-phone'
import type { Film } from './screens'
import {
  firstCard,
  SeasonRowView,
  SeasonSheet,
  useKeptSeason,
  type EpisodesPart,
} from './season-part'
import { readable, titleOnScreen, uncut } from './story-fit'
import { menuOver } from './story-menu'
import { ScreenFrame } from './story-screen'
import {
  find,
  onTv,
  press as pressing,
  settles,
  type Play,
} from './story-press'
import { framed, framedLargeText, phone, tv } from './story-rooms'
import { stateSite } from './story-show-state'
import { useStorySimilar } from './story-similar'
import { Announcements } from './announcements'
import { useCardMarks } from './card-marks'
import {
  account,
  ANA,
  downloads,
  FILM,
  listen,
  LONG_PAGE,
  LONG_PROGRESS,
  LONG_SEASONS,
  LONGER_SEASONS,
  LONG_SHOW,
  noChoices,
  SEASONS,
  SHOW,
  SHOW_PAGE,
  SHELF,
  SHOW_PROGRESS,
  titleClient,
  writtenReader,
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
import { withSeason } from './title-page'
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
  // The long Temporada has a file of its own.
  excludeStories: ['Serie', 'LONG', 'LONGER', 'LOOKED_FOR'],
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
  parts?: boolean
  child?: boolean
  covered?: boolean
  show: Film
  seasons: readonly Season[]
  progress: ShowProgress
  reads: typeof client
  /** Where she stopped, from Continuar assistindo. */
  resume?: NonNullable<ShelfData['unfinished']>[number]
  /** The code she looked for (T1E250). */
  lookupCode?: string
  /** The season its card stood for. */
  opensAt?: number
}

const VILA: Series = {
  show: SHOW,
  seasons: SEASONS,
  progress: SHOW_PROGRESS,
  reads: client,
  resume: SHELF.unfinished?.find((item) => item.id === SHOW.id),
}

const split = SEASONS.map(({ number, episodes }) => ({
  number,
  episodes: episodes.map((item) => ({
    ...item,
    year: 2023 + number,
    absolute: (number - 1) * 6 + item.number,
  })),
}))
const cuts = partsOver(split, [
  { label: 'Temporada 1', size: 6, rating: 9 },
  { label: 'Temporada 2, parte 1', size: 3 },
  { label: 'Temporada 2, parte 2', size: 3 },
])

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
  const { show, seasons, resume, lookupCode, opensAt } = series
  const interrupted = resume?.episode?.episode
  const [opened, setOpened] = useState<string>()
  const [current, setCurrent] = useState(opensAt)
  const [undo, setUndo] = useState<string>()
  // The TV's remote goes to a card: hers, or the first there is.
  const [landing, land] = useState<'hers' | 'first' | undefined>(
    lookupCode ? 'hers' : undefined,
  )
  const [parts, setParts] = useState(cuts)
  const batch = parts.find((part) => partKey(part.episodes) === undo)
  const progress = batch
    ? {
        ...series.progress,
        watched: [...series.progress.watched, ...batch.episodes],
      }
    : marked(series, undo)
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
    seasons: seasons.length,
    progress: true,
    next: seasons[seasons.indexOf(chosen) + 1]?.number,
    // Every other one has a still, at an address of its own.
    details: new Map(
      chosen.episodes
        .filter((item) => series.covered || item.number % 2 === 0)
        .map((item) => [
          item.episode,
          series.covered &&
          item.episode !== opened &&
          !progress.watched.includes(item.episode)
            ? { ...item, hidden: true, title: '', synopsis: undefined }
            : { ...item, still: FILM.backdrop! + '#' + item.number },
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
    empty: chosen.episodes.length ? undefined : chosen.number,
  })
  const group = series.child
    ? [ANA, { ...ANA, person: 'teo', child: { age: 8, maxRating: 'L' } }]
    : [ANA]
  const { noConversation } = viewingSelection(
    [ANA],
    ANA,
    undefined,
    group.map((p) => p.person),
    group,
  )
  const destination =
    landing && (landing === 'first' ? firstCard(rows) : target?.episode)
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
            {!noConversation && (
              <ConversationButton
                account={conversationAccount}
                viewer="ana"
                code={item.code}
                target={episodeCommentTarget(show.id, item)}
                television={television}
              />
            )}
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
  const selector = {
    parts: series.parts && (
      <PartSelector
        parts={parts}
        seasons={seasons.length}
        television={television}
        name={ANA.name}
        watched={new Set(progress.watched)}
        markOf={(episodes) => partMark(episodes, { ...progress, undo })}
        change={(key) => setUndo(key === undo ? undefined : key)}
        retry={press}
        rate={async (part, value) => {
          setParts(
            parts.map((row) =>
              row === part
                ? {
                    ...row,
                    rating: value ? { value, date: '2026-11-20' } : null,
                  }
                : row,
            ),
          )
          return true
        }}
        go={(part) => {
          const season = seasons.find((s) => s.number === part.from.season)!
          setCurrent(season.number)
          kept.choosePart(season, part.episodes[0]!)
          land('first')
        }}
      />
    ),
    seasons,
    chosen,
    select: (number: number) => {
      setCurrent(number)
      kept.choseSeason()
    },
    ranges: kept.whole.ranges,
    first: kept.window.first,
    selectRange: (range: EpisodeRange) => {
      land('first')
      kept.chooseRange(range)
    },
    reading: kept.reading,
    television,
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
            kept.reach(target?.episode)
            land('hers')
          }}
        >
          <Text className={label}>{chooseEpisode}</Text>
        </Choice>
      </View>
    ),
    under: null,
    episodes: {
      rows,
      going: kept.going(rows, target),
      landing: destination,
      long: kept.whole.ranges.length
        ? { reading: kept.reading, bar: <SeasonSelector {...selector} /> }
        : undefined,
      draw: (row) => (
        <SeasonRowView
          {...shared}
          landing={destination}
          landed={() => land(undefined)}
          reveal={(item) => setOpened(item.episode)}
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
                plays &&
                chosen.episodes.length > 0 && (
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
  const marks = useCardMarks(reads, ANA)
  const similarList = useStorySimilar({ television })
  const { width } = useViewport()
  const { posterWidth } = catalogLayout(
    pageWidth(width, television),
    television,
  )
  return (
    <ScreenFrame television={television} tab="today" scrolls={false}>
      <TitleSections
        title={show.title}
        attendees={[ANA.person]}
        rare={() => []}
        marks={marks}
        account={account}
        name={ANA.name}
        listen={listen}
        person={ANA.person}
        film={show.id}
        client={reads}
        television={television}
        open={press}
        openName={press}
        askSimilar={press}
        similarList={similarList}
        explore={press}
        reader={writtenReader(television ? undefined : press)}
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
/** A season that is a Lançamento before the Catálogo has its Episódios
 * (#4085, #4086). */
const emptySeasonPage = (television: boolean) => ({
  ...(television ? tv : phone),
  render: () => (
    <Serie
      television={television}
      series={{
        ...VILA,
        seasons: withSeason(VILA.seasons, 9),
        opensAt: 9,
      }}
    />
  ),
  play: async ({ canvas }: Page) => {
    await canvas.findByText('Ainda não temos os episódios da Temporada 9.')
  },
})
export const PhoneEmptySeason = emptySeasonPage(false)
export const TVEmptySeason = emptySeasonPage(true)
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

const conversationAccount: typeof account = {
  ...account,
  conversation: async (target, reveal, page) => ({
    target,
    page,
    watched: false,
    admin: false,
    total: 1,
    more: false,
    comments: reveal
      ? [
          {
            target,
            id: '2026-11-20-1',
            author: 'bia',
            name: 'Bia',
            written: '2026-11-20',
            edited: null,
            text: 'A carta era dela.',
            spoiler: true,
            hearts: 3,
          },
        ]
      : [],
  }),
}

async function conversation(page: Page) {
  await menu(page)
  await pressing(page.userEvent)('Comentários')
  await find('[role=button]', 'Mostrar mesmo assim')
  if (document.body.innerText.includes('A carta era dela.'))
    throw new Error('Unwatched episode exposed')
  await pressing(page.userEvent)('Mostrar mesmo assim')
  await pressing(page.userEvent)('Mostrar spoiler')
  await find('div', 'A carta era dela.')
}

export const PhoneConversation = {
  ...phonePage,
  play: async (page: Page) => {
    await conversation(page)
    await find('[role=button]', 'Denunciar')
    await find('[role=button]', 'Comentar')
  },
}
export const TVConversation = {
  ...tvPage,
  play: async (page: Page) => {
    await conversation(page)
    if (document.querySelector('textarea'))
      throw new Error('The TV should only read')
  },
}

function thread(television: boolean, count: number) {
  const comments = Array.from({ length: count }, (_, i) => ({
    target: 'episode:tt9050701.2.4',
    id: '2026-11-20-' + i,
    author: 'ana',
    name: 'Ana',
    written: '2026-11-20',
    edited: null,
    text: 'Eu queria voltar ao começo e rever essa cena com a carta.',
  }))
  return (
    <EpisodeComments
      television={television}
      code="T2:E4"
      viewer="ana"
      close={press}
      target="episode:tt9050701.2.4"
      account={{
        ...account,
        conversation: async (target, _, page) => ({
          target,
          page,
          watched: true,
          admin: false,
          more: false,
          total: count,
          comments,
        }),
      }}
    />
  )
}

// A blocked author and their count are absent from the engine's answer.
export const PhoneEmptyAfterBlock = { ...phone, render: () => thread(false, 0) }
export const TVEmptyAfterBlock = { ...tv, render: () => thread(true, 0) }
export const PhoneLongConversation = {
  ...phone,
  render: () => thread(false, 10),
}
export const TVLongConversation = { ...tv, render: () => thread(true, 10) }

const spoilers = (television: boolean) => ({
  ...(television ? tv : phone),
  render: () => (
    <Serie television={television} series={{ ...VILA, covered: true }} />
  ),
  play: async (page: Page) => {
    await episodes(page)
    const reveal = await find('[role=button]', 'Mostrar detalhes de T2:E4')
    if (
      document.body.textContent?.includes('Fim de estação') ||
      document.querySelector('[aria-label*="Fim de estação"]')
    )
      throw new Error('The covered title is visible or read aloud')
    await page.userEvent.click(reveal)
    await page.canvas.findByText('T2:E4 · Fim de estação')
    await find('[role=button]', 'Mostrar detalhes de T2:E5')
  },
})

export const PhoneSpoilers = spoilers(false)
export const TVSpoilers = spoilers(true)

export const PhoneCovered = {
  ...phone,
  render: () => (
    <Serie television={false} series={{ ...VILA, covered: true }} />
  ),
}
export const TVCovered = {
  ...tv,
  render: () => <Serie television series={{ ...VILA, covered: true }} />,
}

/** Pausado and Larguei in the page's ⋯ (#4230), the site's own order. */
function PausedSerie({
  television,
  state,
}: {
  television: boolean
  state?: 'paused'
}) {
  const [series] = useState(() => ({
    ...VILA,
    reads: stateSite(state).client,
  }))
  return (
    <>
      <Serie television={television} series={series} />
      <Announcements />
    </>
  )
}

const paused = async (page: Page) => {
  await episodes(page)
  await pressing(page.userEvent)(TITLE_PAGE.more)
  await find('[role=dialog] [role=button]', 'Pausado')
}

/** The sheet closes, the foot of the screen has Desfazer, and the page says
 * since when; Desfazer takes it off. */
async function pauses(page: Page) {
  await paused(page)
  const click = pressing(page.userEvent)
  await click('Pausado')
  await page.canvas.findByText('Você pausou esta série', { exact: false })
  await click('Desfazer')
  await click(TITLE_PAGE.more)
  await find('[role=dialog] [role=button]', 'Pausado')
}

export const PhoneAside = {
  ...phone,
  render: () => <PausedSerie television={false} />,
  play: paused,
}
export const TVAside = {
  ...tv,
  render: () => <PausedSerie television />,
  play: paused,
}
export const PhonePaused = { ...PhoneAside, play: pauses }

/** The remote goes to Desfazer, and back to the ⋯ once it is pressed. */
export const TVPaused = {
  ...TVAside,
  play: (page: Page) =>
    onTv(async () => {
      await paused(page)
      const click = pressing(page.userEvent)
      await click('Pausado')
      const undo = await find('[role=button]', 'Desfazer')
      await settles(() => {
        if (document.activeElement !== undo) throw new Error('Not on Desfazer')
      })
      await click('Desfazer')
      const more = await find('[role=button]', TITLE_PAGE.more)
      await settles(() => {
        if (document.activeElement !== more) throw new Error('Not on the ⋯')
      })
    }),
}

export const PhonePausedBefore = {
  ...phone,
  render: () => <PausedSerie television={false} state="paused" />,
  play: async ({ canvas }: Page) => {
    await canvas.findByText('Você pausou esta série', { exact: false })
  },
}

export const TVFamilyMenu = {
  ...tv,
  render: () => (
    <Serie television series={{ ...VILA, covered: true, child: true }} />
  ),
  play: async (page: Page) => {
    await episodes(page)
    await pressing(page.userEvent)('Mais sobre T2:E4')
    await find('[role=button]', 'Baixar nesta TV')
    if (
      document.body.innerText.includes('Comentários') ||
      document.body.innerText.includes('Fim de estação')
    )
      throw new Error('The family menu exposed comments or a protected title')
  },
}

const partsPage = (television: boolean) => ({
  ...(television ? tv : phone),
  render: () => (
    <Serie
      television={television}
      series={{ ...VILA, seasons: split, parts: true }}
    />
  ),
  play: async (page: Page) => {
    await episodes(page)
    const click = pressing(page.userEvent)
    const open = async () => {
      await click('Partes')
      if (television)
        await settles(() => {
          const active = document.activeElement?.getAttribute('aria-label')
          if (!active?.startsWith('Temporada 1,'))
            throw new Error('Part list focus: ' + active)
        })
      await click(
        'Temporada 2, parte 2, T2E4 a T2E6 · nº 10 a 12 · 2025, 3 episódios',
      )
      await page.userEvent.click(
        await find('[role=dialog] [role=button]', '4,5 de 5 estrelas'),
      )
      await click('Tirar a nota da parte')
      await click('Vi esta parte, Temporada 2, parte 2')
      await click('Confirmar')
      await click('Desfazer Vi esta parte')
      await click(
        'Temporada 1, T1E1 a T1E6 · nº 1 a 6 · 2024, Vista, 4,5 de 5 estrelas',
      )
      await click('Ver os episódios de Temporada 1')
      await page.canvas.findByText('Nº 1 na série', { exact: false })
      if (television)
        await settles(() => {
          if (
            !document.activeElement
              ?.getAttribute('aria-label')
              ?.startsWith('Reproduzir T1:E1')
          )
            throw new Error('The remote missed the first episode of the part')
        })
    }
    if (television) await onTv(open)
    else await open()
  },
})
export const PhoneParts = partsPage(false)
export const TVParts = partsPage(true)
