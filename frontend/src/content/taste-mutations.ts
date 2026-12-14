import { createServerFn } from '@tanstack/react-start'
import {
  rateModeInput,
  choiceSettingsInput,
  programsInput,
  rateInput,
  linkSagaInput,
  linkSeenCheckInput,
  ownerSagaInput,
} from './taste-inputs'
import { submit } from './mutation-call'
import { requestContext } from './mutation-context'

function query(search: string) {
  if (typeof search !== 'string') throw new Error('Invalid query')
  return new URLSearchParams(search)
}

const rateModeMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      search: string
      input: ReturnType<typeof rateModeInput.read>
    }) => ({
      search: query(data.search),
      input: rateModeInput.decode(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveRateMode } = await import('#/platform/gallery-rating')
    return serveRateMode({
      ...requestContext(),
      data: data.input,
      search: data.search,
    })
  })
export const rateModeSubmit = submit(rateModeMutation, (form, url) => ({
  search: url.search,
  input: rateModeInput.read(form),
}))

const choiceSettingsMutation = createServerFn({ method: 'POST' })
  .validator(choiceSettingsInput.decode)
  .handler(async ({ data }) => {
    const { serveChoiceSettings } = await import('#/platform/choice-settings')
    return serveChoiceSettings({ ...requestContext(), data })
  })
export const choiceSettingsSubmit = submit(
  choiceSettingsMutation,
  choiceSettingsInput.read,
)

const programsMutation = createServerFn({ method: 'POST' })
  .validator(programsInput.decode)
  .handler(async ({ data }) => {
    const { servePrograms } = await import('#/platform/programs')
    return servePrograms({ ...requestContext(), data })
  })
export const programsSubmit = submit(programsMutation, programsInput.read)

const rateMutation = createServerFn({ method: 'POST' })
  .validator(rateInput.decode)
  .handler(async ({ data }) => {
    const { serveRate } = await import('#/platform/imports')
    return serveRate({ ...requestContext(), data })
  })
export const rateSubmit = submit(rateMutation, rateInput.read)

const linkSagaMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      search: string
      input: ReturnType<typeof linkSagaInput.read>
    }) => ({
      search: query(data.search),
      input: linkSagaInput.decode(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveLinkSaga } = await import('#/platform/link-sagas')
    return serveLinkSaga({
      ...requestContext(),
      data: data.input,
      search: data.search,
    })
  })
export const linkSagaSubmit = submit(linkSagaMutation, (form, url) => ({
  search: url.search,
  input: linkSagaInput.read(form),
}))

const linkSeenCheckMutation = createServerFn({ method: 'POST' })
  .validator(linkSeenCheckInput.decode)
  .handler(async ({ data }) => {
    const { serveLinkSeenCheck } = await import('#/platform/seen-check')
    return serveLinkSeenCheck({ ...requestContext(), data })
  })
export const linkSeenCheckSubmit = submit(
  linkSeenCheckMutation,
  linkSeenCheckInput.read,
)

const ownerSagaMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      search: string
      input: ReturnType<typeof ownerSagaInput.read>
    }) => ({
      search: query(data.search),
      input: ownerSagaInput.decode(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveOwnerSaga } = await import('#/platform/owner-sagas')
    return serveOwnerSaga({
      ...requestContext(),
      data: data.input,
      search: data.search,
    })
  })
export const ownerSagaSubmit = submit(ownerSagaMutation, (form, url) => ({
  search: url.search,
  input: ownerSagaInput.read(form),
}))
