import {
  input,
  type Command,
  routeInput,
  submit,
  segment,
} from './mutation-call'
import { createServerFn } from '@tanstack/react-start'
import { requestContext, parameter } from './mutation-context'
import { field, searchAsked } from './form-fields'

const householdActionInput = input(
  { action: 'acao', name: 'nome', person: 'pessoa' },
  { services: 'servico' },
)
export type HouseholdActionInput = ReturnType<typeof householdActionInput.read>
export type HouseholdActionCommand = Command<HouseholdActionInput>

const householdCollectionInput = input({
  action: 'acao',
  film: 'filme',
  format: 'formato',
})
export type HouseholdCollectionInput = ReturnType<
  typeof householdCollectionInput.read
>
export type HouseholdCollectionCommand = Command<HouseholdCollectionInput>

export const householdListInput = input({
  action: 'acao',
  film: 'filme',
  back: 'volta',
})
export type HouseholdListInput = ReturnType<typeof householdListInput.read>
export type HouseholdListCommand = Command<HouseholdListInput>

const householdDefaultsInput = input({}, {}, 'filters')
export type HouseholdDefaultsInput = ReturnType<
  typeof householdDefaultsInput.read
>
export type HouseholdDefaultsCommand = Command<HouseholdDefaultsInput>

const householdShowsInput = input(
  { action: 'acao', show: 'serie', upTo: 'ate', now: 'agora' },
  { episodes: 'episodio' },
)
type HouseholdShowsInput = ReturnType<typeof householdShowsInput.read>
export type HouseholdShowsCommand = Command<HouseholdShowsInput>

const householdCreateInput = input({ name: 'nome' }, { members: 'pessoas' })
export type HouseholdCreateInput = ReturnType<typeof householdCreateInput.read>
export type HouseholdCreateCommand = Command<HouseholdCreateInput>

export const linkListInput = input({
  session: 'sessao',
  token: 'chave',
  person: 'presente',
  action: 'acao',
  film: 'filme',
  back: 'volta',
})
type LinkListInput = ReturnType<typeof linkListInput.read>
export type LinkListCommand = Command<LinkListInput>

const householdActionMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('household', householdActionInput))
  .handler(async ({ data }) => {
    const { serveHouseholdAction } = await import('#/platform/households')
    return serveHouseholdAction(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const householdActionSubmit = submit(
  householdActionMutation,
  (form, url) => ({
    household: segment(url, 2),
    input: householdActionInput.read(form),
  }),
)

const householdCollectionMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('household', householdCollectionInput))
  .handler(async ({ data }) => {
    const { serveHouseholdCollection } = await import('#/platform/households')
    return serveHouseholdCollection(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const householdCollectionSubmit = submit(
  householdCollectionMutation,
  (form, url) => ({
    household: segment(url, 2),
    input: householdCollectionInput.read(form),
  }),
)

const householdListMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('household', householdListInput))
  .handler(async ({ data }) => {
    const { serveHouseholdList } = await import('#/platform/household-list')
    return serveHouseholdList(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const householdListSubmit = submit(
  householdListMutation,
  (form, url) => ({
    household: segment(url, 2),
    input: householdListInput.read(form),
  }),
)

const householdDefaultsMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('household', householdDefaultsInput))
  .handler(async ({ data }) => {
    const { serveHouseholdDefaults } = await import('#/platform/households')
    return serveHouseholdDefaults(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const householdDefaultsSubmit = submit(
  householdDefaultsMutation,
  (form, url) => ({
    household: segment(url, 2),
    input: householdDefaultsInput.read(form),
  }),
)

const householdShowsMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('household', householdShowsInput))
  .handler(async ({ data }) => {
    const { serveHouseholdShows } = await import('#/platform/household-list')
    return serveHouseholdShows(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const householdShowsSubmit = submit(
  householdShowsMutation,
  (form, url) => ({
    household: segment(url, 2),
    input: householdShowsInput.read(form),
  }),
)

const householdCreateMutation = createServerFn({ method: 'POST' })
  .validator(householdCreateInput.decode)
  .handler(async ({ data }) => {
    const { serveHouseholdCreate } = await import('#/platform/households')
    return serveHouseholdCreate({ ...requestContext(), data })
  })
export const householdCreateSubmit = submit(
  householdCreateMutation,
  householdCreateInput.read,
)

const linkListMutation = createServerFn({ method: 'POST' })
  .validator(linkListInput.decode)
  .handler(async ({ data }) => {
    const { serveLinkList } = await import('#/platform/household-list')
    return serveLinkList({ ...requestContext(), data })
  })
export const linkListSubmit = submit(linkListMutation, linkListInput.read)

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
