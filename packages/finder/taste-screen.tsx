import { BackLink, ListRow, PageTitle, SectionTitle } from './page-parts'
import { SearchField } from './search-field'
import { StarScale } from './star-scale'
import { starsLabel } from './stars'
import { Tabs, TabsList, TabsTrigger } from './ui/tabs'
import { Text as Words } from './ui/text'
import { useEffect, useState } from 'react'
import { BackHandler, Platform, Text, View } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import type { finderClient, TasteChange, TasteItem } from './client'

type Title = { target: string; title: string }
type Change = { target: string; action: TasteChange }
const tabs = ['Favoritos', 'Vetos', 'Notas'] as const
function details(item: TasteItem) {
  return [
    item.favorite && 'Favorito',
    item.veto
      ? 'Veto · ' + item.veto
      : item.vetoOnly && 'Grupo disponível para vetar',
    item.rating != null &&
      (item.derived ? 'Nota calculada pelos episódios' : 'Sua nota') +
        ' · ' +
        starsLabel(item.rating),
  ]
    .filter(Boolean)
    .join('  ·  ')
}

export function TasteScreen({
  person,
  name,
  client,
  back,
  television = Platform.isTV,
}: {
  person: string
  name: string
  client: Pick<ReturnType<typeof finderClient>, 'taste' | 'search'>
  back: () => void
  television?: boolean
}) {
  const [items, setItems] = useState<TasteItem[]>()
  const [selected, select] = useState<Title>()
  const [tab, setTab] = useState<(typeof tabs)[number]>('Favoritos')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Title[]>()
  const [busy, setBusy] = useState(true)
  const [retry, setRetry] = useState<{ change?: Change; query?: string }>()
  const [notice, setNotice] = useState('')
  const [limit, setLimit] = useState(20)
  useEffect(() => {
    let active = true
    void client
      .taste(person)
      .then(
        (data) => {
          if (active) setItems(data)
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
  }, [client, person])
  useEffect(() => {
    if (!selected) return
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!busy) {
        select(undefined)
        setNotice('')
        setRetry(undefined)
      }
      return true
    })
    return () => listener.remove()
  }, [selected, busy])
  async function run(request: { change?: Change; query?: string }) {
    if (busy) return
    setBusy(true)
    setRetry(undefined)
    setNotice('')
    try {
      if (request.query) {
        const films = await client.search(person, request.query)
        setResults(films.map((f) => ({ target: f.id, title: f.title })))
      } else {
        const data = await client.taste(person, request.change)
        setItems(data)
        if (request.change) {
          const { target, action } = request.change
          if (
            action === 'unveto' &&
            !data.some((item) => item.target === target)
          )
            select(undefined)
          setNotice('Alteração salva para ' + name + '.')
        }
      }
    } catch {
      setRetry(request)
    }
    setBusy(false)
  }
  const current = items?.find((i) => i.target === selected?.target)
  function button(text: string, press: () => void) {
    return (
      <Choice
        key={text}
        onPress={() => {
          if (!busy) press()
        }}
      >
        <Text className={label}>{text}</Text>
      </Choice>
    )
  }
  function apply(action: TasteChange) {
    if (selected) void run({ change: { target: selected.target, action } })
  }
  function change(text: string, action: TasteChange) {
    return button(text, () => apply(action))
  }
  function search(text = query) {
    if (text.trim()) void run({ query: text.trim() })
  }
  const rows =
    results ??
    items?.filter((i) =>
      tab === 'Favoritos'
        ? i.favorite
        : tab === 'Vetos'
          ? i.veto || i.vetoOnly
          : i.rating != null,
    ) ??
    []
  return (
    <View className="gap-4">
      {/* Keyed: the TV's focus lands on it as each page opens. */}
      <BackLink
        key={selected?.target}
        label={selected ? 'Meu gosto' : 'Você'}
        preferred
        onPress={() => {
          if (busy) return
          if (!selected) return back()
          select(undefined)
          setNotice('')
          setRetry(undefined)
        }}
      />
      <PageTitle>Meu gosto · {name}</PageTitle>
      {busy && <Text className={body}>Aguarde…</Text>}
      {retry && (
        <>
          <Text className={body}>
            Não foi possível confirmar. Confira sua conexão e o acesso de {name}
            .
          </Text>
          {button('Tentar novamente', () => void run(retry))}
        </>
      )}
      {!!notice && <Text className={body}>{notice}</Text>}
      {items &&
        (selected ? (
          <View className="gap-3">
            <SectionTitle>{selected.title}</SectionTitle>
            <Text className={body}>
              {current ? details(current) : 'Sem Favorito, Veto ou Nota.'}
            </Text>
            {current?.vetoOnly ? (
              current.veto ? (
                change('Tirar Veto', 'unveto')
              ) : (
                change('Vetar este grupo', 'veto')
              )
            ) : (
              <>
                {current?.favorite ? (
                  change('Tirar dos Favoritos', 'unfavorite')
                ) : items.filter((i) => i.favorite).length >= 4 ? (
                  <Text className={body}>
                    Tire um dos quatro Favoritos para adicionar outro.
                  </Text>
                ) : (
                  change('Adicionar aos Favoritos', 'favorite')
                )}
                {current?.veto
                  ? change('Tirar Veto', 'unveto')
                  : change('Nunca mais', 'veto')}
                <StarScale rating={current?.rating} choose={apply} />
                {current?.editable && change('Tirar nota', 'clear')}
              </>
            )}
          </View>
        ) : (
          <>
            <View className="flex-row items-center gap-3">
              <View className="flex-1">
                <SearchField
                  television={television}
                  field={{
                    label: 'Filme ou série',
                    placeholder: 'Filme ou série',
                    value: query,
                    change: setQuery,
                    search,
                  }}
                />
              </View>
              {button('Buscar', search)}
            </View>
            {/* Her search is in no tab: none is open while it shows. */}
            <Tabs
              value={results ? '' : tab}
              onValueChange={(value) => {
                const next = tabs.find((t) => t === value)
                if (busy || !next) return
                setResults(undefined)
                setLimit(20)
                setTab(next)
                setRetry(undefined)
              }}
            >
              <TabsList>
                {tabs.map((t) => (
                  <TabsTrigger key={t} value={t}>
                    <Words>{t}</Words>
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            {!rows.length && (
              <Text className={body}>
                {results
                  ? 'Nenhum título encontrado.'
                  : 'Nenhum item em ' + tab + '. Busque um filme ou série.'}
              </Text>
            )}
            {rows.slice(0, limit).map((row) => (
              <ListRow
                key={row.target}
                title={row.title}
                detail={'favorite' in row ? details(row as TasteItem) : null}
                onPress={() => {
                  if (!busy) {
                    setNotice('')
                    select(row)
                    setRetry(undefined)
                  }
                }}
              />
            ))}
            {rows.length > limit &&
              button('Ver mais', () => setLimit(limit + 20))}
          </>
        ))}
    </View>
  )
}
