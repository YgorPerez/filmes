import { useState } from 'react'
import { titleWord } from '@filmes/engine/title-word'
import { Share, Text, View } from 'react-native'
import { Choice, label, primaryLabel } from './access'
import { body } from './cinema'
import { listSaveBody, moveItem } from './personal'
import { Busy, Cover, Failed, Field, card, titled } from './social-parts'
import type { ListView, ListItemView } from './social-views'

type Match = {
  id: string
  title: string
  year?: number | null
  kind?: 'film' | 'show'
  anime?: true
}
export type Search = (query: string) => Promise<readonly Match[]>

function FoundFilm({
  match: { id, title, year = null, kind, anime },
  add,
}: {
  match: Match
  add: (item: ListItemView) => void
}) {
  return (
    <Choice
      onPress={() => add({ film: id, title, year, kind, anime, note: null })}
    >
      <Text className={label}>
        Adicionar {titled({ title, year })}
        {(kind === 'show' || anime) && ` · ${titleWord({ kind, anime })}`}
      </Text>
    </Choice>
  )
}

export function AddFilm({
  title = 'Título para a Lista',
  search,
  add,
  items,
}: {
  title?: string
  search: Search
  add: (item: ListItemView) => void
  items: readonly { film: string }[]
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
      setResults(films.filter((f) => !items.some((item) => item.film === f.id)))
    } catch {
      setResults('failed')
    }
  }
  return (
    <>
      <Field title={title} value={query} change={setQuery} limit={64} />
      {results === 'busy' ? (
        <Busy />
      ) : (
        <Choice onPress={() => void find()}>
          <Text className={label}>Buscar título</Text>
        </Choice>
      )}
      {results === 'failed' && (
        <Failed>Não foi possível buscar. Tente de novo.</Failed>
      )}
      {results?.length === 0 && (
        <Text className={body}>Nenhum título novo encontrado.</Text>
      )}
      {Array.isArray(results) &&
        results.map((match) => (
          <FoundFilm
            key={match.id}
            match={match}
            add={(item) => {
              add(item)
              setResults(null)
              setQuery('')
            }}
          />
        ))}
    </>
  )
}

type Draft = ListView['list']

/** Who sees it, whether it is numbered, and the link while it is public. */
function Sharing({
  list,
  draft: { visibility, ranked },
  change,
  url,
  tv,
  failed,
}: {
  /** As saved: a link opens only what the site has as public. */
  list: Draft
  draft: Draft
  change: (update: Partial<Draft>) => void
  url: string
  tv: boolean
  failed: () => void
}) {
  const open = visibility === 'public'
  return (
    <>
      <View className="flex-row flex-wrap gap-2">
        <Choice
          selected={open}
          onPress={() => change({ visibility: open ? 'private' : 'public' })}
        >
          <Text className={label}>
            {open
              ? 'Pública · tornar privada'
              : 'Privada · compartilhar no Perfil'}
          </Text>
        </Choice>
        <Choice selected={ranked} onPress={() => change({ ranked: !ranked })}>
          <Text className={label}>{ranked ? '✓ ' : ''}Numerada</Text>
        </Choice>
      </View>
      {list.visibility === 'public' &&
        open &&
        !list.hidden &&
        (tv ? (
          <Text className={body}>{url}</Text>
        ) : (
          <Choice
            onPress={() => void Share.share({ message: url }).catch(failed)}
          >
            <Text className={label}>Compartilhar link</Text>
          </Choice>
        ))}
    </>
  )
}

/** A film of the Lista: its place, what she says of it, and out. */
function FilmRow({
  draft: { items, ranked },
  index,
  poster,
  change,
}: {
  draft: Draft
  index: number
  poster: string | null | undefined
  change: (update: Partial<Draft>) => void
}) {
  const item = items[index]!
  const step = (words: string, next: Draft['items']) => (
    <Choice quiet onPress={() => change({ items: next })}>
      <Text className={label}>{words}</Text>
    </Choice>
  )
  return (
    <View className={card}>
      <Cover film={item.film} title={item.title} poster={poster} />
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
          {index > 0 && step('Subir', moveItem(items, index, -1))}
          {index < items.length - 1 &&
            step('Descer', moveItem(items, index, 1))}
          {step(
            'Tirar',
            items.filter((row) => row !== item),
          )}
        </View>
      </View>
    </View>
  )
}

/** Her Lista as she changes it, and what became of the last Salvar. */
function useDraft(
  list: Draft,
  save: (list: ReturnType<typeof listSaveBody>) => Promise<void>,
) {
  const [draft, setDraft] = useState(list)
  const [state, setState] = useState<'idle' | 'busy' | 'failed' | 'saved'>(
    'idle',
  )
  return {
    draft,
    state,
    failed: () => setState('failed'),
    change: (update: Partial<Draft>) => {
      setDraft({ ...draft, ...update })
      setState('idle')
    },
    submit: async () => {
      setState('busy')
      try {
        await save(listSaveBody(draft))
        setState('saved')
      } catch {
        setState('failed')
      }
    },
  }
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
  const { list, covers, name } = view
  const url = `${origin}/u/${encodeURIComponent(list.owner)}/lista/${encodeURIComponent(list.id)}`
  const { draft, state, change, submit, failed } = useDraft(list, save)
  if (state === 'busy') return <Busy />
  const { items } = draft
  // A long Lista saves from both ends; only the last one is the velvet.
  const saveButton = (primary: boolean) => (
    <Choice primary={primary} onPress={() => void submit()}>
      <Text className={primary ? primaryLabel : label}>Salvar Lista</Text>
    </Choice>
  )
  return (
    <View className="gap-3">
      {/* A device many share says whose. */}
      {tv && <Text className={body}>Editando como {name}</Text>}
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
      <Sharing {...{ list, draft, change, url, tv, failed }} />
      {saveButton(items.length === 0)}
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
        <Text className={body}>Esta Lista ainda não tem títulos.</Text>
      )}
      {items.map((item, index) => (
        <FilmRow
          key={item.film}
          {...{ draft, index, change }}
          poster={covers[item.film]}
        />
      ))}
      {items.length > 0 && saveButton(true)}
    </View>
  )
}
