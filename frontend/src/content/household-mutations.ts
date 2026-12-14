import { createServerFn } from '@tanstack/react-start'
import {
  householdActionInput,
  householdCollectionInput,
  householdListInput,
  householdDefaultsInput,
  householdShowsInput,
  householdCreateInput,
  linkListInput,
} from './household-inputs'
import { routeInput, submit, segment } from './mutation-call'
import { requestContext, parameter } from './mutation-context'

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
    const { serveHouseholdCollection } =
      await import('#/platform/household-collection')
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
    const { serveHouseholdDefaults } =
      await import('#/platform/household-defaults')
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
    const { serveHouseholdShows } = await import('#/platform/household-shows')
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
    const { serveLinkList } = await import('#/platform/household-list-link')
    return serveLinkList({ ...requestContext(), data })
  })
export const linkListSubmit = submit(linkListMutation, linkListInput.read)
