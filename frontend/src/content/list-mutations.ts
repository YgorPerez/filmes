import { createServerFn } from '@tanstack/react-start'
import { requestContext } from './mutation-context'
import { field, searchAsked } from './form-fields'

export type ListEdit = {
  id: string
  title: string
  description: string
  ranked: boolean
  visibility: 'public' | 'private'
  items: { film: string; note: string }[]
  query: string
}

function text(value: unknown) {
  if (typeof value !== 'string') throw new Error('Expected list text')
  return value.trim()
}

function listId(data: { id: string }) {
  return { id: text(data.id) }
}

export function listEdit(data: ListEdit): ListEdit {
  if (typeof data.ranked !== 'boolean' || !Array.isArray(data.items))
    throw new Error('Invalid list')
  if (data.visibility !== 'public' && data.visibility !== 'private')
    throw new Error('Invalid visibility')
  return {
    ...listId(data),
    title: text(data.title),
    description: text(data.description),
    ranked: data.ranked,
    visibility: data.visibility,
    items: data.items.map(({ film, note }) => ({
      film: text(film),
      note: text(note),
    })),
    query: text(data.query),
  }
}

export function editOf(
  id: string,
  items: ListEdit['items'],
  form: FormData,
): ListEdit {
  return {
    id,
    title: field(form, 'titulo') ?? '',
    description: field(form, 'descricao') ?? '',
    ranked: form.get('numerada') === 'sim',
    visibility: form.get('visibilidade') === 'publica' ? 'public' : 'private',
    items: items.map(({ film, note }) => ({ film, note })),
    query: searchAsked(form, 'buscar') ? (field(form, 'buscar') ?? '') : '',
  }
}

export const cloneList = createServerFn({ method: 'POST' })
  .validator(listId)
  .handler(async ({ data }) => {
    const { serveClone } = await import('#/platform/lists')
    return serveClone({ ...requestContext(), data })
  })

export const createList = createServerFn({ method: 'POST' })
  .validator((data: { title: string }) => ({ title: text(data.title) }))
  .handler(async ({ data }) => {
    const { serveCreate } = await import('#/platform/lists')
    return serveCreate({ ...requestContext(), data })
  })

export const removeList = createServerFn({ method: 'POST' })
  .validator(listId)
  .handler(async ({ data }) => {
    const { serveRemove } = await import('#/platform/lists')
    return serveRemove({ ...requestContext(), data })
  })

export const saveList = createServerFn({ method: 'POST' })
  .validator(listEdit)
  .handler(async ({ data }) => {
    const { serveSave } = await import('#/platform/lists')
    return serveSave({ ...requestContext(), data })
  })
