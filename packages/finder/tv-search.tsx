import { titleWord } from '@filmes/engine/title-word'
import {
  Fragment,
  use,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useState,
  useRef,
  type ReactNode,
} from 'react'
import {
  DeviceEventEmitter,
  Keyboard,
  Platform,
  ScrollView,
  Text,
  TVFocusGuideView,
  View,
} from 'react-native'
import { LeavingContext, Modal } from './page-modal'
import { Choice, label } from './access'
import type { Hold } from './card-menu'
import { TitleCard } from './cinema'
import { pageFrame } from './page-frame'
import { focusedSpot } from './question'
import { focusFoot, focusRoom, PageFrameContext } from './use-landing'
import { cn } from './cn'
import { cardInfo, cardLabel, restoreCard } from './home'
import { Stars } from './star-scale'
import type { Film } from './screens'
import { pressSearchKey, type TitleSearchField } from './title-search'
import { suggestedSearches, type TvSuggestion } from './tv-title-search'
import type { Filters } from './discovery'
import type { ViewNode } from './native-refs'
import { landFocus } from './tv-focus'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { pageWidth, searchGrid } from './viewport'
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

type Suggestions = {
  films: readonly Film[]
  suggestions?: Promise<readonly TvSuggestion[]>
  choose: (text: string, filters?: Filters) => void
}

function SuggestedSearches({
  films,
  suggestions,
  choose,
  query,
}: Suggestions & { query: string }) {
  const [answer, setAnswer] = useState<{
    read: Promise<readonly TvSuggestion[]>
    options: readonly TvSuggestion[]
  }>()
  useEffect(() => {
    if (!suggestions) return
    let current = true
    void suggestions.then((options) => {
      if (current) setAnswer({ read: suggestions, options })
    })
    return () => {
      current = false
    }
  }, [suggestions])
  // Do not replace a second title under the remote when a name arrives.
  const waiting = suggestions && answer?.read !== suggestions
  const options = answer && answer.read === suggestions ? answer.options : []
  return suggestedSearches(query, films, options)
    .slice(0, waiting ? 1 : 2)
    .map(({ label: text, filters }, slot) => (
      <Button
        key={
          filters ? 'filter/' + (filters.tag ?? filters.com) : 'title/' + text
        }
        testID={'keyboard/edge/suggestion/' + slot}
        variant="quiet"
        focusable
        accessibilityLabel={'Buscar ' + text}
        onPress={() => choose(text, filters)}
        className="m-0 h-9 min-h-0 justify-center px-2 py-0 focus:bg-brand active:bg-brand"
      >
        <Text numberOfLines={1} maxFontSizeMultiplier={1.3} className={label}>
          {text}
        </Text>
      </Button>
    ))
}

function keyboardField(
  field: TitleSearchField,
  suggestion?: string,
): TitleSearchField {
  let chosen = suggestion
  const draft: TitleSearchField = {
    ...field,
    value: suggestion ?? field.value,
    change(value) {
      chosen = undefined
      draft.value = value
      field.change(value)
    },
    search(value = draft.value) {
      // Choosing already started the filtered read. Until it commits, the
      // old submit handler would replace it with a plain text search.
      if (value === chosen) return
      chosen = undefined
      draft.value = value
      field.search(value)
    },
  }
  return draft
}

function FinderKeyboard({
  field,
  restore,
  width,
  films,
  suggestions,
  choose,
}: Suggestions & {
  field: TitleSearchField
  restore?: 'poster' | 'keyboard'
  width: number
}) {
  const submit = useRef<ViewNode>(null)
  const [editing, setEditing] = useState(false)
  const [initial, setInitial] = useState(restore ? '' : 'A')
  // A kept keyboard must not ask for its first key again over the poster.
  if (restore && initial) setInitial('')
  // Android can dismiss the IME with Back without blurring the field.
  useEffect(() => {
    if (!editing) return
    const listener = Keyboard.addListener('keyboardDidHide', () =>
      setEditing(false),
    )
    return () => listener.remove()
  }, [editing])
  // Keep the rows stable. Between commits each press starts with the text
  // left by the previous one. A committed field owns the next batch.
  const lastField = useRef(field)
  useLayoutEffect(() => {
    lastField.current = keyboardField(field)
  }, [field])
  // What she types on the phone's remote with the focus on these keys (#3036).
  const typed = useEffectEvent((data: string) => {
    const said = JSON.parse(data) as { value: string } | { submit: true }
    if ('value' in said) lastField.current.change(said.value)
    else lastField.current.search()
  })
  useEffect(() => {
    const listener = DeviceEventEmitter.addListener(
      'FinderRemoteText',
      (data: string) => typed(data),
    )
    return () => listener.remove()
  }, [])
  const keys = rows.map((row) => (
    <View key={row[0]} className="flex-row gap-1.5">
      {row.map((key, index) => (
        <Button
          key={key}
          ref={key === 'submit' ? submit : undefined}
          variant="quiet"
          focusable
          testID={
            index === row.length - 1
              ? 'keyboard/edge/' + key
              : 'keyboard/' + key
          }
          hasTVPreferredFocus={(restore === 'keyboard' ? 'A' : initial) === key}
          onPress={() => {
            if (key === deviceKey) {
              setInitial(deviceKey)
              setEditing(true)
            } else pressSearchKey(lastField.current, key)
          }}
          className={cn(
            'm-0 h-9 min-h-0 min-w-0 flex-1 items-center bg-sunken p-0 focus:bg-brand active:bg-brand active:opacity-82',
            // Its words are the longest.
            key === deviceKey && 'flex-[1.6]',
          )}
        >
          {/* The key keeps its size, so its words stop growing. */}
          <Text maxFontSizeMultiplier={1.3} className={label}>
            {labels[key] ?? key}
          </Text>
        </Button>
      ))}
    </View>
  ))
  return (
    <View className="gap-1.5" style={{ width }}>
      {editing ? (
        <Modal transparent onRequestClose={() => setEditing(false)}>
          <View className="flex-1 items-center bg-canvas/90 pt-10">
            <View className="w-[480px] gap-3">
              <Input
                autoFocus
                accessibilityLabel={field.label}
                value={field.value}
                onChangeText={(text) => lastField.current.change(text)}
                maxLength={120}
                returnKeyType="search"
                onSubmitEditing={(event) => {
                  lastField.current.search(event.nativeEvent.text)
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
            className="mb-2 min-h-11 justify-center rounded-md border border-input bg-muted px-3"
          >
            <Text
              numberOfLines={1}
              ellipsizeMode="head"
              className={`text-title-s ${field.value ? 'text-fg' : 'text-fg-2'}`}
            >
              {field.value || field.placeholder}
            </Text>
          </View>
          {keys}
          <SuggestedSearches
            query={field.value}
            films={films}
            suggestions={suggestions}
            choose={(text, filters) => {
              lastField.current = keyboardField(field, text)
              landFocus(Platform.isTV, submit.current)
              choose(text, filters)
            }}
          />
        </>
      )}
    </View>
  )
}

/** A result's facts in the card's words and colours (`CardFacts`): the kind and
 * the year, then the Nota prevista in amber, the length and the IMDb's. Only a
 * larger font takes them to a second line. */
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

/** The one line over the posters (#3969): what the focused one is. Its two
 * names give way before its facts do, the second one first. A larger font has the facts under them. */
function ResultLine({ film, larger }: { film: Film; larger: boolean }) {
  const second = film.secondTitle
  return (
    <View
      testID="search-line"
      className={larger ? undefined : 'flex-row items-baseline gap-2'}
    >
      <View
        className={cn('flex-row items-baseline gap-2', !larger && 'flex-1')}
      >
        <Text
          numberOfLines={1}
          className={cn(label, second ? 'max-w-[65%] shrink-0' : 'shrink')}
        >
          {film.title}
        </Text>
        {second && (
          <Text numberOfLines={1} className="shrink text-caption text-fg-2">
            {second}
          </Text>
        )}
      </View>
      <View className={larger ? undefined : 'shrink-0'}>
        <ResultFacts film={film} />
      </View>
    </View>
  )
}

/** A poster's tag. FinderHost.kt takes Left from the first column to the keys,
 * and Right from them to the poster she left. */
function resultKey(film: Film, index: number, columns: number) {
  if (index === 0) return 'search/first'
  const edge = index % columns === 0 ? 'edge/' : ''
  return `search/${edge}${index}/${film.id}`
}

/** The posters in lines of `columns`. */
const linesOf = (films: readonly Film[], columns: number) =>
  Array.from({ length: Math.ceil(films.length / columns) }, (_, line) =>
    films.slice(line * columns, (line + 1) * columns),
  )

/** Buscar on the TV: the keys, and beside them the results as posters under
 * one line about the focused one (#3969). */
export function TvSearch({
  field,
  films,
  selected,
  suggestions,
  choose,
  scope,
  open,
  menu,
  children,
}: Suggestions & {
  field: TitleSearchField
  selected?: string
  /** What the posters come from, in the line's place while no poster has the
   * focus. */
  scope: string
  open: (film: Film) => void
  /** The result with its sheet (`CardMenu`). */
  menu: (film: Film, result: (hold: Hold) => ReactNode) => ReactNode
  children: ReactNode
}) {
  const [restore, setRestore] = useState(
    () => films.find((film) => film.id === selected)?.id,
  )
  const [focused, setFocused] = useState(restore)
  // Dissolve retries focus on the shell frame once the page has a layout.
  const shell = use(PageFrameContext)
  const [frame] = useState(() => shell ?? pageFrame())
  const { fontScale, width } = useViewport()
  const larger = fontScale > 1
  const { attach, scrolled } = frame
  const grid = searchGrid(pageWidth(width, true))
  // While dissolving, the retained page is still mounted over the detail.
  const left = use(LeavingContext)
  const target = !left && restore ? restoreCard(films, restore) : undefined
  const shown = films.find((film) => film.id === focused)
  const returning = !!selected && selected === focused
  const fallback = !left && restore && !target
  return (
    <View
      className="flex-1 flex-row py-6"
      style={{ gap: grid.gap, paddingHorizontal: grid.margin }}
      onFocus={() => {
        // A later retry must follow a move to another result or the keys.
        const spot = focusedSpot()
        if (spot) frame.rest(spot)
        setRestore(undefined)
      }}
    >
      {/* Up and Down stay in the keys and in the results: only Left and
          Right cross. */}
      <TVFocusGuideView trapFocusUp trapFocusDown>
        <View onFocus={() => setFocused(undefined)}>
          <FinderKeyboard
            field={field}
            restore={fallback ? 'keyboard' : returning ? 'poster' : undefined}
            width={grid.keyboard}
            films={films}
            suggestions={suggestions}
            choose={choose}
          />
        </View>
      </TVFocusGuideView>
      <View className="flex-1 gap-2">
        {/* It keeps its height, so the posters never move under the focus. */}
        <View
          className="justify-center px-1.5"
          style={{ minHeight: (larger ? 62 : 24) * fontScale }}
        >
          {shown ? (
            <ResultLine film={shown} larger={larger} />
          ) : (
            <Text className={label}>{scope}</Text>
          )}
        </View>
        <PageFrameContext value={frame}>
          <ScrollView
            ref={attach}
            onScroll={scrolled}
            fadingEdgeLength={focusRoom}
            // A scroll takes the remote's focus itself when nothing in it can,
            // and shows no ring; one that does not scroll never does.
            scrollEnabled={films.length > 0}
            // Its room is the focus ring's, which the scroll would cut.
            className="m-[-3px] flex-1"
            contentContainerClassName="p-[3px]"
            contentContainerStyle={{ paddingBottom: focusFoot }}
          >
            <TVFocusGuideView trapFocusUp trapFocusDown>
              <View className="gap-2 px-1.5">{children}</View>
              <View style={{ gap: grid.between }}>
                {linesOf(films, grid.columns).map((line, row) => (
                  // Right on a line's last poster stays there: a short last
                  // line's went to one of the lines over it.
                  <TVFocusGuideView
                    key={line[0].id}
                    trapFocusRight
                    style={{ flexDirection: 'row', gap: grid.between }}
                  >
                    {line.map((film, column) => (
                      <Fragment key={film.id}>
                        {menu(film, (hold) => (
                          <Choice
                            {...hold}
                            card
                            width={grid.cardWidth}
                            testID={resultKey(
                              film,
                              row * grid.columns + column,
                              grid.columns,
                            )}
                            preferred={target?.id === film.id}
                            onFocus={() => setFocused(film.id)}
                            onPress={() => {
                              // Keep the id until focus lands on Back. A late
                              // answer can remount the row in the meantime.
                              setRestore(film.id)
                              open(film)
                            }}
                            accessibilityLabel={cardLabel(film)}
                          >
                            <TitleCard film={film} caption={false} lettering />
                          </Choice>
                        ))}
                      </Fragment>
                    ))}
                  </TVFocusGuideView>
                ))}
              </View>
            </TVFocusGuideView>
          </ScrollView>
        </PageFrameContext>
      </View>
    </View>
  )
}
