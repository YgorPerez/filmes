import { titleWord } from '@filmes/engine/title-word'
import {
  Fragment,
  useEffect,
  useEffectEvent,
  useState,
  type ReactNode,
} from 'react'
import {
  DeviceEventEmitter,
  Keyboard,
  ScrollView,
  Text,
  TVFocusGuideView,
  View,
} from 'react-native'
import { Modal } from './page-modal'
import { Choice, label } from './access'
import type { Hold } from './card-menu'
import { TitleCard } from './cinema'
import { pageFrame } from './page-frame'
import { focusFoot, focusRoom, PageFrameContext } from './use-landing'
import { cardInfo, cardLabel } from './home'
import { Stars } from './star-scale'
import type { Film } from './screens'
import { pressSearchKey, type TitleSearchField } from './title-search'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { useViewport } from './viewport-root'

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
  // What she types on the phone's remote with the focus on these keys (#3036).
  const typed = useEffectEvent((data: string) => {
    const said = JSON.parse(data) as { value: string } | { submit: true }
    if ('value' in said) field.change(said.value)
    else field.search(field.value)
  })
  useEffect(() => {
    const listener = DeviceEventEmitter.addListener(
      'FinderRemoteText',
      (data: string) => typed(data),
    )
    return () => listener.remove()
  }, [])
  return (
    <View className="w-[306px] gap-1.5">
      {editing ? (
        <Modal transparent onRequestClose={() => setEditing(false)}>
          <View className="flex-1 items-center bg-canvas/90 pt-10">
            <View className="w-[480px] gap-3">
              <Input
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
              />
              <Choice onPress={() => setEditing(false)}>
                <Text className={label}>Teclado do Finder</Text>
              </Choice>
            </View>
          </View>
        </Modal>
      ) : (
        <>
          {/* The field's look (ui/input.tsx) and not the field: the keys
              below type in it, and the remote does not stop here. */}
          <View
            accessible
            accessibilityLabel={
              field.value ? `${field.label}, ${field.value}` : field.label
            }
            className="mb-2 min-h-[52px] justify-center rounded-md border border-input bg-muted px-3"
          >
            <Text
              numberOfLines={1}
              ellipsizeMode="head"
              className={`text-title-s ${field.value ? 'text-fg' : 'text-fg-2'}`}
            >
              {field.value || field.placeholder}
            </Text>
          </View>
          {rows.map((row) => (
            <View key={row[0]} className="flex-row gap-1.5">
              {row.map((key, index) => (
                <Button
                  key={key}
                  variant="quiet"
                  focusable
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
                  className="m-0 h-11 min-h-0 min-w-0 flex-1 items-center bg-sunken p-0 focus:bg-brand active:bg-brand active:opacity-82"
                >
                  {/* The key keeps its size, so its words stop growing. */}
                  <Text maxFontSizeMultiplier={1.3} className={label}>
                    {labels[key] ?? key}
                  </Text>
                </Button>
              ))}
            </View>
          ))}
        </>
      )}
    </View>
  )
}

/** A result's facts, one line under its title, in the card's words and
 * colours (`CardFacts`): the kind and the year, then the Nota prevista in amber.
 * The original title is over them, where a long one takes no fact's room
 * (#3553). Only a larger font takes them to a second line. */
function ResultFacts({ film }: { film: Film }) {
  const { prediction, length, imdb } = cardInfo(film)
  const rest = [length, imdb].filter(Boolean)
  const words = 'text-caption text-fg-2 tabular-nums'
  return (
    <View className="flex-row flex-wrap items-center gap-x-1">
      <Text className={words}>
        {[titleWord(film), film.year].filter(Boolean).join(' · ')}
        {(prediction !== undefined || rest.length > 0) && ' ·'}
      </Text>
      {prediction !== undefined && (
        <Stars
          rating={prediction}
          predicted
          forYou
          className="text-caption font-strong tabular-nums"
          size={13}
        />
      )}
      {rest.length > 0 && (
        <Text className={words}>
          {prediction !== undefined && '· '}
          {rest.join(' · ')}
        </Text>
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
  /** The result with its sheet (`CardMenu`). */
  menu: (film: Film, result: (hold: Hold) => ReactNode) => ReactNode
  children: ReactNode
}) {
  const [restore, setRestore] = useState(
    () => films.find((film) => film.id === selected)?.id,
  )
  const [frame] = useState(pageFrame)
  // A larger font takes the lines it needs.
  const larger = useViewport().fontScale > 1
  const { attach, scrolled } = frame
  return (
    <View
      className="flex-1 flex-row gap-5 px-5 py-6"
      onFocus={() => setRestore(undefined)}
    >
      {/* Up and Down stay in the keys and in the results: only Left and
          Right cross. */}
      <TVFocusGuideView trapFocusUp trapFocusDown>
        <FinderKeyboard field={field} restore={!!restore} />
      </TVFocusGuideView>
      <PageFrameContext value={frame}>
        <ScrollView
          ref={attach}
          onScroll={scrolled}
          fadingEdgeLength={focusRoom}
          // A scroll takes the remote's focus itself when nothing in it can,
          // and shows no ring; one that does not scroll never does.
          scrollEnabled={films.length > 0}
          className="m-[-3px] flex-1"
          contentContainerClassName="p-[3px]"
          contentContainerStyle={{ paddingBottom: focusFoot }}
        >
          <TVFocusGuideView trapFocusUp trapFocusDown>
            <View className="gap-2">
              {children}
              {films.map((film, index) => (
                <Fragment key={film.id}>
                  {menu(film, (hold) => (
                    <Choice
                      {...hold}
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
                          <Text
                            numberOfLines={larger ? undefined : 2}
                            className={label}
                          >
                            {film.title}
                          </Text>
                          {film.originalTitle &&
                            film.originalTitle !== film.title && (
                              <Text
                                numberOfLines={larger ? undefined : 1}
                                className="text-caption text-fg-2"
                              >
                                {film.originalTitle}
                              </Text>
                            )}
                          <ResultFacts film={film} />
                        </View>
                      </View>
                    </Choice>
                  ))}
                </Fragment>
              ))}
            </View>
          </TVFocusGuideView>
        </ScrollView>
      </PageFrameContext>
    </View>
  )
}
