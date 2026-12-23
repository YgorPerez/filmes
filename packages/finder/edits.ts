import { starsLabel } from './stars.ts'
import type { ListJsonView } from './social-views'

type WatchFields = {
  title?: string
  day?: string
  thought?: string
  rewatch?: string
  onlyMe?: string
  spoiler?: string
  unknownDay?: string
}
export type FilmInput = WatchFields &
  (
    | { gallery?: never; action: 'nota'; rating: string }
    | {
        gallery?: never
        action: 'registrar' | 'vez' | 'nao-vi' | 'quero-ver' | 'tirar-da-lista'
        rating?: string
      }
    | {
        gallery: 'list'
        action: 'quero-ver' | 'tirar-da-lista'
        rating?: never
      }
    | { gallery: 'seen'; action: 'registrar'; rating: string }
    | { gallery: 'seen'; action: 'desfazer'; undo: string; rating?: never }
  )
export function personalAction(input: {
  action?: string
  rating?: string
}): input is Extract<FilmInput, { gallery?: never }> {
  switch (input.action) {
    case 'nota':
      return !!input.rating
    case 'registrar':
    case 'vez':
    case 'nao-vi':
    case 'quero-ver':
    case 'tirar-da-lista':
      return true
    default:
      return false
  }
}

export type Edit = {
  id: string
  person: string
  version: string
  conflict?: string
  current?: string
  operation?: 'create' | 'delete'
} & (
  | { film: string; input: FilmInput }
  | {
      list: Pick<
        ListJsonView,
        'id' | 'title' | 'description' | 'ranked' | 'visibility'
      > & {
        items: readonly { film: string; note: string | null }[]
        query?: string
      }
    }
)
export type Answer = {
  current?: string
  listId?: string
  gallery?:
    | {
        mark: number | 'seen' | null
        undo: readonly (`seen:${string}` | `stated:${string}`)[]
      }
    | { watchlist: string | null }
  to?: string
  conflict?: string
  locked?: boolean
  pending?: boolean
}
const labels: Record<string, string> = {
  desfazer: 'Desfazer',
  registrar: 'Já vi',
  'nao-vi': 'Não vi',
  'quero-ver': 'Quero ver',
  'tirar-da-lista': 'Tirar da lista',
  vez: 'Editar assistida',
}
export function editLabel(row: Edit) {
  if ('list' in row)
    return (
      (row.operation === 'delete'
        ? 'Excluir '
        : row.operation === 'create'
          ? 'Criar '
          : '') + (row.conflict ? listSummary(row.list) : row.list.title)
    )
  const { rating, day, thought, rewatch, onlyMe, spoiler } = row.input
  const text =
    rating === 'sem'
      ? 'Já vi'
      : rating === 'reveria'
        ? 'Reveria'
        : rating
          ? starsLabel(Number(rating))
          : (labels[row.input.action ?? ''] ?? 'Alteração')
  return [
    row.input.title || row.film,
    text,
    day,
    thought,
    rewatch && 'Revi',
    onlyMe && 'Só eu',
    spoiler && 'Spoiler',
  ]
    .filter(Boolean)
    .join(' · ')
}
export function listSummary(list: Extract<Edit, { list: unknown }>['list']) {
  return [
    list.title,
    list.description,
    list.visibility === 'private' ? 'Privada' : 'Pública',
    list.ranked ? 'Numerada' : 'Sem numeração',
    ...list.items.map((item) =>
      [item.film, item.note].filter(Boolean).join(' — '),
    ),
  ]
    .filter(Boolean)
    .join(' · ')
}
/** A new Lista, private; made from a card, it starts with its `film`. */
export function newList(title: string, film?: string) {
  return {
    operation: 'create' as const,
    version: '',
    list: {
      id: '',
      title,
      description: null,
      ranked: false,
      visibility: 'private' as const,
      items: film === undefined ? [] : [{ film, note: null }],
    },
  }
}
type Send = (edit: Edit) => Promise<Answer>

export function editQueue(
  read: () => Promise<Edit[]>,
  write: (rows: Edit[], previous: Edit[]) => Promise<void>,
) {
  let tail = Promise.resolve()
  function change(fn: (rows: Edit[]) => Edit[]) {
    const next = tail.then(async () => {
      const previous = await read()
      const rows = fn(previous)
      await write(rows, previous)
      const stored = await read()
      if (
        rows.some(
          (row) =>
            !previous.includes(row) &&
            !stored.some(
              (item) => JSON.stringify(item) === JSON.stringify(row),
            ),
        )
      )
        throw Error('Edit storage failed')
    })
    tail = next.catch(() => {})
    return next
  }
  const pending = async (person: string) =>
    (await read()).filter((e) => e.person === person)
  const discard = (person: string, id?: string) =>
    change((rows) =>
      rows.filter(
        (e) => e.person !== person || (id !== undefined && e.id !== id),
      ),
    )
  async function retry(edit: Edit, send: Send): Promise<Answer> {
    const saved = (await pending(edit.person)).find((e) => e.id === edit.id)
    if (!saved || saved.conflict !== edit.conflict) return { pending: true }
    const { conflict, current: _current, ...original } = saved
    const answer = await send({
      ...original,
      version: conflict ?? original.version,
    }).catch(() => null)
    if (answer?.to?.includes('?erro=')) return { ...answer, pending: true }
    if (answer?.to) await discard(saved.person, saved.id)
    else if (answer?.conflict)
      await change((rows) =>
        rows.map((e) =>
          e.person === saved.person && e.id === saved.id
            ? { ...e, conflict: answer.conflict, current: answer.current }
            : e,
        ),
      )
    return answer ?? { pending: true }
  }
  // An automatic delivery never chooses a side of an existing conflict.
  // Re-read each row to honor a discard or resolution in another tab.
  const active = new Map<string, Promise<number>>()
  async function deliver(person: string, send: Send) {
    let sent = 0
    for (const edit of await pending(person)) {
      if (edit.conflict) continue
      const reply = await retry(edit, send)
      if (reply.locked) break
      if (reply.to && !reply.pending) sent++
    }
    return sent
  }
  return {
    sync(person: string, send: Send) {
      const running = active.get(person)
      if (running) return running
      const sending = deliver(person, send).finally(() => active.delete(person))
      active.set(person, sending)
      return sending
    },
    pending,
    discard,
    retry,
    async submit(edit: Edit, send: Send) {
      await change((rows) => [...rows, edit])
      return retry(edit, send)
    },
  }
}

export const filmVersion = ({
  rating,
  seen,
  watchlist,
}: {
  rating: unknown
  seen: unknown
  watchlist: unknown
}) => JSON.stringify([rating, seen, watchlist])
export const listVersion = (list: ListJsonView) =>
  JSON.stringify([
    list.title,
    list.description,
    list.visibility,
    list.ranked,
    list.editedOn,
    list.items.map((item) => [item.film, item.note]),
  ])
