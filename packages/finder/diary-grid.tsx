// The Diário's posters on the phone and the TV (#2983, map #2937 D31), as the site's `diary-grid.tsx`: by month, each
// entry its poster with her Nota in the corner and the day under it (#3180). Only the blocks near the screen are drawn.
import { memo, useCallback, useMemo } from 'react'
import { Text, View } from 'react-native'
import { Choice } from './access'
import { BlockList } from './block-list'
import { Artwork, SeenSeal } from './cinema'
import { cn } from './cn'
import { dayMark, DIARY, entryLabel } from './diary'
import type { Block } from './blocks'
import { diaryBlocks } from './diary-blocks'
import { SectionTitle } from './page-parts'
import type { HistoryWatchView } from './social-views'
import { theme } from './theme'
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

export function DiaryGrid({
  entries,
  open,
  television,
  reachEnd,
}: {
  entries: readonly HistoryWatchView[]
  open: Open
  television: boolean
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
    (block: Block<HistoryWatchView>) =>
      Math.ceil(block.items.length / columns) * line +
      (block.title ? theme.spacing.section + 32 : 0),
    [columns, line],
  )
  const first = blocks[0]?.key
  const draw = useCallback(
    (block: Block<HistoryWatchView>) => (
      <View
        className={cn(
          'gap-2',
          block.key !== first && (block.title ? 'pt-section' : 'pt-2'),
        )}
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
    ),
    [columns, first, open],
  )
  return (
    <BlockList
      // Another number of columns is another set of blocks.
      key={columns}
      blocks={blocks}
      roomOf={roomOf}
      draw={draw}
      reachEnd={reachEnd}
    />
  )
}
