// The card the TV's remote is on, on Início (#3955): open in the row's fixed
// spot, 16:9 and as tall as the posters beside it, with what it says of the
// title right below.
import { useEffect, useState, type ReactNode } from 'react'
import { Animated, StyleSheet, View } from 'react-native'
import { asset } from './asset'
import { FilmLogo } from './film-logo'
import { dark, large } from './home-hero'
import { CARD_REST_MS } from './home-place'
import { Image } from './image'
import type { Film } from './screens'
import { SLIDE_MS, useCrossfade } from './shelf-slide'
import { theme } from './theme'
import { resumeFacts, titleFacts } from './title-facts'
import { Badge } from './ui/badge'
import { Text } from './ui/text'
import type { openCard } from './viewport'

type Box = ReturnType<typeof openCard>

/** The room under the title, at the picture's foot. */
const FOOT = `linear-gradient(to top, ${dark(0.92)} 0%, ${dark(0.8)} 35%, ${dark(0.45)} 60%, ${dark(0)} 100%)`

/** What keeps the title readable over a picture, or over the trailer. */
export const FootShade = () => (
  <View className="absolute inset-0" style={{ backgroundImage: FOOT }} />
)

/** The logo's, in the shade of `FOOT` and clear of a poster alone. */
const LOGO_ROOM = { width: 220, height: 84 }

/** Pictures that were on the page already: the card shows them at once, even
 * to one who holds the arrow (#3957). */
const loaded = new Set<string>()

const pictureOf = (film: Film, failed: readonly string[] = []) =>
  [film.scene, film.backdrop, film.poster && large(film.poster)].find(
    (picture) => picture && !failed.includes(picture),
  )

/** Her Episódio's picture, else the title's wide one; without one, the poster
 * whole at the right; without either, the Finder's F. */
function usePicture(film: Film, fades: boolean, ready?: () => void) {
  const [failed, fail] = useState<readonly string[]>([])
  const uri = pictureOf(film, failed)
  const wide = !!uri && (uri === film.scene || uri === film.backdrop)
  return {
    kind: wide ? 'wide' : uri ? 'poster' : 'none',
    draw: () =>
      uri ? (
        <Image
          testID="wide-picture"
          source={{ uri }}
          // Android fades in only one that was not in memory.
          fadeDuration={fades ? SLIDE_MS : 0}
          onLoad={() => {
            loaded.add(uri)
            ready?.()
          }}
          onError={() => fail([...failed, uri])}
          className={
            wide
              ? 'absolute inset-0'
              : 'absolute top-4 right-4 bottom-4 aspect-[2/3] rounded-sm'
          }
        />
      ) : (
        <Image
          accessible={false}
          source={asset('cover')}
          resizeMode="contain"
          className="absolute top-[8%] right-[6%] h-[84%] w-2/5 opacity-50"
          style={{ tintColor: theme.color.brand }}
        />
      ),
  } as const
}

/** Whether to load the picture: not of a card she only passes with the arrow
 * held, until she stops on it. */
function useStopped(film: Film, passing: () => boolean) {
  const [stopped, stop] = useState(
    () => !passing() || loaded.has(pictureOf(film) ?? ''),
  )
  useEffect(() => {
    if (stopped) return
    const timer = setTimeout(() => stop(true), CARD_REST_MS)
    return () => clearTimeout(timer)
  }, [stopped])
  return stopped
}

/** What stood where the card opens (#3957): the open card of the title she
 * stepped from, or in another row the title's own poster. None as the page
 * opens, with the arrow held or with the system's animations off. */
type Before = Film | 'poster'

export function WideCard({
  film,
  box,
  before,
  still,
  passing,
  marks,
  trailer,
  children,
}: {
  film: Film
  box: Box
  before: () => Before | undefined
  /** The system's animations are off. */
  still: boolean
  /** The arrow is held, and she is on her way past it. */
  passing: () => boolean
  /** The episode and her Já vi, over the title. */
  marks: ReactNode
  /** Over the picture and under the title (#3956). */
  trailer?: ReactNode
  /** Along the card's edges. */
  children?: ReactNode
}) {
  const { under, opacity, ready, late } = useCrossfade(() => {
    const was = before()
    // Over the poster alone, one in memory leaves no room without a picture.
    return was === 'poster' && loaded.has(pictureOf(film) ?? '')
      ? undefined
      : was
  }, true)
  return (
    <View
      testID="wide-card"
      className="overflow-hidden rounded-sm"
      // The dark room's, in the light theme too.
      style={{
        width: box.width,
        height: box.height,
        backgroundColor: theme.color.sunken,
      }}
    >
      {/* In memory for when the card closes, or it would be a grey box. */}
      {!!film.poster && (
        <Image
          source={{ uri: film.poster }}
          className="absolute inset-y-0 left-0 aspect-[2/3]"
        />
      )}
      {under && under !== 'poster' && (
        <View testID="under" className="absolute inset-0">
          <Face film={under} passing={passing} />
        </View>
      )}
      <Animated.View style={[StyleSheet.absoluteFill, { opacity }]}>
        <Face
          film={film}
          fades={late && !still}
          passing={passing}
          marks={marks}
          trailer={trailer}
          ready={ready}
        />
      </Animated.View>
      {children}
    </View>
  )
}

/** The picture with the title at its foot. */
function Face({
  film,
  fades = false,
  passing,
  marks,
  trailer,
  ready,
}: {
  film: Film
  /** A picture that is still to come fades in by itself. */
  fades?: boolean
  passing: () => boolean
  marks?: ReactNode
  trailer?: ReactNode
  /** Its picture came. */
  ready?: () => void
}) {
  const stopped = useStopped(film, passing)
  const { kind, draw } = usePicture(film, fades, ready)
  // The Finder's F is in the APK.
  useEffect(() => {
    if (kind === 'none') ready?.()
  }, [kind, ready])
  return (
    <View
      className="size-full justify-end"
      style={{ backgroundColor: theme.color.sunken }}
    >
      {stopped && draw()}
      {kind === 'wide' && <FootShade />}
      {trailer}
      <View
        className={
          'items-start gap-1.5 pb-4 pl-4 ' +
          // Clear of the poster alone.
          (kind === 'poster' ? 'pr-[176px]' : 'pr-4')
        }
      >
        {marks}
        <FilmLogo url={stopped ? film.logo : null} room={LOGO_ROOM}>
          <Text
            accessible={false}
            role="presentation"
            className="text-title-l"
            style={{ color: theme.color.fg }}
            numberOfLines={3}
          >
            {film.title}
          </Text>
        </FilmLogo>
      </View>
      {film.badge && (
        <CardBadge badge={film.badge} besidePoster={kind === 'poster'} />
      )}
    </View>
  )
}

/** The badge (#3960), in the upper corner as a poster's seal, on a tone of its
 * own: it reads over any picture. The card's label says it. */
function CardBadge({
  badge,
  besidePoster,
}: {
  badge: NonNullable<Film['badge']>
  besidePoster: boolean
}) {
  return (
    <View
      testID="card-badge"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      className={
        'absolute top-3 left-4 items-start ' +
        (besidePoster ? 'right-[176px]' : 'right-4')
      }
    >
      <Badge
        // Amber is what the app thinks (The Two Lights Rule).
        variant={badge.kind === 'group' ? 'mark' : 'secondary'}
        className="max-w-full self-start rounded-xs px-1.5"
      >
        <Text maxFontSizeMultiplier={1.2} numberOfLines={2}>
          {badge.text}
        </Text>
      </Badge>
    </View>
  )
}

/** The facts and the synopsis, in the room every row keeps for them. */
export function WideWords({
  film,
  box,
  before,
  resumes,
}: {
  film: Film
  box: Box
  before: () => Before | undefined
  /** Its OK plays on from where she stopped, as in all of its row. */
  resumes: boolean
}) {
  const { under, opacity } = useCrossfade(before)
  return (
    <View testID="wide-words" style={{ height: box.words }}>
      <Animated.View style={{ opacity }}>
        <Words film={film} box={box} resumes={resumes} />
      </Animated.View>
      {under && under !== 'poster' && (
        <Animated.View
          aria-hidden
          style={[
            StyleSheet.absoluteFill,
            { opacity: Animated.subtract(1, opacity) },
          ]}
        >
          <Words film={under} box={box} resumes={resumes} />
        </Animated.View>
      )}
    </View>
  )
}

function Words({
  film,
  box,
  resumes,
}: {
  film: Film
  box: Box
  resumes: boolean
}) {
  const facts = resumes ? resumeFacts(film) : titleFacts(film)
  return (
    <View className="px-1.5 pt-1.5">
      {!!facts && <Text numberOfLines={box.factLines}>{facts}</Text>}
      {!!film.synopsis && (
        <Text className="text-fg-2" numberOfLines={3}>
          {film.synopsis}
        </Text>
      )}
    </View>
  )
}
