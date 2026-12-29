import type { ReactNode } from 'react'
import { useWindowDimensions, View, type DimensionValue } from 'react-native'
import { HeroSkeleton } from './home-hero'
import { OPENING, type PageShape } from './page-shape'
import { SessionSkeleton } from './session-card'
import { Skeleton } from './ui/skeleton'
import { openCard, resumeCardWidth, shelfCardWidth } from './viewport'
import { useViewport } from './viewport-root'

// The app's page while its data comes (#2148), the web's PageSkeleton
// (`frontend/src/ui/page-skeleton.tsx`) in native blocks: each shape is the
// screen it stands for, with its title and blocks where they will land. No
// spinner and no "Carregando": the reader hears the hidden line once.

// React Native Reusables' Skeleton (#2748), the site's sunken fill, in the
// site's radii (#2150).
const SHAPE = {
  xs: 'rounded-xs',
  sm: 'rounded-sm',
  md: 'rounded-md',
}
type Round = keyof typeof SHAPE

const Block = ({
  width,
  height,
  round = 'sm',
}: {
  width: DimensionValue
  height: number
  round?: Round
}) => <Skeleton className={SHAPE[round]} style={{ width, height }} />

/** A block as wide as its column, in the `ratio` of a poster. */
const Cover = ({ ratio }: { ratio: number }) => (
  <Skeleton
    className={SHAPE.sm}
    style={{ width: '100%', aspectRatio: ratio }}
  />
)

const Line = ({
  width,
  height = 16,
}: {
  width: DimensionValue
  height?: number
}) => <Block width={width} height={height} round="xs" />

const Title = ({ width = '55%' }: { width?: DimensionValue }) => (
  <Line width={width} height={30} />
)

const repeat = (count: number, piece: (index: number) => ReactNode) =>
  Array.from({ length: count }, (_, index) => (
    <View key={index}>{piece(index)}</View>
  ))

function Poster({ width }: { width: number }) {
  return (
    <View testID="poster" className="gap-1.5" style={{ width }}>
      <Cover ratio={2 / 3} />
      <Line width="85%" height={12} />
    </View>
  )
}

function ResumeCard({ width }: { width: number }) {
  return (
    <View className="gap-1.5" style={{ width }}>
      <Cover ratio={16 / 9} />
      <View className="min-h-11 gap-2">
        <Line width="85%" height={12} />
        <Line width="45%" height={12} />
      </View>
    </View>
  )
}

function Posters({ count, width }: { count: number; width: number }) {
  return (
    <View className="flex-row flex-wrap gap-3">
      {repeat(count, () => (
        <Poster width={width} />
      ))}
    </View>
  )
}

function Row() {
  return (
    <View className="flex-row gap-3 py-2">
      <Block width={56} height={84} />
      <View className="flex-1 gap-2">
        <Line width="70%" />
        <Line width="45%" height={12} />
        <Line width="90%" />
      </View>
    </View>
  )
}

function Paragraphs() {
  return (
    <View className="gap-2">
      <Line width="100%" />
      <Line width="94%" />
      <Line width="62%" />
    </View>
  )
}

const list = () => (
  <>
    <Title />
    <Block width={160} height={44} />
    {repeat(6, Row)}
  </>
)

const SHAPES: Record<
  Exclude<PageShape, 'home'>,
  (poster: number, tv: boolean) => ReactNode
> = {
  grid: (poster, tv) => (
    <>
      <Title width="40%" />
      <Block width="100%" height={44} />
      {/* Whole lines to the foot of the screen, in any size. */}
      <Posters count={tv ? 12 : 9} width={poster} />
    </>
  ),
  film: (poster) => (
    <>
      <View className="flex-row gap-4">
        <View style={{ width: poster }}>
          <Cover ratio={2 / 3} />
        </View>
        <View className="flex-1 gap-2.5">
          <Title width="90%" />
          <Line width="70%" height={12} />
          <Block width="80%" height={48} />
        </View>
      </View>
      <Paragraphs />
    </>
  ),
  list,
  person: list,
  stats: list,
  text: () => (
    <>
      <Title />
      <Paragraphs />
      <Paragraphs />
    </>
  ),
}

/** Results on their way under Buscar or Explorar: the poster grid. */
export function ResultsSkeleton({
  poster,
  count,
}: {
  poster: number
  count: number
}) {
  return (
    <View
      accessible
      accessibilityLabel={OPENING}
      accessibilityLiveRegion="polite"
      accessibilityState={{ busy: true }}
    >
      <Posters count={count} width={poster} />
    </View>
  )
}

/** The TV's shelves on their way (#3955), the first with its card open. */
function TvShelves({ open }: { open: boolean }) {
  const { width } = useViewport()
  const { fontScale } = useWindowDimensions()
  const poster = shelfCardWidth(width, true)
  const box = openCard(poster, fontScale)
  return repeat(2, (number) => {
    const wide = open && !number
    return (
      <View className="gap-3 pl-[111px]">
        <Line width="40%" height={24 * fontScale} />
        <View
          testID="shelf-skeleton"
          className="flex-row gap-[18px] overflow-hidden"
          // The ring's room and the open card's words are under the pictures.
          style={{ height: box.height + 6 + box.words }}
        >
          {wide && (
            <View className="gap-2">
              <View testID="wide-skeleton">
                <Block width={box.width} height={box.height} />
              </View>
              <Line width="60%" />
              <Line width="100%" />
              <Line width="80%" />
            </View>
          )}
          {/* As many as cross the widest screen. */}
          {repeat(8, () =>
            number === 0 ? (
              <ResumeCard width={box.width} />
            ) : (
              <Poster width={poster} />
            ),
          )}
        </View>
      </View>
    )
  })
}

function PhoneShelves() {
  const { width } = useViewport()
  return (
    <>
      <View className="gap-4 pl-gutter">
        <Line width="40%" height={20} />
        <View
          testID="shelf-skeleton"
          className="flex-row gap-3 overflow-hidden"
        >
          {repeat(8, () => (
            <ResumeCard width={resumeCardWidth(width, false)} />
          ))}
        </View>
      </View>
      <View className="flex-row items-center justify-between gap-4 px-gutter">
        <Line width="40%" height={29} />
        <Block width={150} height={44} />
      </View>
      <View className="gap-4 pl-gutter">
        <Line width="40%" height={20} />
        <View
          testID="shelf-skeleton"
          className="flex-row gap-3 overflow-hidden"
        >
          {/* As many as cross the widest screen. */}
          {repeat(8, () => (
            // The title and the year have their room under each.
            <View className="pb-[27px]">
              <Poster width={shelfCardWidth(width, false)} />
            </View>
          ))}
        </View>
      </View>
    </>
  )
}

/** The page of `shape` while it opens, `poster` wide posters included.
 * Início's are its shelves' own. */
export function PageSkeleton({
  tv = false,
  session = false,
  ...page
}: (
  | { shape: 'home' }
  | { shape: Exclude<PageShape, 'home'>; poster: number }
) & {
  tv?: boolean
  /** Início opens on Sessão de hoje, which stands in the hero's place. */
  session?: boolean
}) {
  return (
    <View
      accessible
      accessibilityLabel={OPENING}
      accessibilityLiveRegion="polite"
      accessibilityState={{ busy: true }}
      className={
        page.shape === 'home'
          ? 'flex-1 gap-section overflow-hidden bg-canvas ' +
            (tv ? 'pt-[27px]' : 'pt-gutter')
          : 'gap-4'
      }
    >
      {page.shape === 'home' ? (
        // Início in the app, from edge to edge: the hero's box, which the TV
        // has not, then the shelves.
        <>
          {session ? (
            <View className={tv ? 'pr-7 pl-[105px]' : undefined}>
              <SessionSkeleton tv={tv} />
            </View>
          ) : (
            !tv && <HeroSkeleton />
          )}
          {tv ? <TvShelves open={!session} /> : <PhoneShelves />}
        </>
      ) : (
        SHAPES[page.shape](page.poster, tv)
      )}
    </View>
  )
}
