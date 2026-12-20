import type { ListJsonView } from './social-views'

export type Edit = {
  id: string
  person: string
  version: string
  conflict?: string
} & (
  | { film: string; input: Record<string, string | undefined> }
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
  to?: string
  conflict?: string
  locked?: boolean
  pending?: boolean
}
const labels: Record<string, string> = {
  registrar: 'Já vi',
  'nao-vi': 'Não vi',
  'quero-ver': 'Quero ver',
  'tirar-da-lista': 'Tirar da lista',
  vez: 'Editar assistida',
}
export function editLabel(row: Edit) {
  if ('list' in row) return row.list.title
  const text = row.input.rating
    ? 'Nota ' + row.input.rating
    : (labels[row.input.action ?? ''] ?? 'Alteração')
  return (row.input.title || row.film) + ' · ' + text
}
type Send = (edit: Edit) => Promise<Answer>

export function editQueue(
  read: () => Promise<Edit[]>,
  write: (rows: Edit[]) => Promise<void>,
) {
  let tail = Promise.resolve()
  function change(fn: (rows: Edit[]) => Edit[]) {
    const next = tail.then(async () => {
      const rows = fn(await read())
      await write(rows)
      if (JSON.stringify(await read()) !== JSON.stringify(rows))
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
    const { conflict, ...original } = saved
    const answer = await send({
      ...original,
      version: conflict ?? original.version,
    }).catch(() => null)
    if (answer?.to) await discard(saved.person, saved.id)
    else if (answer?.conflict)
      await change((rows) =>
        rows.map((e) =>
          e.person === saved.person && e.id === saved.id
            ? { ...e, conflict: answer.conflict }
            : e,
        ),
      )
    return answer ?? { pending: true }
  }
  return {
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
