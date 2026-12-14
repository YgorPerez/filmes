import { createServerFn } from '@tanstack/react-start'
import { input } from './mutation-input'
import { submit } from './mutation-call'
import { context } from './mutation-context'

const rateModeInput = input({}, {}, 'marks')
const rateModeMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      search: string
      input: ReturnType<typeof rateModeInput.read>
    }) => ({ search: data.search, fields: rateModeInput.validate(data.input) }),
  )
  .handler(async ({ data }) => {
    const { serveRateMode } = await import('#/platform/gallery-rating')
    return serveRateMode(context(data.fields, data.search))
  })
export const rateModeSubmit = submit(rateModeMutation, (form, url) => ({
  search: url.search,
  input: rateModeInput.read(form),
}))

const choiceSettingsInput = input(
  { action: 'acao', person: 'pessoa' },
  {},
  'settings',
)
const choiceSettingsMutation = createServerFn({ method: 'POST' })
  .validator(choiceSettingsInput.validate)
  .handler(async ({ data }) => {
    const { serveChoiceSettings } = await import('#/platform/choice-settings')
    return serveChoiceSettings(context(data))
  })
export const choiceSettingsSubmit = submit(
  choiceSettingsMutation,
  choiceSettingsInput.read,
)

const programsInput = input(
  { action: 'acao', previous: 'anterior', name: 'nome' },
  {},
  'filters',
)
const programsMutation = createServerFn({ method: 'POST' })
  .validator(programsInput.validate)
  .handler(async ({ data }) => {
    const { servePrograms } = await import('#/platform/programs')
    return servePrograms(context(data))
  })
export const programsSubmit = submit(programsMutation, programsInput.read)

const rateInput = input({}, {}, 'ratings')
const rateMutation = createServerFn({ method: 'POST' })
  .validator(rateInput.validate)
  .handler(async ({ data }) => {
    const { serveRate } = await import('#/platform/imports')
    return serveRate(context(data))
  })
export const rateSubmit = submit(rateMutation, rateInput.read)

const linkSagaInput = input({ saga: 'saga' }, { films: 'filme' }, 'ratings')
const linkSagaMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      search: string
      input: ReturnType<typeof linkSagaInput.read>
    }) => ({ search: data.search, fields: linkSagaInput.validate(data.input) }),
  )
  .handler(async ({ data }) => {
    const { serveLinkSaga } = await import('#/platform/link-sagas')
    return serveLinkSaga(context(data.fields, data.search))
  })
export const linkSagaSubmit = submit(linkSagaMutation, (form, url) => ({
  search: url.search,
  input: linkSagaInput.read(form),
}))

const linkSeenCheckInput = input(
  { session: 'sessao', token: 'chave', person: 'presente' },
  { films: 'filme', sagaFilms: 'saga-filme' },
  'ratings',
)
const linkSeenCheckMutation = createServerFn({ method: 'POST' })
  .validator(linkSeenCheckInput.validate)
  .handler(async ({ data }) => {
    const { serveLinkSeenCheck } = await import('#/platform/seen-check')
    return serveLinkSeenCheck(context(data))
  })
export const linkSeenCheckSubmit = submit(
  linkSeenCheckMutation,
  linkSeenCheckInput.read,
)

const ownerSagaInput = input({ saga: 'saga' }, { films: 'filme' }, 'ratings')
const ownerSagaMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      search: string
      input: ReturnType<typeof ownerSagaInput.read>
    }) => ({
      search: data.search,
      fields: ownerSagaInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveOwnerSaga } = await import('#/platform/owner-sagas')
    return serveOwnerSaga(context(data.fields, data.search))
  })
export const ownerSagaSubmit = submit(ownerSagaMutation, (form, url) => ({
  search: url.search,
  input: ownerSagaInput.read(form),
}))
