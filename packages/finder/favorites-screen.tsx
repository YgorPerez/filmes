// Where her Favoritos change on the phone and the TV (#2984, #3197), opened from her own Perfil and from Sua Conta, as
// the site's editor (`favorites-editor.tsx`): her four places, the search, and her highest Notas as posters. What a
// change does is `favorites.ts`, the same on the three.
import {
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { Platform, View } from 'react-native'
import { NotOpened, PartNotOpened } from './not-opened'
import { Choice } from './access'
import { Artwork } from './cinema'
import {
  favoritesEditor,
  offered,
  placeChoices,
  type FavoritesSource,
  type FavoriteTitle,
} from './favorites'
import type { ViewNode } from './native-refs'
import { BackLink, PageTitle, SectionTitle } from './page-parts'
import { FAVORITES_MAX, PROFILE_WORDS, titled } from './profile-words'
import { ask } from './question'
import { SearchField } from './search-field'
import { Busy, Failed, PagesFoot, usePages, useRead } from './social-parts'
import { Text } from './ui/text'
import { PageFrameContext, useBroughtIn } from './use-landing'
import { useViewport } from './viewport-root'
import { useWideRow } from './use-wide-row'

const words = PROFILE_WORDS.favorites

export function FavoritesScreen({
  source,
  read,
  back,
  from = 'Perfil',
  television = Platform.isTV,
}: {
  source: FavoritesSource
  /** Her Favoritos as they are, with their posters. */
  read: () => Promise<readonly FavoriteTitle[]>
  back: () => void
  /** The page Voltar goes to. */
  from?: string
  television?: boolean
}) {
  const { value, again } = useRead(read)
  const frame = use(PageFrameContext)
  // Editar is down the page in Sua Conta, and this one starts on her places.
  useEffect(() => void frame?.upTo(0), [frame])
  if (value === 'failed') return <NotOpened again={again} />
  return (
    <>
      <BackLink label={from} onPress={back} />
      <View className="gap-1">
        <PageTitle>{words.title}</PageTitle>
        <Text className="text-body-m text-fg-2">{words.lead}</Text>
      </View>
      {value === 'busy' && <Busy />}
      {value === 'missing' && <Failed>Não deu para abrir os Favoritos.</Failed>}
      {typeof value === 'object' && (
        <Editor initial={value} source={source} television={television} />
      )}
    </>
  )
}

/** Where she last pressed: a place, or a poster of the grid. What the change did is said right under it. */
type Spot = { part: 'places' | 'offered'; at: number }

function Editor({
  initial,
  source,
  television,
}: {
  initial: readonly FavoriteTitle[]
  source: FavoritesSource
  television: boolean
}) {
  const [editor] = useState(() => favoritesEditor(initial, source.save))
  const { favorites, said, failed } = useSyncExternalStore(
    editor.subscribe,
    editor.read,
    editor.read,
  )
  const [spot, setSpot] = useState<Spot>({ part: 'places', at: 0 })
  /** Desfazer leaves as she presses it: the remote goes back to where she was. */
  const [landing, setLanding] = useState(false)
  const pressed = (part: Spot['part'], at: number) => {
    setSpot({ part, at })
    setLanding(false)
  }
  const done =
    said !== null || failed ? (
      <Done
        television={television}
        said={said}
        undo={() => {
          setLanding(true)
          editor.undo()
        }}
      />
    ) : null
  const stands = (part: Spot['part']) =>
    spot.part === part ? { at: spot.at, landing, done } : undefined
  return (
    <>
      <Places
        favorites={favorites}
        stands={stands('places')}
        press={(title, at) => {
          pressed('places', at)
          ask({
            title: titled(title.title, title.year),
            even: true,
            answers: placeChoices(editor, title).map(({ text, act }) => ({
              text,
              onPress: act,
            })),
          })
        }}
      />
      <Offered
        source={source}
        favorites={favorites}
        television={television}
        stands={stands('offered')}
        pick={(title, at) => {
          pressed('offered', at)
          if (editor.pick(title)) return
          ask({
            title: words.whoLeaves(title.title),
            even: true,
            answers: favorites.map((leaving) => ({
              text: titled(leaving.title, leaving.year),
              onPress: () => editor.swap(leaving.film, title),
            })),
          })
        }}
      />
    </>
  )
}

type Stands = { at: number; landing: boolean; done: ReactNode }

/** What the last change did, with its Desfazer; or that it was not saved. */
function Done({
  said,
  undo,
  television,
}: {
  said: string | null
  undo: () => void
  /** The TV's page follows the remote, which goes on with the titles. */
  television: boolean
}) {
  const brought = useBroughtIn()
  if (said === null) return <Failed>{words.failed}</Failed>
  return (
    <View
      {...(television ? undefined : brought)}
      className="flex-row items-center gap-3 rounded-md bg-sunken py-1 pr-1 pl-3"
    >
      <Text accessibilityLiveRegion="polite" className="flex-1 text-body-m">
        {said}
      </Text>
      <Choice quiet onPress={undo}>
        <Text className="text-brand-ink">{words.undo}</Text>
      </Choice>
    </View>
  )
}

/** Her four places, in order: a filled one is a choice, a free one dashed. */
function Places({
  favorites,
  stands,
  press,
}: {
  favorites: readonly FavoriteTitle[]
  stands: Stands | undefined
  press: (title: FavoriteTitle, at: number) => void
}) {
  const wide = useWideRow()
  return (
    <View className="gap-2">
      {/* A card's box holds its focus ring, as in the Diário's grid. */}
      <View accessibilityLabel={words.places} className="-mx-1.5 flex-row">
        {Array.from({ length: FAVORITES_MAX }, (_, at) => {
          const title = favorites[at]
          return (
            // By its number: the remote stays on the place when the title in it changes.
            <View key={`place-${at}`} className={wide ? 'w-1/6' : 'w-1/4'}>
              {title ? (
                <Choice
                  card
                  preferred={stands?.landing && stands.at === at}
                  accessibilityLabel={words.filled(
                    titled(title.title, title.year),
                    at + 1,
                  )}
                  onPress={() => press(title, at)}
                >
                  <Picture title={title} />
                </Choice>
              ) : (
                <View
                  accessible
                  accessibilityLabel={words.free(at + 1)}
                  className="p-1.5"
                >
                  <View className="aspect-[2/3] items-center justify-center rounded-sm border-[1.5px] border-dashed border-line-strong">
                    <Text className="text-title-m text-fg-2">{at + 1}</Text>
                  </View>
                </View>
              )}
            </View>
          )
        })}
      </View>
      {stands?.done}
    </View>
  )
}

const Picture = ({ title }: { title: FavoriteTitle }) => (
  <Artwork
    key={title.film}
    film={{ id: title.film, title: title.title, poster: title.poster }}
    lettering
  />
)

type Picks = {
  source: FavoritesSource
  favorites: readonly FavoriteTitle[]
  television: boolean
  stands: Stands | undefined
  pick: (title: FavoriteTitle, at: number) => void
}

/** The search, and the titles under it. */
function Offered(picks: Picks) {
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const look = (typed: string) => setQuery(typed.trim())
  return (
    <>
      <View className="flex-row items-center gap-3">
        <View className="flex-1">
          <SearchField
            television={picks.television}
            field={{
              label: words.search,
              placeholder: words.search,
              value: text,
              change: (typed) => {
                setText(typed)
                // Cleared, her Notas are back.
                if (!typed.trim()) setQuery('')
              },
              search: (typed) => look(typed ?? text),
            }}
          />
        </View>
        <Choice onPress={() => look(text)}>
          <Text>Buscar</Text>
        </Choice>
      </View>
      <Titles key={query} query={query} {...picks} />
    </>
  )
}

/** The titles of one search, or her Notas: the next page comes as the end of what she read gets near. */
function Titles({
  query,
  source,
  favorites,
  television,
  stands,
  pick,
}: Picks & { query: string }) {
  const read = useCallback(
    async (after?: string | null) => {
      const page = await source.choices({
        ...(query && { query }),
        ...(after && { after }),
      })
      return { items: [page], next: page.next }
    },
    [source, query],
  )
  const list = usePages(read)
  const pages = list.pages?.items ?? []
  const first = pages[0]
  const wide = useWideRow()
  const columns = television || wide ? 5 : 3
  const titles = offered(
    pages.map((page) => page.titles),
    favorites,
  )
  const rows = Array.from(
    { length: Math.ceil(titles.length / columns) },
    (_, row) => titles.slice(row * columns, (row + 1) * columns),
  )
  // The row she stands on, or the last one when what she picked was alone in it.
  const under =
    stands && Math.min(Math.floor(stands.at / columns), rows.length - 1)
  const end = useNearEnd(
    list.status === 'idle' && list.pages?.next ? list.more : undefined,
  )
  return (
    <>
      {first && <SectionTitle>{words.offered[first.source]}</SectionTitle>}
      {first?.source === 'search' && first.titles.length === 0 && (
        <Text
          accessibilityLiveRegion="polite"
          className="text-body-m text-fg-2"
        >
          {words.none}
        </Text>
      )}
      {rows.length === 0 && stands?.done}
      <View className="gap-2">
        {rows.map((row, line) => (
          <View key={`row-${line}`} className="gap-2">
            <View className="-mx-1.5 flex-row">
              {row.map((title, column) => {
                const at = line * columns + column
                return (
                  // By its place, as above: the next title takes the one she picked.
                  <View
                    key={`title-${at}`}
                    className={columns === 5 ? 'w-1/5' : 'w-1/3'}
                  >
                    <Choice
                      card
                      preferred={stands?.landing && stands.at === at}
                      accessibilityLabel={words.put(
                        titled(title.title, title.year),
                      )}
                      onPress={() => pick(title, at)}
                    >
                      <View
                        className="gap-1.5"
                        importantForAccessibility="no-hide-descendants"
                      >
                        <Picture title={title} />
                        <Text
                          className="text-caption text-fg-2"
                          numberOfLines={2}
                        >
                          {titled(title.title, title.year)}
                        </Text>
                      </View>
                    </Choice>
                  </View>
                )
              })}
            </View>
            {line === under && stands?.done}
          </View>
        ))}
      </View>
      <View {...end} />
      {list.status === 'failed' && !list.pages ? (
        <PartNotOpened again={list.more}>{words.unread}</PartNotOpened>
      ) : (
        <PagesFoot list={list} />
      )}
    </>
  )
}

/** Calls `reach` when the piece it is put on is less than a screen away; the ref and the `onLayout` go on the piece. */
function useNearEnd(reach: (() => void) | undefined) {
  const frame = use(PageFrameContext)
  const { height } = useViewport()
  const node = useRef<ViewNode>(null)
  const look = useCallback(() => {
    if (!reach || !node.current) return
    frame?.keep(node.current, (offset, top) => {
      if (top < offset + height * 2) reach()
      return offset
    })
  }, [frame, height, reach])
  useEffect(() => {
    look()
    return frame?.watch(look)
  }, [frame, look])
  return { ref: node, onLayout: look }
}
