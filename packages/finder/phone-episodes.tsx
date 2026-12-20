import { useState, type ReactNode } from 'react'
import { Alert, Modal, ScrollView, Text, View } from 'react-native'
import { Choice, label } from './access'
import type { Season } from './client'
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
        <View style={{ flexGrow: 1, flexBasis: 150 }}>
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
