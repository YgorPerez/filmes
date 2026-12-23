import { useState, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import type { Episode, Season } from './client'
import { DownloadAction } from './downloads'
import { BackLink } from './page-parts'
import { PhoneEpisode, SeasonSelector } from './phone-episodes'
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
import {
  chooseEpisode,
  seasonFor,
  showAction,
  type ShowProgressView,
} from './title-page'
import { TitleHeader, TitleSections } from './title-sections'
import { TvAction } from './tv-action'
import { catalogLayout, pageWidth } from './viewport'
import { useViewport } from './viewport-root'
import { ViewingChoices } from './viewing-choices'

// The page of a series on the phone and the TV (#2723, path `/serie/$id`),
// in the order of `title-screen.tsx`: the header
// with her next episode to play, then the page's sections with the
// episodes among them, and the synopsis last. The episodes are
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
  tvOpen,
  viewer,
  header,
  actions,
}: {
  television: boolean
  tvOpen: boolean
  header: (play: ReactNode) => ReactNode
  viewer?: ShowProgressView
  actions: ReactNode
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
  return (
    <>
      {header(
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
        </View>,
      )}
      {television && (
        <>
          <Text className={label}>Quem está assistindo?</Text>
          <View className="flex-row flex-wrap gap-2">
            <View className="p-[13px]">
              <Text className={label}>✓ {ANA.name}</Text>
            </View>
          </View>
        </>
      )}
      <Text accessibilityLiveRegion="polite" className={label}>
        {progress.name} · {progress.watched.length} de {total} vistos
        {' · Próximo: ' + progress.next}
      </Text>
      {actions}
      <EpisodePicker
        seasons={[chosen]}
        resume={INTERRUPTED.episode}
        season={(number, rows) => (
          <View key={number} style={{ gap: 8 }}>
            <SeasonSelector
              seasons={SEASONS}
              chosen={chosen}
              select={setCurrent}
              download={download(chosen)}
            />
            {rows}
          </View>
        )}
        row={(item, resumed) => {
          const watched = progress.watched.includes(item.episode)
          const next = viewer ? viewer.next === item.code : resumed
          const mark =
            !watched &&
            (next ? (
              <Choice
                quiet
                compact
                accessibilityLabel={`Vi até aqui, ${item.code}, ${progress.name}`}
                onPress={press}
              >
                <Text className={label}>Vi até aqui</Text>
              </Choice>
            ) : (
              <Choice
                quiet
                compact
                accessibilityLabel={'Mais sobre ' + item.code}
                onPress={press}
              >
                <Text className={label}>•••</Text>
              </Choice>
            ))
          return (
            <PhoneEpisode
              key={item.episode}
              preferred={false}
              item={item.number % 2 ? item : { ...item, still: FILM.backdrop! }}
              watched={watched}
              resumed={resumed}
              next={next}
              mark={mark}
              position={resumed ? INTERRUPTED.position : undefined}
              play={press}
              download={
                <>
                  {tvOpen && <TvAction code={item.code} play={press} />}
                  {download(item)}
                </>
              }
            />
          )
        }}
      />
    </>
  )
}

/** `tvOpen`: Finder is open on a TV that remembers this phone (#3037). */
function Serie({
  television,
  tvOpen = false,
}: {
  television: boolean
  tvOpen?: boolean
}) {
  const { width } = useViewport()
  const { posterWidth } = catalogLayout(
    pageWidth(width, television),
    television,
  )
  return (
    <ScreenFrame television={television} tab="today" layout="film">
      {!television && <BackLink label="Catálogo" onPress={press} />}
      <TitleSections
        title={SHOW.title}
        group={false}
        registration={false}
        account={account}
        name={ANA.name}
        listen={listen}
        person={ANA.person}
        film={SHOW.id}
        client={client}
        television={television}
        open={press}
      >
        {(page, actions, tabs) => (
          <>
            <Episodes
              television={television}
              tvOpen={tvOpen}
              viewer={page?.viewerProgress}
              header={(play) => (
                <>
                  <TitleHeader
                    film={SHOW}
                    page={page}
                    posterWidth={posterWidth}
                    television={television}
                    play={play}
                  />
                  {/* A series offers it once, over its episodes. */}
                  {!television && <SuppliedChoice />}
                  <ViewingChoices person={ANA.person} request={noChoices} />
                </>
              )}
              actions={
                <>
                  {actions}
                  {tabs}
                </>
              }
            />
            <Text
              numberOfLines={television ? 4 : 6}
              className="text-body-l text-fg"
            >
              {SHOW.synopsis}
            </Text>
          </>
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

/** Finder is open on a TV that remembers this phone (#3037). */
export const PhoneTvOpen = {
  ...phone,
  render: () => <Serie television={false} tvOpen />,
  play: episodes,
}

export const TV = { ...tv, render: () => <Serie television />, play: episodes }
