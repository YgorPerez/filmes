// Início's hero on the phone (#1953, #2943), the site's
// `finder-hero.tsx`: on the phone, a tall poster with the words, Assistir and
// Minha lista inside it, over its darkened base; on a wide phone, the backdrop
// from edge to edge with the words over its darkened left. The TV has none: its
// card in focus opens in the row (`wide-card.tsx`, #3955).
import { useState } from 'react'
import { View } from 'react-native'
import { Image } from './image'
import { asset } from './asset'
import type { CardMarks } from './card-marks'
import { heroShade } from './hero-shade'
import { PlayLabel } from './play-action'
import type { Film } from './screens'
import { theme } from './theme'
import { heroAction, HERO_LIST, titleFacts } from './title-facts'
import { titleLine } from './title-card'
import { TITLE_PAGE } from './title-page'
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

/** What tells a picture from another: a new one is loaded again. */
const heroPicture = (film: Film) => film.id + film.poster + film.backdrop

const pictureOf = (film: Film, wide: boolean) => {
  const poster = film.poster && large(film.poster)
  return wide ? film.backdrop || poster : poster || film.backdrop
}

function HeroPicture({ film, wide }: { film: Film; wide: boolean }) {
  const [failed, fail] = useState(false)
  const uri = pictureOf(film, wide)
  if (uri && !failed)
    return (
      <Image
        testID="hero-picture"
        source={{ uri }}
        onError={() => fail(true)}
        className={place(film, wide)}
      />
    )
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
}: {
  film: Film
  row: string
  marks: CardMarks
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
        accessibilityLabel={HERO_LIST + ': ' + titleLine(film)}
        accessibilityState={{ selected: listed, busy: mine.busy }}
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

type Actions = {
  row: string
  /** Hers; none, no Minha lista. */
  marks?: CardMarks
  open: () => void
  resume: () => void
}

function HeroButtons({
  film,
  wide,
  row,
  marks,
  open,
  resume,
}: Actions & { film: Film; wide: boolean }) {
  const action = heroAction(film)
  return (
    <View className={'mt-2 gap-2.5' + (wide ? ' flex-row flex-wrap' : '')}>
      <Button
        variant="primary"
        focusable
        accessibilityLabel={action.label + ': ' + titleLine(film)}
        onPress={action.playsAtOnce ? resume : open}
        className={wide ? 'px-6' : 'min-h-[58px]'}
      >
        <PlayLabel>{action.label}</PlayLabel>
      </Button>
      {marks && <ListButton film={film} row={row} marks={marks} />}
    </View>
  )
}

/** The hero of `film`. */
export function Hero({
  title,
  film,
  actions,
}: {
  /** The row it leads, over the title: the app's opinion. */
  title?: string
  film: Film
  actions: Actions
}) {
  const viewport = useViewport()
  const { wide, height } = heroBox(viewport)
  const facts = titleFacts(film)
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
      <Text variant="display" numberOfLines={4}>
        {film.title}
      </Text>
      {!!film.secondTitle && <Text numberOfLines={1}>{film.secondTitle}</Text>}
      {!!facts && <Text>{facts}</Text>}
      {wide && film.synopsis && (
        <Text variant="lead" numberOfLines={3}>
          {film.synopsis}
        </Text>
      )}
    </>
  )
  const buttons = <HeroButtons film={film} wide={wide} {...actions} />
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
      <HeroPicture key={heroPicture(film)} film={film} wide={wide} />
      {wide && !alone && SHADE}
      {wide ? (
        <View className="px-gutter py-8">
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

/** The hero's box while its film comes: what is under it stays put. */
export function HeroSkeleton() {
  const { wide, height } = heroBox(useViewport())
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
