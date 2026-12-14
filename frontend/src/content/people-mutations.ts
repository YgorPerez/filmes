import {
  input,
  type Command,
  routeInput,
  submit,
  segment,
} from './mutation-call'
import { createServerFn } from '@tanstack/react-start'
import { requestContext, parameter } from './mutation-context'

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
