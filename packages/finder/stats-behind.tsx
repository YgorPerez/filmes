// What shows under the value she chose in the Estatísticas of the phone and the TV (#3195), as the site's
// `stats-behind.tsx`: its name, a row of posters and "Ver todos".
import { ScrollView, View } from 'react-native'
import { Artwork, SeenSeal } from './cinema'
import { cn } from './cn'
import { shortDate } from './dates'
import { STATS_LISTS, underPoster } from './stats-lists'
import { posterName, STATS_PAGE, STATS_ROW } from './stats-page'
import { useList, useStatsPlace, useWayBack } from './stats-place'
import type { StatsPoster } from './stats-reads'
import { Button } from './ui/button'
import { Skeleton } from './ui/skeleton'
import { Text } from './ui/text'

/** What a phone shows of the row at once. */
const IN_SIGHT = 3
const TILE = { phone: 'w-[86px]', tv: 'w-[118px]' }

/** The small words of the page: a size up on the TV, read from the sofa. */
export function Small({
  className,
  ...props
}: React.ComponentProps<typeof Text>) {
  const { tv } = useStatsPlace()
  return (
    <Text
      className={cn(
        tv ? 'text-body-m' : 'text-caption',
        'text-fg-2',
        className,
      )}
      {...props}
    />
  )
}

/** A title behind a value: its poster with her Nota, which opens it. */
export function TitlePoster({
  of,
  title,
  day = false,
}: {
  of: string
  title: StatsPoster
  /** Says the day under the poster. */
  day?: boolean
}) {
  const { visit, openTitle } = useStatsPlace()
  const name = `title/${of}/${title.id}`
  const back = useWayBack(name)
  const under = underPoster(of, title)
  const lines =
    day && title.day !== null ? [...under, shortDate(title.day)] : under
  return (
    <Button
      size="card"
      variant="quiet"
      focusable
      accessibilityLabel={posterName(title, under)}
      onPress={() => {
        if (!openTitle) return
        visit.leaveAt(name)
        openTitle(title.id)
      }}
      {...back}
    >
      <View className="gap-1.5" importantForAccessibility="no-hide-descendants">
        <Artwork
          film={{
            id: title.id,
            title: title.title ?? STATS_PAGE.outside,
            poster: title.poster,
          }}
          lettering
        >
          {title.rating !== null && (
            <View className="absolute bottom-1.5 left-1.5">
              <SeenSeal mark={title.rating} />
            </View>
          )}
        </Artwork>
        {lines.length > 0 && (
          <View>
            {lines.map((line) => (
              <Small key={line} numberOfLines={1} maxFontSizeMultiplier={1.2}>
                {line}
              </Small>
            ))}
          </View>
        )}
      </View>
    </Button>
  )
}

/** A list that did not come, and the way to ask again. */
export function NotRead({
  words,
  again,
}: {
  words: typeof STATS_PAGE.pages | typeof STATS_LISTS.pages
  again: () => Promise<void>
}) {
  return (
    <View className="flex-row flex-wrap items-center gap-x-3">
      <Text accessibilityRole="alert" className="text-fg-2">
        {words.failed}
      </Text>
      <Button variant="quiet" focusable onPress={() => void again()}>
        <Text className="text-brand-ink">{words.retry}</Text>
      </Button>
    </View>
  )
}

/** "Ver todos", by the name of what it opens. */
export function SeeAll({
  name,
  of,
  onPress,
}: {
  /** Of the button, for the way back. */
  name: string
  /** What it opens, for a screen reader. */
  of: string
  onPress: (name: string) => void
}) {
  const back = useWayBack(name)
  return (
    <Button
      variant="quiet"
      focusable
      accessibilityLabel={STATS_PAGE.allOf(of)}
      onPress={() => onPress(name)}
      className="shrink-0"
      {...back}
    >
      <Text className="text-brand-ink">{STATS_PAGE.all} ›</Text>
    </Button>
  )
}

/** The posters behind the value chosen, its name over them. */
export function Behind({
  of,
  caption,
  detail = null,
  shown = caption,
  wait = false,
}: {
  /** The value's key, for the engine. */
  of: string
  caption: string
  detail?: string | null
  /** In place of the caption, where what it says stands right above. */
  shown?: string
  /** Her remote may be only walking past it. */
  wait?: boolean
}) {
  const { visit } = useStatsPlace()
  const list = visit.titles(of)
  const { items, total, status } = useList(list, wait)
  const failed = status === 'failed' && items.length === 0
  return (
    <View className="gap-1">
      <View className="min-h-12 flex-row items-center justify-between gap-3">
        <View className="flex-1" accessibilityLiveRegion="polite">
          <Text>{shown}</Text>
          {detail !== null && <Small>{detail}</Small>}
        </View>
        {total !== null && total > IN_SIGHT && (
          <SeeAll
            name={`all/${of}`}
            of={caption}
            onPress={(name) =>
              visit.enter({ list: 'titles', of, caption }, name)
            }
          />
        )}
      </View>
      {failed ? (
        <NotRead words={STATS_PAGE.pages} again={list.retry} />
      ) : (
        <PosterRow key={of} of={of} titles={total === null ? null : items} />
      )}
    </View>
  )
}

/** The first posters of a value; none yet while they are on the way. */
function PosterRow({
  of,
  titles,
}: {
  of: string
  titles: readonly StatsPoster[] | null
}) {
  const { tv } = useStatsPlace()
  const tile = tv ? TILE.tv : TILE.phone
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityState={{ busy: titles === null }}
      className="-mx-[3px]"
      contentContainerClassName="gap-0.5"
    >
      {titles === null
        ? [0, 1, 2, 3].map((n) => (
            <View key={n} className={cn(tile, 'p-1.5')}>
              <Skeleton className="aspect-[2/3] w-full rounded-sm" />
            </View>
          ))
        : titles.slice(0, STATS_ROW).map((title) => (
            <View key={title.id} className={tile}>
              <TitlePoster of={of} title={title} />
            </View>
          ))}
    </ScrollView>
  )
}
