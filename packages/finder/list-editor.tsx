import { useState } from 'react'
import { Share, Text, View } from 'react-native'
import { Choice, label, primaryLabel } from './access'
import { body } from './cinema'
import { listSaveBody, moveItem } from './personal'
import { Busy, Cover, Failed, Field, card, titled } from './social-parts'
import type { ListView, ListItemView } from './social-views'

type Match = { id: string; title: string; year?: number | null; kind?: string }
type Search = (query: string) => Promise<readonly Match[]>

export function CreateList({
  actor,
  create,
}: {
  actor: string
  create: (title: string) => Promise<void>
}) {
  const [title, setTitle] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  async function submit() {
    if (!title?.trim() || state === 'busy') return
    setState('busy')
    try {
      await create(title.trim())
      setState('idle')
      setTitle(null)
    } catch {
      setState('failed')
    }
  }
  return (
    <View className="gap-2">
      {title === null ? (
        <Choice primary onPress={() => setTitle('')}>
          <Text className={primaryLabel}>Nova Lista</Text>
        </Choice>
      ) : (
        <>
          <Text className={body}>Criando como {actor}</Text>
          <Field title="Título" value={title} change={setTitle} limit={100} />
          {state === 'busy' ? (
            <Busy />
          ) : (
            <Choice primary onPress={() => void submit()}>
              <Text className={primaryLabel}>Criar Lista privada</Text>
            </Choice>
          )}
          {state === 'failed' && (
            <Failed>Não foi possível criar a Lista. Tente de novo.</Failed>
          )}
        </>
      )}
    </View>
  )
}

function AddFilm({
  search,
  add,
  items,
}: {
  search: Search
  add: (item: ListItemView) => void
  items: readonly ListItemView[]
}) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<
    readonly Match[] | 'busy' | 'failed' | null
  >(null)
  async function find() {
    if (!query.trim()) return
    setResults('busy')
    try {
      const films = await search(query.trim())
      setResults(
        films.filter(
          (f) => f.kind !== 'show' && !items.some((item) => item.film === f.id),
        ),
      )
    } catch {
      setResults('failed')
    }
  }
  return (
    <>
      <Field
        title="Filme para a Lista"
        value={query}
        change={setQuery}
        limit={64}
      />
      {results === 'busy' ? (
        <Busy />
      ) : (
        <Choice onPress={() => void find()}>
          <Text className={label}>Buscar filme</Text>
        </Choice>
      )}
      {results === 'failed' && (
        <Failed>Não foi possível buscar. Tente de novo.</Failed>
      )}
      {results?.length === 0 && (
        <Text className={body}>Nenhum filme novo encontrado.</Text>
      )}
      {Array.isArray(results) &&
        results.map(({ id, title, year }) => (
          <Choice
            key={id}
            onPress={() => {
              add({ film: id, title, year: year ?? null, note: null })
              setResults(null)
              setQuery('')
            }}
          >
            <Text className={label}>
              Adicionar {titled({ title, year: year ?? null })}
            </Text>
          </Choice>
        ))}
    </>
  )
}

export function ListEditor({
  view,
  search,
  save,
  origin,
  tv = false,
}: {
  origin: string
  tv?: boolean
  view: ListView
  search: Search
  save: (list: ReturnType<typeof listSaveBody>) => Promise<void>
}) {
  const url =
    origin +
    '/u/' +
    encodeURIComponent(view.list.owner) +
    '/lista/' +
    encodeURIComponent(view.list.id)
  const [draft, setDraft] = useState(view.list)
  const [state, setState] = useState<'idle' | 'busy' | 'failed' | 'saved'>(
    'idle',
  )
  const { items, visibility, ranked } = draft
  function change(update: Partial<typeof draft>) {
    setDraft({ ...draft, ...update })
    setState('idle')
  }
  async function submit() {
    setState('busy')
    try {
      await save(listSaveBody(draft))
      setState('saved')
    } catch {
      setState('failed')
    }
  }
  if (state === 'busy') return <Busy />
  const submitButton = (
    <Choice primary onPress={() => void submit()}>
      <Text className={primaryLabel}>Salvar Lista</Text>
    </Choice>
  )
  return (
    <View className="gap-3">
      <Text className={body}>Editando como {view.name}</Text>
      <Field
        title="Título"
        value={draft.title}
        change={(title) => change({ title })}
        limit={100}
      />
      <Field
        title="Descrição"
        value={draft.description ?? ''}
        change={(description) => change({ description: description || null })}
        limit={1000}
        multiline
      />
      <View className="flex-row flex-wrap gap-2">
        <Choice
          selected={visibility === 'public'}
          onPress={() =>
            change({
              visibility: visibility === 'public' ? 'private' : 'public',
            })
          }
        >
          <Text className={label}>
            {visibility === 'public'
              ? 'Pública · tornar privada'
              : 'Privada · compartilhar no Perfil'}
          </Text>
        </Choice>
        <Choice selected={ranked} onPress={() => change({ ranked: !ranked })}>
          <Text className={label}>{ranked ? '✓ ' : ''}Numerada</Text>
        </Choice>
      </View>
      {view.list.visibility === 'public' &&
        visibility === 'public' &&
        !view.list.hidden &&
        (tv ? (
          <Text className={body}>{url}</Text>
        ) : (
          <Choice
            onPress={() =>
              void Share.share({ message: url }).catch(() => setState('failed'))
            }
          >
            <Text className={label}>Compartilhar link</Text>
          </Choice>
        ))}
      {submitButton}
      {state === 'saved' && <Text className={body}>Lista salva.</Text>}
      {state === 'failed' && (
        <Failed>
          Não foi possível confirmar a alteração. Confira a Lista antes de
          tentar de novo.
        </Failed>
      )}
      <AddFilm
        search={search}
        items={items}
        add={(item) => change({ items: [...items, item] })}
      />
      {items.length === 0 && (
        <Text className={body}>Esta Lista ainda não tem filmes.</Text>
      )}
      {items.map((item, index) => (
        <View key={item.film} className={card}>
          <Cover
            film={item.film}
            title={item.title}
            poster={view.covers[item.film]}
          />
          <View className="flex-1 gap-2">
            <Text className={label}>
              {ranked ? index + 1 + '. ' : ''}
              {titled(item)}
            </Text>
            <Field
              title={'Comentário sobre ' + item.title}
              value={item.note ?? ''}
              limit={500}
              multiline
              change={(note) =>
                change({
                  items: items.map((row) =>
                    row === item ? { ...item, note: note || null } : row,
                  ),
                })
              }
            />
            <View className="flex-row flex-wrap gap-2">
              {index > 0 && (
                <Choice
                  quiet
                  onPress={() => change({ items: moveItem(items, index, -1) })}
                >
                  <Text className={label}>Subir</Text>
                </Choice>
              )}
              {index < items.length - 1 && (
                <Choice
                  quiet
                  onPress={() => change({ items: moveItem(items, index, 1) })}
                >
                  <Text className={label}>Descer</Text>
                </Choice>
              )}
              <Choice
                quiet
                onPress={() =>
                  change({ items: items.filter((row) => row !== item) })
                }
              >
                <Text className={label}>Tirar</Text>
              </Choice>
            </View>
          </View>
        </View>
      ))}
      {items.length > 0 && submitButton}
    </View>
  )
}
