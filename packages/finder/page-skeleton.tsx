import { EstimateBar } from './estimate-bar'
import { useEstimate } from './progress'
import type { ReactNode } from 'react'
import { Text, View, type DimensionValue } from 'react-native'
import { OPENING, type PageShape } from './page-shape'
import { Skeleton } from './ui/skeleton'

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

/** A block as wide as its column, in the `ratio` of a poster or a hero. */
const Cover = ({
  ratio,
  round = 'sm',
  maxHeight,
}: {
  ratio: number
  round?: Round
  maxHeight?: number
}) => (
  <Skeleton
    className={SHAPE[round]}
    style={{ width: '100%', aspectRatio: ratio, maxHeight }}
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

const repeat = (count: number, piece: () => ReactNode) =>
  Array.from({ length: count }, (_, index) => (
    <View key={index}>{piece()}</View>
  ))

function Poster({ width }: { width: number }) {
  return (
    <View className="gap-1.5" style={{ width }}>
      <Cover ratio={2 / 3} />
      <Line width="85%" height={12} />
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

const SHAPES: Record<PageShape, (poster: number) => ReactNode> = {
  /** Início in the app: the hero, then the shelves. */
  home: (poster) => (
    <>
      <Cover ratio={16 / 10} round="md" maxHeight={360} />
      {repeat(2, () => (
        <View className="gap-2.5">
          <Line width="40%" height={20} />
          <View className="flex-row gap-1.5 overflow-hidden">
            {repeat(5, () => (
              <Poster width={poster} />
            ))}
          </View>
        </View>
      ))}
    </>
  ),
  grid: (poster) => (
    <>
      <Title width="40%" />
      <Block width="100%" height={44} />
      <Posters count={9} width={poster} />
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
export function ResultsSkeleton({ poster }: { poster: number }) {
  return (
    <View
      accessible
      accessibilityLabel={OPENING}
      accessibilityLiveRegion="polite"
      accessibilityState={{ busy: true }}
    >
      <Posters count={6} width={poster} />
    </View>
  )
}

/** The page of `shape` while it opens, `poster` wide posters included. */
export function PageSkeleton({
  shape,
  poster,
}: {
  shape: PageShape
  poster: number
}) {
  const estimate = useEstimate('page.' + shape, 0, 2000)
  return (
    <View
      accessible
      accessibilityLabel={estimate || OPENING}
      accessibilityLiveRegion="polite"
      accessibilityState={{ busy: true }}
      className="gap-4"
    >
      {estimate !== '' && (
        <View className="gap-2">
          <Text className="text-body-m text-fg">
            Abrindo a página · {estimate}
          </Text>
          <EstimateBar estimate={estimate} />
        </View>
      )}
      {SHAPES[shape](poster)}
    </View>
  )
}
