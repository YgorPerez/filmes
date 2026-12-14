import { createServerFn } from '@tanstack/react-start'
import { input } from './mutation-input'
import { submit } from './mutation-call'
import { context } from './mutation-context'

const joinCodeInput = input({ code: 'codigo' })
const joinCodeMutation = createServerFn({ method: 'POST' })
  .validator(joinCodeInput.validate)
  .handler(async ({ data }) => {
    const { serveJoinCode } = await import('#/platform/join-code')
    return serveJoinCode(context(data))
  })
export const joinCodeSubmit = submit(joinCodeMutation, joinCodeInput.read)

const guestJoinInput = input({
  session: 'sessao',
  token: 'chave',
  name: 'nome',
})
const guestJoinMutation = createServerFn({ method: 'POST' })
  .validator(guestJoinInput.validate)
  .handler(async ({ data }) => {
    const { serveGuestJoin } = await import('#/platform/guest-link')
    return serveGuestJoin(context(data))
  })
export const guestJoinSubmit = submit(guestJoinMutation, guestJoinInput.read)

const nominateInput = input({
  session: 'sessao',
  token: 'chave',
  person: 'presente',
  film: 'filme',
})
const nominateMutation = createServerFn({ method: 'POST' })
  .validator(nominateInput.validate)
  .handler(async ({ data }) => {
    const { serveNominate } = await import('#/platform/nominate')
    return serveNominate(context(data))
  })
export const nominateSubmit = submit(nominateMutation, nominateInput.read)

const pairwiseAnswerInput = input({
  session: 'sessao',
  token: 'chave',
  person: 'presente',
  first: 'a',
  second: 'b',
  choice: 'escolha',
})
const pairwiseAnswerMutation = createServerFn({ method: 'POST' })
  .validator(pairwiseAnswerInput.validate)
  .handler(async ({ data }) => {
    const { servePairwiseAnswer } = await import('#/platform/billboard')
    return servePairwiseAnswer(context(data))
  })
export const pairwiseAnswerSubmit = submit(
  pairwiseAnswerMutation,
  pairwiseAnswerInput.read,
)

const groupPickInput = input(
  { session: 'sessao', token: 'chave', person: 'presente', action: 'acao' },
  { groups: 'grupo' },
)
const groupPickMutation = createServerFn({ method: 'POST' })
  .validator(groupPickInput.validate)
  .handler(async ({ data }) => {
    const { serveGroupPick } = await import('#/platform/pairwise')
    return serveGroupPick(context(data))
  })
export const groupPickSubmit = submit(groupPickMutation, groupPickInput.read)

const votesInput = input(
  { version: 'versao', request: 'pedido' },
  {
    moods: 'pedir-clima',
    yes: 'sim',
    no: 'nao',
    liked: 'gostei',
    disliked: 'naogostei',
    never: 'nuncamais',
    rewatch: 'reveria',
    deck: 'deck',
  },
)
const votesMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: { search: string; input: ReturnType<typeof votesInput.read> }) => ({
      search: data.search,
      fields: votesInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveVotes } = await import('#/platform/billboard')
    return serveVotes(context(data.fields, data.search))
  })
export const votesSubmit = submit(votesMutation, (form, url) => ({
  search: url.search,
  input: votesInput.read(form),
}))
