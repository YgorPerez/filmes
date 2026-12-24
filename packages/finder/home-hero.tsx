// Início's hero on the phone and the TV (#1953, #2943), the site's
// `finder-hero.tsx`: on the phone, a tall poster with the words, Assistir and
// Minha lista inside it, over its darkened base; on the TV, and on a wide
// phone, the backdrop from edge to edge with the words over its darkened
// left.
import { useEffect, useEffectEvent, useState } from 'react'
import { Image, TVFocusGuideView, View } from 'react-native'
import { asset } from './asset'
import type { CardMarks } from './card-marks'
import { TrailerPicture, useHeroTrailer } from './hero-trailer'
import { heroShade } from './hero-shade'
import type { ViewNode } from './native-refs'
import { PlayLabel } from './play-action'
import type { Film } from './screens'
import { theme } from './theme'
import { heroAction, HERO_LIST, titleFacts } from './title-facts'
import { TITLE_PAGE } from './title-page'
import { TRAILER_PLAY, TRAILER_SOUND } from './trailer'
import { Button } from './ui/button'
import { Skeleton } from './ui/skeleton'
import { Text } from './ui/text'
import { heroBox } from './viewport'
import { useViewport } from './viewport-root'

/** The dark room over the picture, `alpha` of it. */
export const dark = (alpha: number) =>
  theme.color.canvas +
  Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0')
const SHADE = (
  <View
    className="absolute inset-0"
    style={{ backgroundImage: heroShade(dark) }}
  />
)
/** The way up from the words' room on the phone. */
const FOOT = `linear-gradient(to top, ${dark(1)} 0%, ${dark(0)} 100%)`

/** TMDB's poster at the width the hero needs: a card's is 185px wide. */
export const large = (poster: string) =>
  poster.replace(
    /^(https:\/\/image\.tmdb\.org\/t\/p\/)w\d+\//,
    (_, host: string) => host + 'w780/',
  )

/** Where the picture goes, as on the site: a backdrop alone fills the top of
 * the phone's poster, and a poster alone stands whole at the right of the
 * wide one. */
function place(film: Film, wide: boolean) {
  if (wide)
    return film.backdrop
      ? // Its upper part, where the faces are.
        'absolute inset-x-0 top-[-20%] aspect-[16/9]'
      : 'absolute top-5 right-[9%] bottom-5 aspect-[2/3] rounded-md'
  return film.poster ? 'absolute inset-0' : 'absolute inset-x-0 top-0 h-[62%]'
}

/** The middle of the frame, over the whole band. */
const TRAILER = 'absolute inset-x-0 top-[-50%] aspect-[16/9]'

/** How long the title before it waits for the picture of the next. */
const PICTURE_LIMIT_MS = 3000

/** What tells a picture from another: a new one is loaded again. */
export const heroPicture = (film: Film) => film.id + film.poster + film.backdrop

const pictureOf = (film: Film, wide: boolean) => {
  const poster = film.poster && large(film.poster)
  return wide ? film.backdrop || poster : poster || film.backdrop
}

function HeroPicture({
  film,
  wide,
  waiting = false,
  arrived,
}: {
  film: Film
  wide: boolean
  /** It loads unseen, over the one before it. */
  waiting?: boolean
  /** It is here, or will not come. */
  arrived?: () => void
}) {
  const [failed, fail] = useState(false)
  const uri = pictureOf(film, wide)
  const tell = useEffectEvent(() => arrived?.())
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => tell(), uri ? PICTURE_LIMIT_MS : 0)
    return () => clearTimeout(timer)
  }, [waiting, uri])
  if (uri && !failed)
    return (
      <Image
        testID={waiting ? 'hero-next' : 'hero-picture'}
        source={{ uri }}
        // On the TV it takes the place of the one before in one frame.
        fadeDuration={arrived ? 0 : undefined}
        onLoad={() => waiting && arrived?.()}
        onError={() => {
          fail(true)
          if (waiting) arrived?.()
        }}
        className={place(film, wide)}
        style={waiting && { opacity: 0 }}
      />
    )
  if (waiting) return null
  return (
    <Image
      accessible={false}
      source={asset('cover')}
      resizeMode="contain"
      className={
        'absolute opacity-50 ' +
        (wide
          ? 'top-[8%] right-[10%] h-[84%] w-[30%]'
          : 'inset-x-0 top-[6%] h-[50%]')
      }
      style={{ tintColor: theme.color.brand }}
    />
  )
}

/** Minha lista: chosen while the title is on a list of hers; it answers in
 * place, in words only when nothing changed. */
function ListButton({
  film,
  row,
  marks,
  focus,
}: {
  film: Film
  row: string
  marks: CardMarks
  focus?: (node: ViewNode) => void
}) {
  const [said, say] = useState<{
    film?: string
    busy?: boolean
    text?: string
  }>({})
  const mine = said.film === film.id ? said : {}
  const listed = marks.listed(film, row)
  async function toggle() {
    if (said.busy) return
    say({ film: film.id, busy: true })
    const before = listed
    const text = await marks.list(film, !before).then(
      // The button says what changed; an import's list stays as it was.
      (notice) =>
        before && film.watchlist !== 'filmes' && film.watchlist ? notice : '',
      () => TITLE_PAGE.failed,
    )
    say({ film: film.id, text })
  }
  return (
    <>
      <Button
        selected={listed}
        focusable
        accessibilityLabel={HERO_LIST + ': ' + film.title}
        accessibilityState={{ selected: listed, busy: mine.busy }}
        onFocus={(event) => focus?.(event.currentTarget as ViewNode)}
        onPress={() => void toggle()}
      >
        <Text>{(listed ? '✓ ' : '+ ') + HERO_LIST}</Text>
      </Button>
      {!!mine.text && (
        <Text role="alert" className="w-full">
          {mine.text}
        </Text>
      )}
    </>
  )
}

/** The hero of `film`. On the TV it is the card the remote is on, and its
 * two buttons are that title's (#2943). */
export function Hero({
  title,
  film,
  next,
  arrived,
  row,
  tv = false,
  marks,
  open,
  resume,
  preferred,
  focus,
}: {
  /** The row it leads, over the title: the app's opinion. */
  title?: string
  film: Film
  /** The TV's title to come (#3327): its picture loads behind this one, and
   * `arrived` says it can take the hero, words and picture together. */
  next?: Film
  arrived?: () => void
  row: string
  tv?: boolean
  /** Hers; none, no Minha lista. */
  marks?: CardMarks
  open: () => void
  resume: () => void
  /** The TV's remote starts on Assistir. */
  preferred?: boolean
  /** The remote reached one of the buttons. */
  focus?: (node: ViewNode) => void
}) {
  const viewport = useViewport()
  const { wide, height } = heroBox(viewport, tv)
  const facts = titleFacts(film)
  const action = heroAction(film)
  const trailer = useHeroTrailer(film, tv)
  // A poster alone stands over the dark.
  const alone = wide && !film.backdrop
  const words = (
    <>
      {!!title && (
        // The aisle light (The Two Lights Rule).
        <Text variant="overline" className="text-mark-ink">
          {title}
        </Text>
      )}
      <Text variant="display" numberOfLines={tv ? 2 : 4}>
        {film.title}
      </Text>
      {!!facts && <Text>{facts}</Text>}
      {wide && film.synopsis && (
        <Text variant={tv ? 'default' : 'lead'} numberOfLines={tv ? 2 : 3}>
          {film.synopsis}
        </Text>
      )}
    </>
  )
  const actions = (
    <View className={'mt-2 gap-2.5' + (wide ? ' flex-row flex-wrap' : '')}>
      <Button
        variant="primary"
        focusable
        accessibilityLabel={action.label + ': ' + film.title}
        hasTVPreferredFocus={preferred}
        onFocus={(event) => focus?.(event.currentTarget as ViewNode)}
        onPress={() => {
          trailer.leave()
          if (action.playsAtOnce) resume()
          else open()
        }}
        className={wide ? 'px-6' : 'min-h-[58px]'}
      >
        <PlayLabel>{action.label}</PlayLabel>
      </Button>
      {marks && (
        <ListButton film={film} row={row} marks={marks} focus={focus} />
      )}
      {trailer.stop && (
        <Button
          focusable
          onFocus={(event) => focus?.(event.currentTarget as ViewNode)}
          onPress={trailer.stop}
        >
          <Text>{trailer.stopped ? TRAILER_PLAY.on : TRAILER_PLAY.off}</Text>
        </Button>
      )}
      {trailer.sound && (
        <Button
          focusable
          onFocus={(event) => focus?.(event.currentTarget as ViewNode)}
          onPress={trailer.sound}
        >
          <Text>{trailer.loud ? TRAILER_SOUND.off : TRAILER_SOUND.on}</Text>
        </Button>
      )}
    </View>
  )
  // Every button of the hero takes Up from any card of the row under it. The
  // guide takes no `className` on a device: the row is a View in it (#2918).
  const buttons = tv ? (
    <TVFocusGuideView autoFocus>{actions}</TVFocusGuideView>
  ) : (
    actions
  )
  return (
    <View
      testID="hero"
      className={
        'justify-end overflow-hidden bg-sunken ' +
        (wide ? '' : 'mx-gutter rounded-md border border-line')
      }
      style={wide ? { minHeight: height } : { height }}
    >
      {alone && SHADE}
      {[film, ...(next ? [next] : [])].map((title) => (
        <HeroPicture
          key={heroPicture(title)}
          film={title}
          wide={wide}
          waiting={title === next}
          arrived={arrived}
        />
      ))}
      {wide && !alone && SHADE}
      {trailer.film && (
        <TrailerPicture
          key={heroPicture(film)}
          film={trailer.film}
          loud={trailer.loud}
          started={trailer.started}
          className={TRAILER}
        >
          {SHADE}
        </TrailerPicture>
      )}
      {wide ? (
        <View className={tv ? 'py-4 pl-[84px]' : 'px-gutter py-8'}>
          <View className="w-[46%] gap-1.5">{words}</View>
          {buttons}
        </View>
      ) : (
        <>
          <View className="h-24" style={{ backgroundImage: FOOT }} />
          <View
            className="gap-2 px-gutter pb-gutter"
            style={{ backgroundColor: dark(1) }}
          >
            {words}
            {buttons}
          </View>
        </>
      )}
    </View>
  )
}

/** The hero's box while its film comes: what is under it stays put. The
 * `note` stands where the words will. */
export function HeroSkeleton({ tv = false }: { tv?: boolean }) {
  const { wide, height } = heroBox(useViewport(), tv)
  return (
    <View
      testID="hero-skeleton"
      className={
        'justify-end overflow-hidden ' + (wide ? '' : 'mx-gutter rounded-md')
      }
      style={{ height }}
    >
      <Skeleton className="absolute inset-0 rounded-none" />
    </View>
  )
}
