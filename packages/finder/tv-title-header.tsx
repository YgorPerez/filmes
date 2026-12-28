// The top of a title's page on the TV (#3964): its picture from edge to edge
// and, over it at the left, the logo, the facts, the two notes and the
// synopsis. Her list (tv-title-list.tsx) goes on right under them. The phone's
// is `title-header.tsx`.
import { type ReactNode, useRef, useState } from 'react'
import { type LayoutChangeEvent, Text, View } from 'react-native'
import { reportFailure } from './failure-report'
import { FilmLogo } from './film-logo'
import { TrailerPicture, useHeroTrailer } from './hero-trailer'
import { large } from './home-hero'
import { Image } from './image'
import { useRoom } from './palette'
// The app's pieces by name: a story would take the site's (`platform.tsx`).
import { Facts, Original } from './platform.native'
import type { Film } from './screens'
import { headerFacts, Scores } from './title-header'
import type { TitlePage } from './title-page'
import { Text as Words } from './ui/text'
import { useViewport } from './viewport-root'

/** The logo's room, over the facts. */
const LOGO_ROOM = { width: 320, height: 76 }

/** How wide the words go: past them the picture is clear. */
const WORDS = 'max-w-[540px]'

/** How much of the room covers the picture, at each percent of its width. */
const SHADE = [
  [0.92, 0],
  [0.9, 40],
  [0.78, 62],
  [0.35, 82],
  [0.1, 100],
] as const

/** The room over the picture: at the left, under the words, and at the foot,
 * where the page goes on. */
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

/** The picture behind the page, past its margins; without a wide one, the
 * poster whole at the right. The trailer goes over the wide one. */
function Picture({
  film,
  children,
}: {
  film: Pick<Film, 'backdrop' | 'poster'>
  children: ReactNode
}) {
  const [failed, fail] = useState<readonly string[]>([])
  function failedPicture(uri: string) {
    reportFailure({ operation: 'page', code: 'image_load_failed' })
    fail((previous) => [...previous, uri])
  }
  const had = (uri?: string | null) =>
    uri && !failed.includes(uri) ? uri : undefined
  const wide = had(film.backdrop)
  const poster = had(film.poster && large(film.poster))
  if (!wide && !poster) return null
  return (
    <View
      testID="title-still"
      importantForAccessibility="no-hide-descendants"
      className="absolute -inset-x-12 -top-24 aspect-[16/9] overflow-hidden"
      style={{ pointerEvents: 'none' }}
    >
      {wide ? (
        <>
          <Image
            source={{ uri: wide }}
            onError={() => failedPicture(wide)}
            className="absolute inset-0"
          />
          <Shade />
          {children}
        </>
      ) : (
        <Image
          source={{ uri: poster! }}
          onError={() => failedPicture(poster!)}
          className="absolute top-32 right-12 h-80 aspect-[2/3] rounded-md"
        />
      )}
    </View>
  )
}

/** What the trailer behind the words lets her do. */
export type TrailerControls = Pick<
  ReturnType<typeof useHeroTrailer>,
  'stop' | 'stopped' | 'sound' | 'loud'
>

export function TvTitleHeader({
  film,
  page,
  away = false,
  cutSynopsis,
  children,
}: {
  film: Film
  page?: TitlePage
  /** She is in one of its sections: the trailer stops. */
  away?: boolean
  /** Told whether the lines leave some of the synopsis out. */
  cutSynopsis?: (cut: boolean) => void
  /** Under the words, with what the trailer lets her do. */
  children: (trailer: TrailerControls) => ReactNode
}) {
  const backdrop = page?.about.backdrop ?? film.backdrop
  const trailer = useHeroTrailer(
    { ...film, trailer: film.trailer ?? page?.about.trailer },
    !!backdrop && !away,
  )
  const { fontScale } = useViewport()
  return (
    <View className="gap-4">
      <Picture film={{ backdrop, poster: film.poster }}>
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
      </Picture>
      <View testID="title-header" className={WORDS + ' gap-[7px]'}>
        <View
          accessible
          role="heading"
          accessibilityLabel={film.title}
          className="items-start"
        >
          <FilmLogo url={film.logo ?? page?.about.logo} room={LOGO_ROOM}>
            <Words variant="display" role="presentation" accessible={false}>
              {film.title}
            </Words>
          </FilmLogo>
        </View>
        {film.originalTitle && film.originalTitle !== film.title && (
          <Original>{film.originalTitle}</Original>
        )}
        <Facts badge={null}>{headerFacts(film, page)}</Facts>
        <View className="flex-row flex-wrap items-end gap-x-8 gap-y-1">
          <Scores
            imdb={film.imdbRating}
            votes={page?.about.votes}
            predicted={page?.you?.predicted}
          />
          {page?.about.brazil && (
            <Text className="text-caption text-fg-2">
              {page.about.brazil.replace(' · ', '\n')}
            </Text>
          )}
        </View>
        {film.synopsis && (
          <Synopsis
            text={film.synopsis}
            lines={fontScale > 1 ? undefined : 3}
            cut={cutSynopsis}
          />
        )}
      </View>
      {children(trailer)}
    </View>
  )
}

const synopsisText = 'font-regular text-body-l text-fg leading-[24px]'

/** The synopsis in up to `lines`. */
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
    // In a section the page's top has no size.
    const { height } = event.nativeEvent.layout
    if (!height) return
    heights.current[part] = height
    const { shown, whole } = heights.current
    if (shown > 0 && whole > 0) cut?.(whole > shown + 1)
  }
  return (
    <View>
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
