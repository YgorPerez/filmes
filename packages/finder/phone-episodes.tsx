import { useState, type ReactNode } from 'react'
import { Image, Modal, ScrollView, Text, View } from 'react-native'
import { Choice, label, link } from './access'
import { episodePlayLabel, episodeStatus, watchedLabel } from './play-labels'
import { useViewport } from './viewport-root'
import type { Episode, Season } from './client'
import { theme } from './theme'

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
  const [choosing, open] = useState(false)
  return (
    <>
      <View className="flex-row flex-wrap items-center gap-2">
        <View
          className="grow max-w-full"
          style={{ flexBasis: 170 * fontScale }}
        >
          <Choice
            accessibilityLabel={
              'Escolher temporada. Temporada ' + chosen.number
            }
            onPress={() => open(true)}
          >
            <View className="flex-row items-center justify-between gap-2">
              <Text className="shrink text-title-s text-fg">
                Temporada {chosen.number}
              </Text>
              <View className="size-[9px] rotate-45 border-r-2 border-b-2 border-fg-2" />
            </View>
          </Choice>
        </View>
        {download}
      </View>
      <Modal visible={choosing} transparent onRequestClose={() => open(false)}>
        <View className="flex-1 justify-end bg-scrim">
          <ScrollView
            className="max-h-[75%] bg-raised"
            contentContainerClassName="gap-2 p-4"
          >
            <Text accessibilityRole="header" className={label}>
              Escolher temporada
            </Text>
            {seasons.map((row) => (
              <Choice
                key={row.number}
                selected={chosen.number === row.number}
                onPress={() => {
                  select(row.number)
                  open(false)
                }}
              >
                <Text
                  className={label}
                  style={{
                    color:
                      chosen.number === row.number
                        ? theme.color.brandInk
                        : theme.color.fg,
                  }}
                >
                  Temporada {row.number}
                </Text>
              </Choice>
            ))}
            <Choice quiet onPress={() => open(false)}>
              <Text className={label}>Cancelar</Text>
            </Choice>
          </ScrollView>
        </View>
      </Modal>
    </>
  )
}

export function PhoneEpisode({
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
  const [expanded, setExpanded] = useState(false)
  const [failed, setFailed] = useState<string[]>([])
  const uri = [item.still, seriesImage].find(
    (url) => url && !failed.includes(url),
  )
  const { width, fontScale } = useViewport()
  const stack = width / fontScale < 360
  return (
    <View className="gap-1">
      <Choice
        selected={resumed}
        accessibilityLabel={episodePlayLabel(item, { watched, position })}
        onPress={play}
      >
        <View className={stack ? 'gap-3' : 'flex-row items-center gap-3'}>
          {uri && (
            <Image
              accessible={false}
              source={{ uri }}
              onError={() => setFailed((urls) => [...urls, uri])}
              className={
                stack
                  ? 'w-full aspect-video rounded-sm'
                  : 'w-[108px] aspect-video rounded-sm'
              }
            />
          )}
          <View className="shrink gap-1">
            <Text
              className={label}
              style={{ color: resumed ? theme.color.brandInk : theme.color.fg }}
            >
              ▶ {item.number} · {item.title}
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
        <Text
          className="text-body-m text-fg-2"
          numberOfLines={expanded ? undefined : 2}
        >
          {item.synopsis}
        </Text>
      )}
      <View className="flex-row flex-wrap items-center gap-2">
        {item.synopsis && (
          <Choice
            quiet
            accessibilityLabel={
              (expanded ? 'Recolher' : 'Ler') + ' sinopse de ' + item.code
            }
            onPress={() => setExpanded(!expanded)}
          >
            <Text className={link}>
              {expanded ? 'Recolher' : 'Ler sinopse'}
            </Text>
          </Choice>
        )}
        {mark}
        {download}
      </View>
    </View>
  )
}
