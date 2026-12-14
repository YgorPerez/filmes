import { createServerFn } from '@tanstack/react-start'
import { input } from './mutation-input'
import { submit, segment } from './mutation-call'
import { context, parameter } from './mutation-context'

const accountDeletionInput = input({ confirmation: 'confirmar' })
const accountDeletionMutation = createServerFn({ method: 'POST' })
  .validator(accountDeletionInput.validate)
  .handler(async ({ data }) => {
    const { serveAccountDeletion } = await import('#/platform/account-delete')
    return serveAccountDeletion(context(data))
  })
export const accountDeletionSubmit = submit(
  accountDeletionMutation,
  accountDeletionInput.read,
)

const setupSkipInput = input({ step: 'passo' })
const setupSkipMutation = createServerFn({ method: 'POST' })
  .validator(setupSkipInput.validate)
  .handler(async ({ data }) => {
    const { serveSetupSkip } = await import('#/platform/setup-guide')
    return serveSetupSkip(context(data))
  })
export const setupSkipSubmit = submit(setupSkipMutation, setupSkipInput.read)

const personActionInput = input(
  {
    action: 'acao',
    target: 'alvo',
    year: 'ano',
    film: 'filme',
    name: 'nome',
    rating: 'nota',
    text: 'texto',
  },
  {},
  'details',
)
const personActionMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      person: string
      input: ReturnType<typeof personActionInput.read>
    }) => ({
      person: data.person,
      fields: personActionInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { servePersonAction } = await import('#/platform/people')
    return servePersonAction(context(data.fields), parameter(data.person))
  })
export const personActionSubmit = submit(personActionMutation, (form, url) => ({
  person: segment(url, 2),
  input: personActionInput.read(form),
}))

const claimKeeperActionInput = input({ action: 'acao' })
const claimKeeperActionMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      person: string
      input: ReturnType<typeof claimKeeperActionInput.read>
    }) => ({
      person: data.person,
      fields: claimKeeperActionInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveClaimKeeperAction } =
      await import('#/platform/claim-link-keeper')
    return serveClaimKeeperAction(context(data.fields), parameter(data.person))
  })
export const claimKeeperActionSubmit = submit(
  claimKeeperActionMutation,
  (form, url) => ({
    person: segment(url, 2),
    input: claimKeeperActionInput.read(form),
  }),
)

const stremioFormInput = input({
  action: 'acao',
  film: 'filme',
  unseen: 'nao-vi',
  rating: 'nota',
  back: 'voltar',
})
const stremioFormMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      person: string
      input: ReturnType<typeof stremioFormInput.read>
    }) => ({
      person: data.person,
      fields: stremioFormInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveStremioForm } = await import('#/platform/stremio')
    return serveStremioForm(context(data.fields), parameter(data.person))
  })
export const stremioFormSubmit = submit(stremioFormMutation, (form, url) => ({
  person: segment(url, 2),
  input: stremioFormInput.read(form),
}))

const personCreateInput = input({
  aliases: 'apelidos',
  owner: 'dono',
  email: 'email',
  birthYear: 'nascimento',
  name: 'nome',
  back: 'voltar',
})
const personCreateMutation = createServerFn({ method: 'POST' })
  .validator(personCreateInput.validate)
  .handler(async ({ data }) => {
    const { servePersonCreate } = await import('#/platform/people')
    return servePersonCreate(context(data))
  })
export const personCreateSubmit = submit(
  personCreateMutation,
  personCreateInput.read,
)
