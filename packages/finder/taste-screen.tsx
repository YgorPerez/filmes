import { useEffect, useState } from 'react'
import { BackHandler, Text, TextInput, View } from 'react-native'
import { Choice, label } from './access'
import { heading, body } from './cinema'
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
        item.rating.toLocaleString('pt-BR') +
        '/10',
  ]
    .filter(Boolean)
    .join('  ·  ')
}

export function TasteScreen({
  person,
  name,
  client,
  back,
}: {
  person: string
  name: string
  client: Pick<ReturnType<typeof finderClient>, 'taste' | 'search'>
  back: () => void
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
  function button(text: string, press: () => void, active = false) {
    return (
      <Choice
        preferred={text === 'Voltar'}
        key={text}
        selected={active}
        onPress={() => {
          if (!busy) press()
        }}
      >
        <Text className={label}>{text}</Text>
      </Choice>
    )
  }
  function change(text: string, action: TasteChange) {
    return button(
      text,
      () => {
        if (selected) void run({ change: { target: selected.target, action } })
      },
      action === current?.rating,
    )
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
      <Text className={heading}>Meu gosto · {name}</Text>
      {button('Voltar', () => {
        if (!selected) return back()
        select(undefined)
        setNotice('')
        setRetry(undefined)
      })}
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
            <Text className={heading}>{selected.title}</Text>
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
                <Text className={label}>Dar nota de 1 a 10</Text>
                <View className="flex-row flex-wrap gap-2">
                  {Array.from({ length: 10 }, (_, i) =>
                    change(String(i + 1), i + 1),
                  )}
                </View>
                {current?.editable && change('Tirar nota', 'clear')}
              </>
            )}
          </View>
        ) : (
          <>
            <TextInput
              className="rounded-md bg-surface p-4 text-body-l text-fg"
              accessibilityLabel="Filme ou série"
              placeholder="Filme ou série"
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={() => {
                if (query.trim()) void run({ query: query.trim() })
              }}
            />
            {button('Buscar', () => {
              if (query.trim()) void run({ query: query.trim() })
            })}
            <View className="flex-row flex-wrap gap-2">
              {tabs.map((t) =>
                button(
                  t,
                  () => {
                    setResults(undefined)
                    setLimit(20)
                    setTab(t)
                    setRetry(undefined)
                  },
                  !results && tab === t,
                ),
              )}
            </View>
            {!rows.length && (
              <Text className={body}>
                {results
                  ? 'Nenhum título encontrado.'
                  : 'Nenhum item em ' + tab + '. Busque um filme ou série.'}
              </Text>
            )}
            {rows.slice(0, limit).map((row) => (
              <Choice
                key={row.target}
                onPress={() => {
                  if (!busy) {
                    setNotice('')
                    select(row)
                    setRetry(undefined)
                  }
                }}
              >
                <Text className={label}>{row.title}</Text>
                {'favorite' in row && (
                  <Text className={body}>{details(row as TasteItem)}</Text>
                )}
              </Choice>
            ))}
            {rows.length > limit &&
              button('Ver mais', () => setLimit(limit + 20))}
          </>
        ))}
    </View>
  )
}
