// The card the TV's remote is on, on Início (#3955): open in the row's fixed
// spot, 16:9 and as tall as the posters beside it, with what it says of the
// title right below.
import { useEffect, useState, type ReactNode } from 'react'
import { Animated, StyleSheet, View } from 'react-native'
import { cardPictures } from './card-pictures'
import { asset } from './asset'
import { FilmLogo } from './film-logo'
import { dark, large } from './home-hero'
import { Image, prefetchPicture } from './image'
import type { Film } from './screens'
import { SLIDE_MS, useCrossfade } from './shelf-slide'
import { theme } from './theme'
import { airingText } from './title-card'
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

const pictures = cardPictures(prefetchPicture)

const pictureOf = (film: Film, failed: readonly string[] = []) =>
  [film.scene, film.backdrop, film.poster && large(film.poster)].find(
    (picture) => picture && !failed.includes(picture),
  )

/** Downloads the pictures of titles she may step to next: a card with one still
 * to come is dark until it arrives (#4275). They wait on the device's storage,
 * and take no memory. */
export function fetchAhead(films: readonly (Film | undefined)[]) {
  for (const film of films) {
    const picture = film && pictureOf(film)
    if (picture) void pictures.fetch(picture)
  }
}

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
            pictures.loaded(uri)
            ready?.()
          }}
          onError={() => {
            pictures.failed(uri)
            fail((previous) =>
              previous.includes(uri) ? previous : [...previous, uri],
            )
          }}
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

/** After a step along the row its poster stood in the spot, and the wide
 * picture fades in over it (#5023). On a step down or up, waiting for the fade
 * left the poster alone in a dark card. */
export function WideCard({
  film,
  box,
  before,
  still,
  marks,
  trailer,
  children,
}: {
  film: Film
  box: Box
  before: () => boolean
  /** The system's animations are off. */
  still: boolean
  /** The episode and her Já vi, over the title. */
  marks: ReactNode
  /** Over the picture and under the title (#3956). */
  trailer?: ReactNode
  /** Along the card's edges. */
  children?: ReactNode
}) {
  const { under, opacity, ready, late } = useCrossfade(
    () => (before() && film.poster) || undefined,
    true,
  )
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
      {under && (
        <Image
          testID="under"
          source={{ uri: under }}
          fadeDuration={0}
          className="absolute inset-y-0 left-0 aspect-[2/3]"
        />
      )}
      <Animated.View style={[StyleSheet.absoluteFill, { opacity }]}>
        <Face
          film={film}
          fades={!!under && late && !still}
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
  marks,
  trailer,
  ready,
}: {
  film: Film
  /** A picture that is still to come fades in by itself. */
  fades?: boolean
  marks?: ReactNode
  trailer?: ReactNode
  /** Its picture came. */
  ready?: () => void
}) {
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
      {draw()}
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
        <FilmLogo url={film.logo} room={LOGO_ROOM}>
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

/** Each profile name truncates independently on the same line. */
export function CardNames({
  film,
  dots = false,
}: {
  film: Film
  dots?: boolean
}) {
  return (
    <View className={'flex-row items-baseline ' + (dots ? 'pr-6' : '')}>
      <Text
        numberOfLines={1}
        className={
          'text-title-s text-fg ' + (film.secondTitle ? 'shrink' : 'flex-1')
        }
      >
        {film.title}
      </Text>
      {!!film.secondTitle && (
        <Text
          numberOfLines={1}
          className="max-w-[48%] shrink text-caption text-fg-2"
        >
          {' · ' + film.secondTitle}
        </Text>
      )}
    </View>
  )
}

/** The second name, the facts and the synopsis, in the room every row keeps for
 * them: the name takes a line of the synopsis. */
export function WideWords({
  film,
  box,
  resumes,
}: {
  film: Film
  box: Box
  /** The resume row identifies the title and episode below the image. */
  resumes: boolean
}) {
  const facts = [
    film.airing && airingText(film.airing).when,
    resumes ? resumeFacts(film) : titleFacts(film),
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <View
      testID="wide-words"
      className="px-1.5 pt-1.5"
      style={{ height: box.words }}
    >
      {resumes ? (
        <CardNames film={film} />
      ) : (
        !!film.secondTitle && <Text numberOfLines={1}>{film.secondTitle}</Text>
      )}
      {!!facts && <Text numberOfLines={box.factLines}>{facts}</Text>}
      {!!film.synopsis && (
        <Text
          className="text-fg-2"
          numberOfLines={resumes || film.secondTitle ? 2 : 3}
        >
          {film.synopsis}
        </Text>
      )}
    </View>
  )
}
