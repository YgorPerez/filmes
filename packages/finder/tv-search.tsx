import { useEffect, useState, type ReactNode } from 'react'
import {
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'
import { Choice, label } from './access'
import { TitleCard, body } from './cinema'
import { cardInfo, cardLabel } from './home'
import type { Film } from './screens'
import { pressSearchKey, type TitleSearchField } from './title-search'

const deviceKey = 'device'
const labels: Record<string, string> = {
  device: 'Teclado da TV',
  space: 'Espaço',
  delete: 'Apagar',
  clear: 'Limpar',
  submit: 'Buscar',
}
const rows = [
  ...['ABCDEF', 'GHIJKL', 'MNOPQR', 'STUVWX', 'YZ0123', '456789'].map((row) =>
    row.split(''),
  ),
  ['space', 'delete', 'clear'],
  [deviceKey, 'submit'],
]

function FinderKeyboard({
  field,
  restore,
}: {
  field: TitleSearchField
  restore: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [initial, setInitial] = useState(restore ? '' : 'A')
  // Android can dismiss the IME with Back without blurring the field.
  useEffect(() => {
    if (!editing) return
    const listener = Keyboard.addListener('keyboardDidHide', () =>
      setEditing(false),
    )
    return () => listener.remove()
  }, [editing])
  return (
    <View className="w-[306px] gap-1.5">
      {editing ? (
        <Modal transparent onRequestClose={() => setEditing(false)}>
          <View className="flex-1 items-center bg-canvas/90 pt-10">
            <View className="w-[480px] gap-3">
              <TextInput
                autoFocus
                accessibilityLabel={field.label}
                value={field.value}
                onChangeText={field.change}
                maxLength={120}
                returnKeyType="search"
                onSubmitEditing={(event) => {
                  field.search(event.nativeEvent.text)
                  setEditing(false)
                }}
                onBlur={() => setEditing(false)}
                className="rounded-md border-2 border-fg p-3 text-title-s text-fg"
              />
              <Choice onPress={() => setEditing(false)}>
                <Text className={label}>Teclado do Finder</Text>
              </Choice>
            </View>
          </View>
        </Modal>
      ) : (
        <>
          <Text
            numberOfLines={1}
            ellipsizeMode="head"
            className="mb-2 text-title-s text-fg"
          >
            {field.value || field.placeholder}
          </Text>
          {rows.map((row) => (
            <View key={row[0]} className="flex-row gap-1.5">
              {row.map((key, index) => (
                <Pressable
                  key={key}
                  focusable
                  accessibilityRole="button"
                  testID={
                    index === row.length - 1
                      ? 'keyboard/edge/' + key
                      : 'keyboard/' + key
                  }
                  hasTVPreferredFocus={initial === key}
                  onPress={() => {
                    if (key === deviceKey) {
                      setInitial(deviceKey)
                      setEditing(true)
                    } else pressSearchKey(field, key)
                  }}
                  className="h-11 flex-1 items-center justify-center rounded-md border-[3px] border-transparent bg-sunken focus:border-fg focus:bg-brand active:opacity-82"
                >
                  <Text className={label}>{labels[key] ?? key}</Text>
                </Pressable>
              ))}
            </View>
          ))}
        </>
      )}
    </View>
  )
}

export function TvSearch({
  field,
  films,
  selected,
  open,
  menu,
  children,
}: {
  field: TitleSearchField
  films: readonly Film[]
  selected?: string
  open: (film: Film) => void
  menu: (film: Film) => ReactNode
  children: ReactNode
}) {
  const [restore, setRestore] = useState(
    () => films.find((film) => film.id === selected)?.id,
  )
  return (
    <View
      className="flex-1 flex-row gap-5 px-5 py-6"
      onFocus={() => setRestore(undefined)}
    >
      <FinderKeyboard field={field} restore={!!restore} />
      <ScrollView className="flex-1" contentContainerClassName="gap-2">
        {children}
        {films.map((film, index) => (
          <View key={film.id} className="flex-row items-center">
            <View className="flex-1">
              <Choice
                testID={index === 0 ? 'search/first' : 'search/result'}
                preferred={restore === film.id}
                onPress={() => open(film)}
                accessibilityLabel={cardLabel(film)}
              >
                <View className="flex-row items-center gap-3 self-stretch">
                  <View className="w-[54px]">
                    <TitleCard film={film} caption={false} />
                  </View>
                  <View className="flex-1 gap-1">
                    <Text numberOfLines={2} className={label}>
                      {film.title}
                    </Text>
                    <Text className={body}>
                      {[
                        film.originalTitle !== film.title && film.originalTitle,
                        film.kind === 'show' ? 'Série' : 'Filme',
                        cardInfo(film).detail,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                </View>
              </Choice>
            </View>
            {menu(film)}
          </View>
        ))}
      </ScrollView>
    </View>
  )
}
