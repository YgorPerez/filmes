// The first screen of a title's page on the phone and the TV (#2948): the
// still, the poster beside the title, its facts and its two notes, then the play
// and what she does with it (title-actions.tsx).
import { type ReactNode, useRef, useState } from 'react'
import { type LayoutChangeEvent, Pressable, Text, View } from 'react-native'
import { Image } from './image'
import { TitleCard as Poster } from './cinema'
import { TrailerPicture, useHeroTrailer } from './hero-trailer'
import { RING } from './focus-ring'
import { useColors } from './palette'
// The app's pieces by name: a story would take the site's (`platform.tsx`).
import { Facts, Identity, Original, Title } from './platform.native'
import { PosterView } from './poster-view'
import type { Film } from './screens'
import { Stars } from './star-scale'
import { predictedCaption } from './stars'
import { decimalText } from './title-card'
import { titleFacts } from './title-facts'
import { TITLE_PAGE, type TitlePage, type TitleYou } from './title-page'
import { TRAILER_PLAY, TRAILER_SOUND } from './trailer'
import { READING } from './page-parts'
import { Button } from './ui/button'
import { Text as Words } from './ui/text'
import { useStill } from './use-still'
import { useViewport } from './viewport-root'

const small = 'text-caption text-fg-2'

/** The page's room over the picture, `alpha` of it. */
function useRoom() {
  const { canvas } = useColors()
  return (alpha: number) =>
    canvas +
    Math.round(alpha * 255)
      .toString(16)
      .padStart(2, '0')
}

/** How much of the room covers the TV's still, at each percent of its width: the
 * words run past its half, so it thins out later than Início's. */
const SHADE = [
  [0.92, 0],
  [0.9, 45],
  [0.8, 65],
  [0.62, 80],
  [0.3, 100],
] as const

/** The room over the TV's still: at the left, under the words, and at the
 * foot, where the page goes on. */
function Shade() {
  const room = useRoom()
  return (
    <>
      <View
        className="absolute inset-0"
        style={{
          backgroundImage: `linear-gradient(to right, ${SHADE.map(([alpha, at]) => `${room(alpha)} ${at}%`).join(', ')})`,
        }}
      />
      <View
        className="absolute inset-0"
        style={{
          backgroundImage: `linear-gradient(to top, ${room(1)} 0%, ${room(0)} 45%)`,
        }}
      />
    </>
  )
}

/** The still behind the header, past the page's margins. The phone's fades
 * into the room before the title starts, so it reads at any length. */
function Still({
  uri,
  television,
  children,
}: {
  uri: string
  television: boolean
  /** Over the still: the trailer. */
  children: ReactNode
}) {
  const room = useRoom()
  return (
    <View
      testID="title-still"
      importantForAccessibility="no-hide-descendants"
      className={
        'absolute overflow-hidden ' +
        (television
          ? '-inset-x-12 -top-24 aspect-[16/9]'
          : '-inset-x-4 top-0 aspect-[16/9]')
      }
      style={{ pointerEvents: 'none' }}
    >
      <Image source={{ uri }} className="absolute inset-0" />
      {television ? (
        <Shade />
      ) : (
        <View
          className="absolute inset-0"
          style={{
            backgroundImage: `linear-gradient(to bottom, ${room(0.15)} 10%, ${room(1)} 50%)`,
          }}
        />
      )}
      {children}
    </View>
  )
}

/** The phone's poster, which a tap shows over the whole screen (#3497), as on
 * the site. One with no picture opens nothing. The libraries that zoom it
 * load with the first one she opens: `PosterView` is asked for only then. */
function OpenPoster({ film }: { film: Film }) {
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState<string>()
  const still = useStill()
  const { title, poster } = film
  const card = (
    <Poster
      film={film}
      caption={false}
      onNoPicture={() => setFailed(poster ?? undefined)}
    />
  )
  if (!poster || failed === poster) return card
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Ampliar o pôster de ${title}`}
        onPress={() => setOpen(true)}
        // The ring's room is outside the poster, which keeps its size.
        className={`m-[-3px] rounded-md active:opacity-82 ${RING}`}
      >
        {card}
      </Pressable>
      {open && (
        <PosterView
          title={title}
          poster={poster}
          still={still}
          close={() => setOpen(false)}
        />
      )}
    </>
  )
}

/** The top of the title page: the poster beside the title, its facts and
 * its two notes, the IMDb's and, in amber, the app's for whoever chooses, as
 * the web's `FilmHeader`. `play` is the screen's main action: on the TV in
 * the header, beside the poster, on the phone under it, from edge to edge.
 * The still is behind it (#2948): the TV's from edge to edge, dark under the
 * words, and the phone's over the title. */
export function TitleHeader({
  film,
  card = film,
  page,
  posterWidth,
  television,
  play,
  more,
  actions,
  cutSynopsis,
}: {
  film: Film
  /** The poster's own card, with how much she saw. */
  card?: Film
  page?: TitlePage
  posterWidth: number
  television: boolean
  play?: ReactNode
  /** The TV's ⋯, beside its play. */
  more?: ReactNode
  /** Her marks and her stars, under the play. */
  actions?: ReactNode
  /** Told whether the TV's lines leave some of the synopsis out. */
  cutSynopsis?: (cut: boolean) => void
}) {
  const still = page?.about.backdrop ?? film.backdrop
  const brazil = page?.about.brazil
  const trailer = useHeroTrailer(
    { ...film, trailer: film.trailer ?? page?.about.trailer },
    television && !!still,
  )
  const { fontScale } = useViewport()
  // What keeps the tabs on the TV's first screen (#3553). A series has more
  // rows. Sobre has the whole of what they cut (#3576).
  const lines = film.kind === 'show' ? 2 : 3
  const trailerButtons = trailer.stop && (
    <>
      <Button focusable onPress={trailer.stop}>
        <Words>{trailer.stopped ? TRAILER_PLAY.on : TRAILER_PLAY.off}</Words>
      </Button>
      {trailer.sound && (
        <Button focusable onPress={trailer.sound}>
          <Words>{trailer.loud ? TRAILER_SOUND.off : TRAILER_SOUND.on}</Words>
        </Button>
      )}
    </>
  )
  // A film's play has room beside it for them; a series' has Escolher episódio.
  const beside = film.kind !== 'show' && fontScale < 1.4 && trailerButtons
  const first = (
    <>
      {television && (more || beside) ? (
        <View className="flex-row items-center gap-2">
          <View className="flex-1">{play}</View>
          {beside}
          {more}
        </View>
      ) : (
        play
      )}
      {actions}
      {trailerButtons && !beside && (
        <View className="flex-row flex-wrap gap-2">{trailerButtons}</View>
      )}
    </>
  )
  return (
    <View className="gap-4">
      {still && (
        <Still uri={still} television={television}>
          {trailer.film && (
            <TrailerPicture
              film={trailer.film}
              loud={trailer.loud}
              started={trailer.started}
              className="absolute inset-0"
            >
              <Shade />
            </TrailerPicture>
          )}
        </Still>
      )}
      {still && !television && <View className="h-24" />}
      <View className="flex-row items-start gap-4">
        <View style={{ width: posterWidth }}>
          {television ? (
            <Poster film={card} caption={false} />
          ) : (
            <OpenPoster film={card} />
          )}
        </View>
        <Identity testID="title-header">
          <Title as="h1">{film.title}</Title>
          {film.originalTitle && film.originalTitle !== film.title && (
            <Original>{film.originalTitle}</Original>
          )}
          <Facts badge={null}>
            {[
              titleFacts({ ...film, imdbRating: null }),
              film.genres?.join(', '),
              page?.about.ageRating && TITLE_PAGE.rating(page.about.ageRating),
            ]
              .filter(Boolean)
              .join(' · ')}
          </Facts>
          {brazil && !television && <Text className={small}>{brazil}</Text>}
          <View className="flex-row flex-wrap items-end gap-x-8 gap-y-1">
            <Scores
              imdb={film.imdbRating}
              votes={page?.about.votes}
              predicted={page?.you?.predicted}
              television={television}
            />
            {/* A line of its own would push the tabs off the TV's first
                screen (#3812). */}
            {brazil && television && (
              <Text className={small}>{brazil.replace(' · ', '\n')}</Text>
            )}
          </View>
          {television && film.synopsis && (
            <Synopsis
              text={film.synopsis}
              lines={fontScale > 1 ? undefined : lines}
              cut={cutSynopsis}
            />
          )}
          {television && <View className="gap-3">{first}</View>}
        </Identity>
      </View>
      {!television && first}
    </View>
  )
}

const synopsisText = 'font-regular text-body-l text-fg leading-[24px]'

/** The TV's synopsis in up to `lines`. */
function Synopsis({
  text,
  lines,
  cut,
}: {
  text: string
  lines?: number
  cut?: (cut: boolean) => void
}) {
  const heights = useRef({ shown: 0, whole: 0 })
  const measure = (part: 'shown' | 'whole') => (event: LayoutChangeEvent) => {
    heights.current[part] = event.nativeEvent.layout.height
    const { shown, whole } = heights.current
    if (shown > 0 && whole > 0) cut?.(whole > shown + 1)
  }
  return (
    <View className={READING}>
      <Text
        numberOfLines={lines}
        onLayout={measure('shown')}
        className={synopsisText}
      >
        {text}
      </Text>
      {/* The same words with no limit, only to be measured. */}
      <Text
        accessible={false}
        aria-hidden
        importantForAccessibility="no"
        onLayout={measure('whole')}
        className={synopsisText + ' absolute w-full opacity-0'}
        style={{ pointerEvents: 'none' }}
      >
        {text}
      </Text>
    </View>
  )
}

function Scores({
  imdb,
  votes,
  predicted,
  television,
}: {
  television: boolean
  imdb?: number | null
  votes?: string
  predicted?: TitleYou['predicted']
}) {
  if (imdb == null && !predicted) return null
  return (
    <View
      className={
        'flex-row flex-wrap gap-x-5 gap-y-1 ' + (television ? '' : 'py-1.5')
      }
    >
      {imdb != null && (
        <View accessible className="shrink">
          <Text className="text-title-m text-fg">{decimalText(imdb)}</Text>
          <Text className={small}>
            {['IMDb', votes].filter(Boolean).join(' · ')}
          </Text>
        </View>
      )}
      {predicted && (
        <View
          accessible
          accessibilityLabel={predicted.caption}
          className="shrink"
        >
          <Stars
            rating={predicted.value}
            predicted
            className="text-title-m"
            size={18}
          />
          <Text className={small}>
            {predictedCaption(predicted.confidence)}
          </Text>
        </View>
      )}
    </View>
  )
}
