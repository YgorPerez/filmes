// The Diário's posters on the phone and the TV (#2983, map #2937 D31), as the site's `diary-grid.tsx`: by month, each
// entry its poster with her Nota in the corner and the day under it (#3180). Only the blocks near the screen are drawn.
import {
  memo,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Text, View } from 'react-native'
import { Choice } from './access'
import { Artwork, SeenSeal } from './cinema'
import { cn } from './cn'
import { dayMark, DIARY, entryLabel } from './diary'
import { blocksInView, diaryBlocks, type DiaryBlock } from './diary-blocks'
import type { ViewNode } from './native-refs'
import { SectionTitle } from './page-parts'
import type { HistoryWatchView } from './social-views'
import { theme } from './theme'
import { PageFrameContext } from './use-landing'
import { useViewport } from './viewport-root'

/** The lines of posters in a block. */
const LINES = 3

type Open = (entry: HistoryWatchView) => void

/** An entry's poster, with her Nota in the corner, as in Explorar, and its day (`day` says how) under it. */
export const DiaryPoster = memo(function DiaryPoster({
  entry,
  open,
  day = dayMark,
}: {
  entry: HistoryWatchView
  open: Open
  day?: (day: string) => string
}) {
  const said = entry.day === null ? null : day(entry.day)
  return (
    <Choice
      card
      accessibilityLabel={entryLabel(entry)}
      onPress={() => open(entry)}
    >
      <View className="gap-1.5" importantForAccessibility="no-hide-descendants">
        <Artwork
          film={{ id: entry.film, title: entry.title, poster: entry.poster }}
          lettering
        >
          {entry.visibility === 'private' && (
            <Text
              className="absolute top-1.5 left-1.5 overflow-hidden rounded-xs bg-canvas px-1.5 text-caption text-fg"
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
            >
              {DIARY.onlyYou}
            </Text>
          )}
          {entry.rating !== null && (
            <View className="absolute bottom-1.5 left-1.5">
              <SeenSeal mark={entry.rating} />
            </View>
          )}
        </Artwork>
        {said !== null && (
          <Text
            className="text-caption text-fg-2"
            numberOfLines={1}
            // With its year, a day has less room to grow in.
            maxFontSizeMultiplier={said.length > 8 ? 1.1 : 1.3}
          >
            {said}
          </Text>
        )}
      </View>
    </Choice>
  )
})

/** A block of posters, or the room it takes while it is far from the screen. */
const Block = memo(function Block({
  block,
  first,
  shown,
  room,
  columns,
  open,
  measured,
}: {
  block: DiaryBlock<HistoryWatchView>
  first: boolean
  shown: boolean
  /** Its height before it was ever drawn. */
  room: number
  columns: number
  open: Open
  measured: (key: string, height: number) => void
}) {
  const [height, setHeight] = useState<number>()
  if (!shown) return <View style={{ height: height ?? room }} />
  return (
    <View
      onLayout={({ nativeEvent }) => {
        setHeight(nativeEvent.layout.height)
        measured(block.key, nativeEvent.layout.height)
      }}
      className={cn('gap-2', !first && (block.title ? 'pt-section' : 'pt-2'))}
    >
      {block.title && <SectionTitle>{block.title}</SectionTitle>}
      {/* A card's box holds its focus ring: 6px of the 12 between two posters. */}
      <View className="-mx-1.5 flex-row flex-wrap gap-y-2">
        {block.items.map((entry) => (
          <View key={entry.id} className={columns === 5 ? 'w-1/5' : 'w-1/3'}>
            <DiaryPoster entry={entry} open={open} />
          </View>
        ))}
      </View>
    </View>
  )
})

/** Which blocks are drawn: the ones on the screen and a screen and a half around it. Off a page that says where it is
 * (a sheet), all of them. */
function useDrawn(
  blocks: readonly DiaryBlock<HistoryWatchView>[],
  roomOf: (block: DiaryBlock<HistoryWatchView>) => number,
) {
  const frame = use(PageFrameContext)
  const { height } = useViewport()
  const box = useRef<ViewNode>(null)
  const [heights] = useState(() => new Map<string, number>())
  const place = useRef({ top: 0, offset: 0 })
  const [drawn, setDrawn] = useState<readonly [number, number]>([0, 1])
  const settle = useCallback(() => {
    const from = place.current.offset - place.current.top
    const next = blocksInView(
      blocks.map((block) => heights.get(block.key) ?? roomOf(block)),
      from - height * 1.5,
      from + height * 2.5,
    )
    setDrawn((now) => (now[0] === next[0] && now[1] === next[1] ? now : next))
  }, [blocks, heights, height, roomOf])
  useEffect(() => {
    settle()
    return frame?.watch((offset) => {
      place.current.offset = offset
      settle()
    })
  }, [frame, settle])
  return {
    box,
    drawn: frame ? drawn : ([0, blocks.length - 1] as const),
    /** Whether the end of what she read is close. */
    ends: !!frame && drawn[1] >= blocks.length - 1,
    placed: () => {
      if (!box.current) return
      frame?.keep(box.current, (offset, top) => {
        place.current = { top, offset }
        settle()
        return offset
      })
    },
    measured: useCallback(
      (key: string, tall: number) => {
        heights.set(key, tall)
        settle()
      },
      [heights, settle],
    ),
  }
}

export function DiaryGrid({
  entries,
  open,
  television,
  reachEnd,
}: {
  entries: readonly HistoryWatchView[]
  open: Open
  television: boolean
  /** The end of what she read is near. Another one after each page, so an end still near then calls the next. */
  reachEnd?: () => void
}) {
  const { width } = useViewport()
  const columns = television || width >= 600 ? 5 : 3
  const blocks = useMemo(
    () => diaryBlocks(entries, columns * LINES),
    [entries, columns],
  )
  const line = (Math.min(width, 680) / columns) * 1.5 + 32
  const roomOf = useCallback(
    (block: DiaryBlock<HistoryWatchView>) =>
      Math.ceil(block.items.length / columns) * line +
      (block.title ? theme.spacing.section + 32 : 0),
    [columns, line],
  )
  const { box, drawn, ends, placed, measured } = useDrawn(blocks, roomOf)
  useEffect(() => {
    if (ends) reachEnd?.()
  }, [ends, reachEnd])
  return (
    <View ref={box} onLayout={placed}>
      {blocks.map((block, at) => (
        <Block
          // Another number of columns is another set of blocks.
          key={`${columns}/${block.key}`}
          block={block}
          first={at === 0}
          shown={at >= drawn[0] && at <= drawn[1]}
          room={roomOf(block)}
          columns={columns}
          open={open}
          measured={measured}
        />
      ))}
    </View>
  )
}
