import { useState, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import type { Episode, Season } from './client'
import { DownloadAction } from './downloads'
import { BackLink } from './page-parts'
import { PhoneEpisode, SeasonCards, SeasonSelector } from './phone-episodes'
import { PlayLabel } from './play-action'
import { EpisodePicker } from './screens'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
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
import { TitleSections } from './title-sections'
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
// the TV who is watching, her progress, and the season she is on with a
// Vi até aqui on her next episode.

export default {
  title: 'Screens/Serie',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined
const done = async () => undefined

const client = titleClient(SHOW_PAGE)

/** Where she stopped, from Continuar assistindo. */
const resume = SHELF.unfinished?.find((item) => item.id === SHOW.id)
const INTERRUPTED = {
  episode: resume?.episode?.episode,
  position: resume?.position,
}

/** A season's or an episode's Baixar, as the page offers it. */
function download(target: Season | Episode) {
  const season = 'episodes' in target
  return (
    <DownloadAction
      client={downloads}
      mode={season ? 'season' : 'single'}
      title={
        season ? 'Baixar temporada ' + target.number : 'Baixar ' + target.code
      }
      short={season ? 'Baixar temporada inteira' : undefined}
      icon={!season}
      save={done}
    />
  )
}

/** `ShowEpisodes` of `show-episodes.tsx`, from the story's seasons and her history. */
function Episodes({
  television,
  viewer,
  layout,
}: {
  television: boolean
  layout: (parts: {
    play: ReactNode
    under: ReactNode
    episodes: ReactNode
  }) => ReactNode
  viewer?: ShowProgressView
}) {
  const [current, setCurrent] = useState<number>()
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
        <Choice onPress={press}>
          <Text className={label}>{chooseEpisode}</Text>
        </Choice>
      </View>
    ),
    under: television && (
      <>
        <Text className={label}>Quem está assistindo?</Text>
        <View className="flex-row flex-wrap gap-2">
          <View className="p-[13px]">
            <Text className={label}>✓ {ANA.name}</Text>
          </View>
        </View>
      </>
    ),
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
                download={download(chosen)}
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
            const watched = progress.watched.includes(item.episode)
            const next = viewer ? viewer.next === item.code : resumed
            const mark = !watched && next && (
              <Choice
                quiet
                compact
                accessibilityLabel={`Vi até aqui, ${item.code}, ${progress.name}`}
                onPress={press}
              >
                <Text className={label}>Vi até aqui</Text>
              </Choice>
            )
            const menu = !watched && !next && (
              <Choice
                quiet
                compact
                accessibilityLabel={'Mais sobre ' + item.code}
                onPress={press}
              >
                <Text className={label}>•••</Text>
              </Choice>
            )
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
                mark={mark}
                menu={menu}
                position={resumed ? INTERRUPTED.position : undefined}
                play={press}
                download={download(item)}
              />
            )
          }}
        />
      </View>
    ),
  })
}

function Serie({ television }: { television: boolean }) {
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
        rare={(menu) => [
          !television && <SuppliedChoice key="proprio" menu={menu} />,
        ]}
        account={account}
        name={ANA.name}
        listen={listen}
        person={ANA.person}
        film={SHOW.id}
        client={client}
        television={television}
        open={press}
        show
        synopsis={SHOW.synopsis}
        room={pageRoom(pageWidth(width, television), television, 'film')}
      >
        {({ page, actions, more, draw }) => (
          <Episodes
            television={television}
            viewer={page?.viewerProgress}
            layout={({ play, under, episodes }) =>
              draw(
                <>
                  {!television && (
                    <View className="flex-row items-center justify-between">
                      <BackLink label="Catálogo" onPress={press} />
                      {more}
                    </View>
                  )}
                  <TitleHeader
                    film={SHOW}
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

type Play = { canvas: { findByText: (text: string) => Promise<HTMLElement> } }

/** The episodes come with her progress, once the page is read. */
const episodes = async ({ canvas }: Play) => {
  await canvas.findByText('Continuar T2:E4')
}

export const Phone = {
  ...phone,
  render: () => <Serie television={false} />,
  play: episodes,
}

export const TV = { ...tv, render: () => <Serie television />, play: episodes }
