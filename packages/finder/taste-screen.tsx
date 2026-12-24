// Meu gosto on the phone and the TV (#2985, map #2937 D33), in the site's order: what she likes, her Vetos, what she
// said and whom she agrees with, on one page. Her Notas and a new Veto have a page each, with the search; a title opens
// with its Nota, its Veto and whether it is a Favorito.
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { BackHandler, Platform, View } from 'react-native'
import { NotOpened } from './not-opened'
import { Choice } from './access'
import { Artwork } from './cinema'
import type { finderClient, TasteChange, TasteItem, TasteView } from './client'
import {
  BackLink,
  ListRow,
  PageTitle,
  ReadingRow,
  RowGroup,
  SectionTitle,
} from './page-parts'
import { SearchField } from './search-field'
import { Busy, Failed } from './social-parts'
import { StarScale } from './star-scale'
import { TASTE_GROUPS, TASTE_WORDS } from './taste-words'
import { Text } from './ui/text'

type Client = Pick<ReturnType<typeof finderClient>, 'tasteView' | 'search'>
type Title = { target: string; title: string; poster?: string | null }
type Change = { target: string; action: TasteChange }
type Request = { change?: Change; query?: string }
/** Meu gosto, or a page it opens. */
type Page = 'taste' | 'veto' | 'ratings'

const PAGE_TITLES: Record<Page, string> = {
  taste: TASTE_WORDS.title,
  veto: TASTE_WORDS.vetoes.add,
  ratings: TASTE_WORDS.ratings,
}

const muted = 'text-body-m text-fg-2'

/** What a title says beside its Nota, which the stars draw. */
function details(item: TasteItem) {
  return [
    item.favorite && 'Favorito',
    item.veto && 'Veto · ' + item.veto,
    item.derived && 'Nota calculada pelos episódios',
  ]
    .filter(Boolean)
    .join(' · ')
}

type Posters = TasteView['posters']

/** A title as a row, with its poster; a group of them has none. */
function TitleRow({
  title,
  item,
  posters = {},
  detail,
  onPress,
}: {
  title: Title
  /** What she said of it. */
  item?: TasteItem
  posters?: Posters
  detail?: string
  onPress: () => void
}) {
  const { target } = title
  return (
    <ListRow
      title={title.title}
      detail={detail}
      rating={item?.rating}
      leading={
        target.startsWith('tt') && (
          <View className="w-12">
            <Artwork
              film={{
                id: target,
                title: title.title,
                poster: title.poster ?? posters[target] ?? null,
              }}
              lettering="small"
            />
          </View>
        )
      }
      onPress={onPress}
    />
  )
}

/** Her taste, the search, and the last thing that did not go through, to try again. */
function useTaste(client: Client, person: string, name: string) {
  const [view, setView] = useState<TasteView>()
  const [results, setResults] = useState<Title[]>()
  const [busy, setBusy] = useState(true)
  const [retry, setRetry] = useState<Request>()
  const [notice, setNotice] = useState('')
  // What a change answers with has no more than the titles.
  const keep = useCallback(
    (next: TasteView) => setView((last) => ({ ...last, ...next })),
    [],
  )
  useEffect(() => {
    let active = true
    void client
      .tasteView(person)
      .then(
        (next) => {
          if (active) keep(next)
        },
        () => {
          if (active) setRetry({})
        },
      )
      .finally(() => {
        if (active) setBusy(false)
      })
    return () => {
      active = false
    }
  }, [client, person, keep])
  async function run(request: Request) {
    if (busy) return
    setBusy(true)
    setRetry(undefined)
    setNotice('')
    try {
      if (request.query) {
        const films = await client.search(person, request.query)
        setResults(
          films.map((f) => ({
            target: f.id,
            title: f.title,
            poster: f.poster,
          })),
        )
      } else {
        keep(await client.tasteView(person, request.change))
        if (request.change) setNotice('Alteração salva para ' + name + '.')
      }
    } catch {
      setRetry(request)
    }
    setBusy(false)
  }
  /** Her taste again, for a page that did not open. */
  const again = () => void run({})
  /** Another page: what was said of the last one goes. */
  function clear() {
    setNotice('')
    setRetry(undefined)
  }
  return {
    view,
    results,
    busy,
    retry,
    notice,
    run,
    again,
    clear,
    forget: () => setResults(undefined),
  }
}

type Taste = ReturnType<typeof useTaste>

export function TasteScreen({
  person,
  name,
  client,
  back,
  bring,
  television = Platform.isTV,
}: {
  person: string
  name: string
  client: Client
  back: () => void
  /** Opens Importar, for this same profile. */
  bring: () => void
  television?: boolean
}) {
  const taste = useTaste(client, person, name)
  const { view, busy, retry, notice } = taste
  const [page, setPage] = useState<Page>('taste')
  const [selected, select] = useState<Title>()
  function open(next: Page, title?: Title) {
    if (busy) return
    taste.clear()
    if (next !== page) taste.forget()
    setPage(next)
    select(title)
  }
  const inside = selected !== undefined || page !== 'taste'
  // A title goes back to the page that opened it, and that one to Meu gosto.
  const leave = () => open(selected ? page : 'taste')
  useEffect(() => {
    if (!inside) return
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      leave()
      return true
    })
    return () => listener.remove()
  })
  const from = selected ? PAGE_TITLES[page] : TASTE_WORDS.title
  if (retry && !view) return <NotOpened again={taste.again} />
  return (
    <View className="gap-6">
      <View className="gap-4">
        {/* Keyed: the TV's focus lands on it as each page opens. */}
        <BackLink
          key={page + (selected?.target ?? '')}
          label={inside ? from : 'Você'}
          onPress={inside ? leave : () => !busy && back()}
        />
        <View className="gap-1">
          <PageTitle>{selected?.title ?? PAGE_TITLES[page]}</PageTitle>
          <Text className={muted}>{name}</Text>
        </View>
      </View>
      {busy && <Busy />}
      {retry && (
        <View className="items-start gap-3">
          <Failed>
            {retry.query
              ? 'Não deu para buscar.'
              : `Não deu para confirmar. Confira sua conexão e o acesso de ${name}.`}
          </Failed>
          {!retry.query && (
            <Choice onPress={() => void taste.run(retry)}>
              <Text>Tentar de novo</Text>
            </Choice>
          )}
        </View>
      )}
      {!!notice && <Text className={muted}>{notice}</Text>}
      {view &&
        (selected ? (
          <TitlePart
            title={selected}
            items={view.items}
            act={(action) =>
              void taste.run({ change: { target: selected.target, action } })
            }
          />
        ) : page === 'taste' ? (
          <Overview
            view={view}
            television={television}
            bring={() => !busy && bring()}
            open={open}
          />
        ) : (
          <Titles
            key={page}
            page={page}
            taste={taste}
            items={view.items}
            television={television}
            open={(title) => open(page, title)}
          />
        ))}
    </View>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-3">
      <SectionTitle>{title}</SectionTitle>
      {children}
    </View>
  )
}

/** Meu gosto itself. */
function Overview({
  view,
  television,
  bring,
  open,
}: {
  view: TasteView
  television: boolean
  bring: () => void
  open: (page: Page, title?: Title) => void
}) {
  const { items, said = [], compatibility = [] } = view
  const vetoes = items.filter((item) => item.veto)
  const rated = items.filter((item) => item.rating != null).length
  const { vetoes: words, compatibility: pair } = TASTE_WORDS
  return (
    <>
      <Part title={TASTE_WORDS.likes.title}>
        <Likes likes={view.likes} television={television} />
        <View className="flex-row flex-wrap gap-2">
          <Choice onPress={() => open('ratings')}>
            <Text>Dar notas</Text>
          </Choice>
          <Choice onPress={bring}>
            <Text>Importar</Text>
          </Choice>
        </View>
      </Part>
      <Part title={words.title}>
        {vetoes.length === 0 && <Text className={muted}>{words.empty}</Text>}
        <RowGroup>
          {vetoes.map((item) => (
            <TitleRow
              key={item.target}
              title={item}
              posters={view.posters}
              detail={item.veto}
              onPress={() => open('taste', item)}
            />
          ))}
          <ListRow title={words.add} onPress={() => open('veto')} />
        </RowGroup>
      </Part>
      {said.length > 0 && (
        <Part title={TASTE_WORDS.said}>
          <Lines
            television={television}
            lines={said.map(({ text, about }) => ({
              title: text,
              detail: about,
            }))}
          />
        </Part>
      )}
      {compatibility.length > 0 && (
        <Part title={pair.title}>
          <Lines
            television={television}
            lines={compatibility.map(({ name, shared, agreement }) => ({
              title: name,
              detail: pair.shared(shared),
              aside: pair.agreement(agreement),
            }))}
          />
        </Part>
      )}
      <RowGroup>
        <ListRow
          title={TASTE_WORDS.ratings}
          aside={String(rated)}
          onPress={() => open('ratings')}
        />
      </RowGroup>
    </>
  )
}

/** A line for each kind of thing she likes, as the site's rows. */
function Likes({
  likes,
  television,
}: {
  likes: TasteView['likes']
  television: boolean
}) {
  const { groups, empty } = TASTE_WORDS.likes
  if (!likes)
    return (
      <Text className={muted}>
        Faltam Notas para dizer do que você mais gosta.
      </Text>
    )
  const shown = TASTE_GROUPS.filter((group) => likes[group].length > 0)
  if (shown.length === 0) return <Text className={muted}>{empty}</Text>
  return (
    <Lines
      television={television}
      lines={shown.map((group) => ({
        title: groups[group],
        detail: likes[group].join(', '),
      }))}
    />
  )
}

type Line = { title: string; detail?: string; aside?: string }

/** Up to this many lines show before "Ver todos". */
const LINES_OPEN = 5

/** Lines to read, which open nothing. */
function Lines({ lines, television }: { lines: Line[]; television: boolean }) {
  const [all, setAll] = useState(false)
  const shown = all ? lines : lines.slice(0, LINES_OPEN)
  return (
    <View>
      {shown.map(({ title, detail, aside }, index) => (
        <View key={index} className={index > 0 ? 'border-t border-line' : ''}>
          {/* The ring's 3px go back to the margin. */}
          <ReadingRow television={television} className="mx-[-3px] py-2">
            <View className="flex-row items-center gap-3">
              <View className="flex-1 gap-0.5">
                <Text>{title}</Text>
                {!!detail && <Text className={muted}>{detail}</Text>}
              </View>
              {!!aside && <Text className={muted}>{aside}</Text>}
            </View>
          </ReadingRow>
        </View>
      ))}
      {!all && lines.length > LINES_OPEN && (
        <View className="items-start pt-2">
          <Choice onPress={() => setAll(true)}>
            <Text>Ver todos ({lines.length})</Text>
          </Choice>
        </View>
      )}
    </View>
  )
}

/** The titles of a page, over which the search finds another: her Notas, or the groups a Veto can hold. */
function Titles({
  page,
  taste,
  items,
  television,
  open,
}: {
  page: Exclude<Page, 'taste'>
  taste: Taste
  items: readonly TasteItem[]
  television: boolean
  open: (title: Title) => void
}) {
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(20)
  const { results } = taste
  const own = items.filter((item) =>
    page === 'ratings' ? item.rating != null : item.vetoOnly && !item.veto,
  )
  const rows: readonly (Title | TasteItem)[] = results ?? own
  function search(text = query) {
    if (text.trim()) void taste.run({ query: text.trim() })
  }
  return (
    <>
      <View className="flex-row items-center gap-3">
        <View className="flex-1">
          <SearchField
            television={television}
            field={{
              label: 'Filme, série ou anime',
              placeholder: 'Filme, série ou anime',
              value: query,
              change: setQuery,
              search,
            }}
          />
        </View>
        <Choice onPress={() => search()}>
          <Text>Buscar</Text>
        </Choice>
      </View>
      {rows.length === 0 && (
        <Text className={muted}>
          {results
            ? 'Nenhum título encontrado.'
            : 'Busque um filme, série ou anime.'}
        </Text>
      )}
      {rows.length > 0 && (
        <RowGroup>
          {rows.slice(0, limit).map((row) => (
            <TitleRow
              key={row.target}
              title={row}
              {...('favorite' in row && { item: row, detail: details(row) })}
              posters={taste.view?.posters}
              onPress={() => open(row)}
            />
          ))}
        </RowGroup>
      )}
      {rows.length > limit && (
        <Choice onPress={() => setLimit(limit + 20)}>
          <Text>Ver mais</Text>
        </Choice>
      )}
    </>
  )
}

/** One title, or a group of them, with what she can say of it. */
function TitlePart({
  title,
  items,
  act,
}: {
  title: Title
  items: readonly TasteItem[]
  act: (action: TasteChange) => void
}) {
  const current = items.find((item) => item.target === title.target)
  const favorites = items.filter((item) => item.favorite).length
  const said = current && details(current)
  const change = (text: string, action: TasteChange) => (
    <Choice key={text} onPress={() => act(action)}>
      <Text>{text}</Text>
    </Choice>
  )
  // Her Veto of a name, just taken away: only the site finds the name again.
  if (!current && !title.target.startsWith('tt')) return null
  if (current?.vetoOnly)
    return (
      <View className="items-start gap-3">
        {!!current.veto && <Text className={muted}>{details(current)}</Text>}
        {current.veto
          ? change('Tirar Veto', 'unveto')
          : change('Vetar este grupo', 'veto')}
      </View>
    )
  return (
    <View className="items-start gap-3">
      {!!said && <Text className={muted}>{said}</Text>}
      {/* The whole width: narrower, its first star leaves the margin. */}
      <View className="self-stretch">
        <StarScale rating={current?.rating} choose={act} />
      </View>
      {current?.editable && change('Tirar nota', 'clear')}
      {current?.veto
        ? change('Tirar Veto', 'unveto')
        : change('Nunca mais', 'veto')}
      {current?.favorite ? (
        change('Tirar dos Favoritos', 'unfavorite')
      ) : favorites >= 4 ? (
        <Text className={muted}>
          Tire um dos quatro Favoritos para adicionar outro.
        </Text>
      ) : (
        change('Adicionar aos Favoritos', 'favorite')
      )}
    </View>
  )
}
