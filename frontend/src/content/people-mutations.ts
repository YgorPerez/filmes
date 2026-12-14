import { createServerFn } from '@tanstack/react-start'
import {
  setupSkipInput,
  personActionInput,
  claimKeeperActionInput,
  stremioFormInput,
  personCreateInput,
} from './people-inputs'
import { routeInput, submit, segment } from './mutation-call'
import { requestContext, parameter } from './mutation-context'

const setupSkipMutation = createServerFn({ method: 'POST' })
  .validator(setupSkipInput.decode)
  .handler(async ({ data }) => {
    const { serveSetupSkip } = await import('#/platform/setup-guide')
    return serveSetupSkip({ ...requestContext(), data })
  })
export const setupSkipSubmit = submit(setupSkipMutation, setupSkipInput.read)

const personActionMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('person', personActionInput))
  .handler(async ({ data }) => {
    const { servePersonAction } = await import('#/platform/people')
    return servePersonAction(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const personActionSubmit = submit(personActionMutation, (form, url) => ({
  person: segment(url, 2),
  input: personActionInput.read(form),
}))

const claimKeeperActionMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('person', claimKeeperActionInput))
  .handler(async ({ data }) => {
    const { serveClaimKeeperAction } =
      await import('#/platform/claim-link-keeper')
    return serveClaimKeeperAction(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const claimKeeperActionSubmit = submit(
  claimKeeperActionMutation,
  (form, url) => ({
    person: segment(url, 2),
    input: claimKeeperActionInput.read(form),
  }),
)

const stremioFormMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('person', stremioFormInput))
  .handler(async ({ data }) => {
    const { serveStremioForm } = await import('#/platform/stremio')
    return serveStremioForm(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const stremioFormSubmit = submit(stremioFormMutation, (form, url) => ({
  person: segment(url, 2),
  input: stremioFormInput.read(form),
}))

const personCreateMutation = createServerFn({ method: 'POST' })
  .validator(personCreateInput.decode)
  .handler(async ({ data }) => {
    const { servePersonCreate } = await import('#/platform/people')
    return servePersonCreate({ ...requestContext(), data })
  })
export const personCreateSubmit = submit(
  personCreateMutation,
  personCreateInput.read,
)
