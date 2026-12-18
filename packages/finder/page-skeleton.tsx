import type { ReactNode } from 'react'
import { View, type DimensionValue } from 'react-native'
import { OPENING, type PageShape } from './page-shape'
import { theme } from './theme'

// The app's page while its data comes (#2148), the web's PageSkeleton
// (`frontend/src/ui/page-skeleton.tsx`) in native blocks: each shape is the
// screen it stands for, with its title and blocks where they will land. No
// spinner and no "Carregando": the reader hears the hidden line once.

const block = (
  width: DimensionValue,
  height: number,
  radius: number = theme.radius.sm,
) => ({
  width,
  height,
  borderRadius: radius,
  backgroundColor: theme.color.sunken,
})

/** A block as wide as its column, in the `ratio` of a poster or a hero. */
const cover = (ratio: number, radius = 8) => ({
  width: '100%' as const,
  aspectRatio: ratio,
  borderRadius: radius,
  backgroundColor: theme.color.sunken,
})

const Line = ({
  width,
  height = 16,
}: {
  width: DimensionValue
  height?: number
}) => <View style={block(width, height, 4)} />

const Title = ({ width = '55%' }: { width?: DimensionValue }) => (
  <Line width={width} height={30} />
)

const repeat = (count: number, piece: () => ReactNode) =>
  Array.from({ length: count }, (_, index) => (
    <View key={index}>{piece()}</View>
  ))

function Poster({ width }: { width: number }) {
  return (
    <View style={{ width, gap: 6 }}>
      <View style={cover(2 / 3)} />
      <Line width="85%" height={12} />
    </View>
  )
}

function Posters({ count, width }: { count: number; width: number }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
      {repeat(count, () => (
        <Poster width={width} />
      ))}
    </View>
  )
}

function Row() {
  return (
    <View style={{ flexDirection: 'row', gap: 12, paddingVertical: 8 }}>
      <View style={block(56, 84)} />
      <View style={{ flex: 1, gap: 8 }}>
        <Line width="70%" />
        <Line width="45%" height={12} />
        <Line width="90%" />
      </View>
    </View>
  )
}

function Paragraphs() {
  return (
    <View style={{ gap: 8 }}>
      <Line width="100%" />
      <Line width="94%" />
      <Line width="62%" />
    </View>
  )
}

const list = () => (
  <>
    <Title />
    <View style={block(160, 44)} />
    {repeat(6, Row)}
  </>
)

const SHAPES: Record<PageShape, (poster: number) => ReactNode> = {
  /** Início in the app: the hero, then the shelves. */
  home: (poster) => (
    <>
      <View style={{ ...cover(16 / 10, 12), maxHeight: 360 }} />
      {repeat(2, () => (
        <View style={{ gap: 10 }}>
          <Line width="40%" height={20} />
          <View style={{ flexDirection: 'row', gap: 6, overflow: 'hidden' }}>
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
      <View style={block('100%', 44)} />
      <Posters count={9} width={poster} />
    </>
  ),
  film: (poster) => (
    <>
      <View style={{ flexDirection: 'row', gap: 16 }}>
        <View style={{ width: poster }}>
          <View style={cover(2 / 3)} />
        </View>
        <View style={{ flex: 1, gap: 10 }}>
          <Title width="90%" />
          <Line width="70%" height={12} />
          <View style={block('80%', 48)} />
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
  return (
    <View
      accessible
      accessibilityLabel={OPENING}
      accessibilityLiveRegion="polite"
      accessibilityState={{ busy: true }}
      style={{ gap: 16 }}
    >
      {SHAPES[shape](poster)}
    </View>
  )
}
