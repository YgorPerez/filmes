import { seasonLabel, synopsisLabel } from './title-page'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Image,
  BackHandler,
  Platform,
  ScrollView,
  Text,
  View,
} from 'react-native'
import type { ViewNode, ScrollNode } from './native-refs'
import { Choice, label, link } from './access'
import { episodePlayLabel, episodeStatus, watchedLabel } from './play-labels'
import { useViewport } from './viewport-root'
import type { Episode, Season } from './client'
import { useColors } from './palette'
import { PlayGlyph } from './play-action'
import { landFocus } from './tv-focus'

export function SeasonSelector({
  seasons,
  chosen,
  select,
  download,
}: {
  seasons: readonly Season[]
  chosen: Season
  select: (number: number) => void
  download: ReactNode
}) {
  const { fontScale } = useViewport()
  const [choosing, open] = useState<boolean>()
  const scroll = useRef<ScrollNode>(null)
  useEffect(() => {
    if (!choosing) return
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      open(false)
      return true
    })
    return () => back.remove()
  }, [choosing])
  // Its button takes the remote back once the seasons are gone.
  const trigger = useRef<ViewNode>(null)
  useEffect(() => {
    if (choosing === false) landFocus(Platform.isTV, trigger.current)
  }, [choosing])
  return (
    <>
      <View className="flex-row flex-wrap items-center gap-2">
        <View
          className="grow max-w-full"
          style={{ flexBasis: 170 * fontScale }}
        >
          <Choice
            accessibilityLabel={seasonLabel(chosen.number)}
            expanded={!!choosing}
            ref={trigger}
            onPress={() => open(!choosing)}
          >
            <View className="flex-row items-center justify-between gap-2 self-stretch">
              <Text className="shrink text-title-s text-fg">
                Temporada {chosen.number}
              </Text>
              <View className="size-[9px] rotate-45 border-r-2 border-b-2 border-fg-2" />
            </View>
          </Choice>
        </View>
        {download}
      </View>
      {choosing && (
        <View className="gap-2">
          <ScrollView
            horizontal
            ref={scroll}
            className="m-[-3px]"
            contentContainerClassName="gap-2 p-[3px]"
          >
            {seasons.map((row) => (
              <View
                key={row.number}
                onLayout={(event) => {
                  if (row.number === chosen.number)
                    scroll.current?.scrollTo({
                      x: event.nativeEvent.layout.x,
                      animated: false,
                    })
                }}
              >
                <Choice
                  preferred={chosen.number === row.number}
                  selected={chosen.number === row.number}
                  onPress={() => {
                    select(row.number)
                    open(false)
                  }}
                >
                  <Text className={label}>Temporada {row.number}</Text>
                </Choice>
              </View>
            ))}
          </ScrollView>
          <Choice quiet onPress={() => open(false)}>
            <Text className={link + ' text-center'}>Fechar temporadas</Text>
          </Choice>
        </View>
      )}
    </>
  )
}

export function PhoneEpisode({
  targetRef,
  preferred,
  item,
  seriesImage,
  play,
  download,
  mark,
  next,
  watched,
  resumed,
  position,
}: {
  targetRef?: React.RefObject<ViewNode | null>
  preferred: boolean
  item: Episode
  seriesImage?: string | null
  play: () => void
  download: ReactNode
  mark: ReactNode
  next: boolean
  watched?: boolean
  resumed: boolean
  position?: number
}) {
  const [overflow, measure] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [failed, setFailed] = useState<string[]>([])
  const uri = [item.still, seriesImage].find(
    (url) => url && !failed.includes(url),
  )
  const color = useColors()
  const { width, fontScale } = useViewport()
  const stack = width / fontScale < 360
  return (
    <View ref={targetRef} collapsable={false} className="gap-1">
      <Choice
        preferred={preferred}
        selected={resumed}
        accessibilityLabel={episodePlayLabel(item, { watched, position, next })}
        onPress={play}
      >
        <View
          className={
            stack
              ? 'gap-3 self-stretch'
              : 'flex-row items-center gap-3 self-stretch'
          }
        >
          <View
            accessible={false}
            className={
              'aspect-video items-center justify-center overflow-hidden rounded-sm bg-sunken ' +
              (stack ? 'w-full' : 'w-[108px]')
            }
          >
            {uri && (
              <Image
                accessible={false}
                source={{ uri }}
                onError={() => setFailed((urls) => [...urls, uri])}
                className="absolute size-full"
              />
            )}
            <View className="size-8 items-center justify-center rounded-full bg-canvas">
              <PlayGlyph size={14} color={color.fg} />
            </View>
          </View>
          <View className="shrink gap-1">
            <Text className={label}>
              {item.code} · {item.title}
            </Text>
            {(!!position || next) && (
              <Text className={link}>{episodeStatus(position, next)}</Text>
            )}
            {watched && (
              <Text className="text-title-s text-ok">{watchedLabel}</Text>
            )}
          </View>
        </View>
      </Choice>
      {item.synopsis && (
        <View>
          <Text
            accessible={false}
            importantForAccessibility="no"
            className="absolute w-full opacity-0 text-body-m"
            onTextLayout={(event) =>
              measure(event.nativeEvent.lines.length > 2)
            }
          >
            {item.synopsis}
          </Text>
          <Text
            className="text-body-m text-fg-2"
            numberOfLines={expanded ? undefined : 2}
          >
            {item.synopsis}
          </Text>
        </View>
      )}
      <View className="flex-row flex-wrap items-center gap-2">
        {item.synopsis && overflow && (
          <Choice
            expanded={expanded}
            quiet
            accessibilityLabel={
              (expanded ? 'Recolher' : 'Ler') + ' sinopse de ' + item.code
            }
            onPress={() => setExpanded(!expanded)}
          >
            <Text className={link}>{synopsisLabel(expanded)}</Text>
          </Choice>
        )}
        {/* At the row's end, the download last: in one place on every
         * episode, with or without a ⋯ (#2885). */}
        <View className="ml-auto flex-row flex-wrap items-center gap-2">
          {mark}
          {download}
        </View>
      </View>
    </View>
  )
}
