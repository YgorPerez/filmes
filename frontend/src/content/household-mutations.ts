import { createServerFn } from '@tanstack/react-start'
import { input } from './mutation-input'
import { submit, segment } from './mutation-call'
import { context, parameter } from './mutation-context'

const householdActionInput = input(
  { action: 'acao', name: 'nome', person: 'pessoa' },
  { services: 'servico' },
)
const householdActionMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      household: string
      input: ReturnType<typeof householdActionInput.read>
    }) => ({
      household: data.household,
      fields: householdActionInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveHouseholdAction } = await import('#/platform/households')
    return serveHouseholdAction(context(data.fields), parameter(data.household))
  })
export const householdActionSubmit = submit(
  householdActionMutation,
  (form, url) => ({
    household: segment(url, 2),
    input: householdActionInput.read(form),
  }),
)

const householdCollectionInput = input({
  action: 'acao',
  film: 'filme',
  format: 'formato',
})
const householdCollectionMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      household: string
      input: ReturnType<typeof householdCollectionInput.read>
    }) => ({
      household: data.household,
      fields: householdCollectionInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveHouseholdCollection } =
      await import('#/platform/household-collection')
    return serveHouseholdCollection(
      context(data.fields),
      parameter(data.household),
    )
  })
export const householdCollectionSubmit = submit(
  householdCollectionMutation,
  (form, url) => ({
    household: segment(url, 2),
    input: householdCollectionInput.read(form),
  }),
)

const householdListInput = input({
  action: 'acao',
  film: 'filme',
  back: 'volta',
})
const householdListMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      household: string
      input: ReturnType<typeof householdListInput.read>
    }) => ({
      household: data.household,
      fields: householdListInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveHouseholdList } = await import('#/platform/household-list')
    return serveHouseholdList(context(data.fields), parameter(data.household))
  })
export const householdListSubmit = submit(
  householdListMutation,
  (form, url) => ({
    household: segment(url, 2),
    input: householdListInput.read(form),
  }),
)

const householdDefaultsInput = input({}, {}, 'filters')
const householdDefaultsMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      household: string
      input: ReturnType<typeof householdDefaultsInput.read>
    }) => ({
      household: data.household,
      fields: householdDefaultsInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveHouseholdDefaults } =
      await import('#/platform/household-defaults')
    return serveHouseholdDefaults(
      context(data.fields),
      parameter(data.household),
    )
  })
export const householdDefaultsSubmit = submit(
  householdDefaultsMutation,
  (form, url) => ({
    household: segment(url, 2),
    input: householdDefaultsInput.read(form),
  }),
)

const householdShowsInput = input(
  { action: 'acao', show: 'serie', upTo: 'ate', now: 'agora' },
  { episodes: 'episodio' },
)
const householdShowsMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      household: string
      input: ReturnType<typeof householdShowsInput.read>
    }) => ({
      household: data.household,
      fields: householdShowsInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveHouseholdShows } = await import('#/platform/household-shows')
    return serveHouseholdShows(context(data.fields), parameter(data.household))
  })
export const householdShowsSubmit = submit(
  householdShowsMutation,
  (form, url) => ({
    household: segment(url, 2),
    input: householdShowsInput.read(form),
  }),
)

const householdCreateInput = input({ name: 'nome' }, { members: 'pessoas' })
const householdCreateMutation = createServerFn({ method: 'POST' })
  .validator(householdCreateInput.validate)
  .handler(async ({ data }) => {
    const { serveHouseholdCreate } = await import('#/platform/households')
    return serveHouseholdCreate(context(data))
  })
export const householdCreateSubmit = submit(
  householdCreateMutation,
  householdCreateInput.read,
)

const linkListInput = input({
  session: 'sessao',
  token: 'chave',
  person: 'presente',
  action: 'acao',
  film: 'filme',
  back: 'volta',
})
const linkListMutation = createServerFn({ method: 'POST' })
  .validator(linkListInput.validate)
  .handler(async ({ data }) => {
    const { serveLinkList } = await import('#/platform/household-list-link')
    return serveLinkList(context(data))
  })
export const linkListSubmit = submit(linkListMutation, linkListInput.read)
