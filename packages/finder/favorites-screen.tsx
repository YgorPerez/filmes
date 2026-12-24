// Where her Favoritos change on the phone and the TV (#2984), opened from her own Perfil, as the site's sheet
// (`favorites-editor.tsx`): each film moves up or down or leaves, and the search adds one while there is room.
import { useCallback, useState } from 'react'
import { Platform, View } from 'react-native'
import { NotOpened } from './not-opened'
import { Choice } from './access'
import type { finderClient, TasteChange } from './client'
import { BackLink, ListRow, PageTitle, SectionTitle } from './page-parts'
import { FAVORITES_MAX, PROFILE_WORDS, titled } from './profile-words'
import { SearchField } from './search-field'
import { Busy, Cover, Failed, useRead } from './social-parts'
import type { FavoriteView } from './social-views'
import { Text } from './ui/text'

type Client = Pick<ReturnType<typeof finderClient>, 'tasteView' | 'search'>
type Found = { id: string; title: string; year?: number | null }

const words = PROFILE_WORDS.favorites

export function FavoritesScreen({
  person,
  client,
  read,
  back,
  television = Platform.isTV,
}: {
  person: string
  client: Client
  /** Her Favoritos as they are, with their posters. */
  read: () => Promise<readonly FavoriteView[]>
  back: () => void
  television?: boolean
}) {
  const { value, again, set } = useRead(read)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const change = useCallback(
    async (target: string, action: TasteChange) => {
      setState('busy')
      try {
        await client.tasteView(person, { target, action })
        set(await read())
        setState('idle')
        return true
      } catch {
        setState('failed')
        return false
      }
    },
    [client, person, read, set],
  )
  const favorites = typeof value === 'object' ? value : null
  if (value === 'failed') return <NotOpened again={again} />
  return (
    <>
      <BackLink label="Perfil" onPress={back} />
      <View className="gap-1">
        <PageTitle>{words.title}</PageTitle>
        <Text className="text-body-m text-fg-2">{words.lead}</Text>
      </View>
      {value === 'busy' && <Busy />}
      {value === 'missing' && <Failed>Não deu para abrir os Favoritos.</Failed>}
      {favorites?.map((favorite, index) => (
        <FavoriteRow
          key={favorite.film}
          favorite={favorite}
          busy={state === 'busy'}
          change={(action) => void change(favorite.film, action)}
          raise={index > 0}
          // One place down is the next one's place up.
          lower={favorites[index + 1]?.film}
          lowerTo={(film) => void change(film, 'raise')}
        />
      ))}
      {state === 'failed' && (
        <Failed>Não deu para mudar os Favoritos. Tente de novo.</Failed>
      )}
      {favorites && favorites.length >= FAVORITES_MAX && (
        <Text className="text-body-m text-fg-2">{words.full}</Text>
      )}
      {favorites && favorites.length < FAVORITES_MAX && (
        <AddFavorite
          television={television}
          search={(query) => client.search(person, query)}
          picked={favorites.map((favorite) => favorite.film)}
          add={(film) => change(film, 'favorite')}
        />
      )}
    </>
  )
}

function FavoriteRow({
  favorite,
  busy,
  change,
  raise,
  lower,
  lowerTo,
}: {
  favorite: FavoriteView
  busy: boolean
  change: (action: 'raise' | 'unfavorite') => void
  /** Whether one is over it. */
  raise: boolean
  /** The one under it. */
  lower: string | undefined
  lowerTo: (film: string) => void
}) {
  const { film, title, year, poster } = favorite
  return (
    <View className="flex-row items-center gap-3 rounded-md bg-sunken p-3">
      <Cover film={film} title={title} poster={poster} />
      <View className="flex-1 gap-2">
        <Text className="text-title-s">{titled(title, year)}</Text>
        <View className="flex-row flex-wrap gap-2">
          {raise && (
            <Choice
              compact
              disabled={busy}
              accessibilityLabel={words.up(title)}
              onPress={() => change('raise')}
            >
              <Text>{words.upShort}</Text>
            </Choice>
          )}
          {lower !== undefined && (
            <Choice
              compact
              disabled={busy}
              accessibilityLabel={words.down(title)}
              onPress={() => lowerTo(lower)}
            >
              <Text>{words.downShort}</Text>
            </Choice>
          )}
          <Choice
            compact
            disabled={busy}
            accessibilityLabel={words.remove(title)}
            onPress={() => change('unfavorite')}
          >
            <Text>{words.removeShort}</Text>
          </Choice>
        </View>
      </View>
    </View>
  )
}

/** The search, whose answers a tap puts at the end of the list. */
function AddFavorite({
  television,
  search,
  picked,
  add,
}: {
  television: boolean
  search: (query: string) => Promise<readonly (Found & { kind?: string })[]>
  picked: readonly string[]
  add: (film: string) => Promise<boolean>
}) {
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<readonly Found[] | 'busy' | 'failed'>()
  async function look(text: string) {
    if (!text.trim()) return
    setFound('busy')
    try {
      const films = await search(text.trim())
      // Favoritos are films only.
      setFound(films.filter((film) => film.kind !== 'show'))
    } catch {
      setFound('failed')
    }
  }
  const films = Array.isArray(found) ? (found as readonly Found[]) : null
  return (
    <>
      <SectionTitle>{words.add}</SectionTitle>
      <View className="flex-row items-center gap-3">
        <View className="flex-1">
          <SearchField
            television={television}
            field={{
              label: 'Filme',
              placeholder: 'Busque pelo nome',
              value: query,
              change: setQuery,
              search: (text) => void look(text ?? query),
            }}
          />
        </View>
        <Choice onPress={() => void look(query)}>
          <Text>Buscar</Text>
        </Choice>
      </View>
      {found === 'busy' && <Busy />}
      {found === 'failed' && (
        <Failed>Não deu para buscar. Tente de novo.</Failed>
      )}
      {films?.length === 0 && (
        <Text className="text-body-m text-fg-2">Nenhum filme encontrado.</Text>
      )}
      {films
        ?.filter((film) => !picked.includes(film.id))
        .slice(0, 10)
        .map((film) => (
          <ListRow
            key={film.id}
            title={titled(film.title, film.year ?? null)}
            onPress={() =>
              void add(film.id).then((done) => {
                if (!done) return
                setQuery('')
                setFound(undefined)
              })
            }
          />
        ))}
    </>
  )
}
