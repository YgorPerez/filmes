import { useState, type ReactNode } from 'react'
import { Alert, Image, Modal, ScrollView, Text, View } from 'react-native'
import { Choice, label, link } from './access'
import { clockText } from './clock'
import { episodePlayLabel } from './play-labels'
import { useViewport } from './viewport-root'
import type { Episode, Season } from './client'
import { theme } from './theme'

export function confirmSeason(season: number) {
  return new Promise<boolean>((resolve) => {
    Alert.alert(
      'Baixar temporada ' + season + '?',
      'Todos os episódios desta temporada serão baixados.',
      [
        { text: 'Cancelar', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Baixar', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    )
  })
}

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
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <View
          style={{ flexGrow: 1, flexBasis: 170 * fontScale, maxWidth: '100%' }}
        >
          <Choice
            accessibilityLabel={
              'Escolher temporada. Temporada ' + chosen.number
            }
            onPress={() => open(true)}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <Text className={label} style={{ flexShrink: 1 }}>
                Temporada {chosen.number}
              </Text>
              <View
                style={{
                  width: 9,
                  height: 9,
                  borderRightWidth: 2,
                  borderBottomWidth: 2,
                  borderColor: theme.color.fg2,
                  transform: [{ rotate: '45deg' }],
                }}
              />
            </View>
          </Choice>
        </View>
        {download}
      </View>
      <Modal visible={choosing} transparent onRequestClose={() => open(false)}>
        <View
          style={{
            flex: 1,
            justifyContent: 'flex-end',
            backgroundColor: theme.color.scrim,
          }}
        >
          <ScrollView
            style={{ maxHeight: '75%', backgroundColor: theme.color.raised }}
            contentContainerStyle={{ padding: 16, gap: 8 }}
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
  watched,
  resumed,
  position,
}: {
  item: Episode
  seriesImage?: string | null
  play: () => void
  download: ReactNode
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
    <View style={{ gap: 4 }}>
      <Choice
        selected={resumed}
        accessibilityLabel={episodePlayLabel(item, { watched, position })}
        onPress={play}
      >
        <View
          style={{
            flexDirection: stack ? 'column' : 'row',
            gap: 12,
            alignItems: stack ? 'stretch' : 'center',
          }}
        >
          {uri && (
            <Image
              accessible={false}
              source={{ uri }}
              onError={() => setFailed((urls) => [...urls, uri])}
              style={{
                width: stack ? '100%' : 108,
                aspectRatio: 16 / 9,
                borderRadius: theme.radius.sm,
              }}
            />
          )}
          <View style={{ flexShrink: 1, gap: 4 }}>
            <Text
              className={label}
              style={{ color: resumed ? theme.color.brandInk : theme.color.fg }}
            >
              ▶ {item.number} · {item.title}
            </Text>
            {resumed && (
              <Text className={link}>
                {position ? 'Continuar · ' + clockText(position) : 'A seguir'}
              </Text>
            )}
            {watched && (
              <Text className={label} style={{ color: theme.color.ok }}>
                Já visto
              </Text>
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
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 8,
        }}
      >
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
        {download}
      </View>
    </View>
  )
}
