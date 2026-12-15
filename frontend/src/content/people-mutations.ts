import {
  input,
  type Command,
  routeInput,
  submit,
  segment,
  rateModeInput,
  choiceSettingsInput,
  programsInput,
  rateInput,
  linkSagaInput,
  linkSeenCheckInput,
  ownerSagaInput,
} from './form-fields'
import { createServerFn } from '@tanstack/react-start'
import { requestContext, parameter } from '#/platform/form-post'
import { audioProfileInput } from './audio-profile'

const setupSkipInput = input({ step: 'passo' })
type SetupSkipInput = ReturnType<typeof setupSkipInput.read>
export type SetupSkipCommand = Command<SetupSkipInput>

export const personActionInput = input({
  action: 'acao',
  target: 'alvo',
  year: 'ano',
  film: 'filme',
  name: 'nome',
  rating: 'nota',
  text: 'texto',
  reaction: 'reacao',
  source: 'fonte',
  group: 'grupo',
  subject: 'assunto',
  question: 'pergunta',
  what: 'tipo',
  id: 'id',
  email: 'email',
  keeper: 'cuidador',
  films: 'filmes',
  add: 'adicionar',
  remove: 'tirar',
  back: 'voltar',
  filmSearch: 'filme_busca',
  targetSearch: 'alvo_busca',
})
export type PersonActionInput = ReturnType<typeof personActionInput.read>
export type PersonActionCommand = Command<PersonActionInput>

export const claimKeeperActionInput = input({ action: 'acao' })
type ClaimKeeperActionInput = ReturnType<typeof claimKeeperActionInput.read>
export type ClaimKeeperActionCommand = Command<ClaimKeeperActionInput>

export const stremioFormInput = input({
  action: 'acao',
  film: 'filme',
  unseen: 'nao-vi',
  rating: 'nota',
  back: 'voltar',
})
export type StremioFormInput = ReturnType<typeof stremioFormInput.read>
export type StremioFormCommand = Command<StremioFormInput>

const personCreateInput = input({
  aliases: 'apelidos',
  owner: 'dono',
  email: 'email',
  birthYear: 'nascimento',
  name: 'nome',
  back: 'voltar',
})
export type PersonCreateInput = ReturnType<typeof personCreateInput.read>
export type PersonCreateCommand = Command<PersonCreateInput>

const setupSkipMutation = createServerFn({ method: 'POST' })
  .validator(setupSkipInput.decode)
  .handler(async ({ data }) => {
    const { serveSetupSkip } = await import('#/platform/sessions')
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
    const { serveClaimKeeperAction } = await import('#/platform/push')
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
    const { serveStremioForm } = await import('#/platform/push')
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
    const { serveRateMode } = await import('#/platform/people')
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
    const { serveChoiceSettings } = await import('#/platform/people')
    return serveChoiceSettings({ ...requestContext(), data })
  })
export const choiceSettingsSubmit = submit(
  choiceSettingsMutation,
  choiceSettingsInput.read,
)

const audioProfileMutation = createServerFn({ method: 'POST' })
  .validator(audioProfileInput.decode)
  .handler(async ({ data }) => {
    const { serveAudioProfile } = await import('#/platform/people')
    return serveAudioProfile({
      ...requestContext(),
      data: {
        person: data.person ?? '',
        preferredAudioLanguage: data.preferredAudioLanguage ?? '',
        fallbackAudioLanguage: data.fallbackAudioLanguage ?? '',
        subtitleLanguage: data.subtitleLanguage ?? '',
        subtitlesOnlyWhenAudioDiffers: data.subtitlesOnlyWhenAudioDiffers ?? '',
        subtitleSize: data.subtitleSize ?? '',
        subtitleStyle: data.subtitleStyle ?? '',
      },
    })
  })
export const audioProfileSubmit = submit(
  audioProfileMutation,
  audioProfileInput.read,
)

const programsMutation = createServerFn({ method: 'POST' })
  .validator(programsInput.decode)
  .handler(async ({ data }) => {
    const { servePrograms } = await import('#/platform/operations')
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
    const { serveLinkSaga } = await import('#/platform/push')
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
    const { serveLinkSeenCheck } = await import('#/platform/session-votes')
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
    const { serveOwnerSaga } = await import('#/platform/people')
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
