import {
  input,
  type Command,
  routeInput,
  submit,
  segment,
} from './mutation-call'
import { createServerFn } from '@tanstack/react-start'
import { requestContext, parameter } from './mutation-context'

export const quickReactionInput = input({ token: 'chave', rating: 'nota' })
export type QuickReactionCommand = Command<
  ReturnType<typeof quickReactionInput.read>
>

export const feedbackActionInput = input(
  {
    search: 'busca',
    correct: 'corrigir',
    film: 'filme',
    searchCatalog: 'buscar-catalogo',
    searched: 'buscado',
    key: 'tecla',
  },
  { attendees: 'presentes' },
  'responses',
)
export type FeedbackActionCommand = Command<
  ReturnType<typeof feedbackActionInput.read>
>

export const phoneVotesInput = input(
  { person: 'presente', undo: 'desfazer', request: 'pedido' },
  {
    moods: 'pedir-clima',
    yes: 'sim',
    no: 'nao',
    like: 'gostei',
    dislike: 'naogostei',
    never: 'nuncamais',
    rewatch: 'reveria',
    deck: 'deck',
  },
)
export type PhoneVotesCommand = Command<ReturnType<typeof phoneVotesInput.read>>

const tonightInput = input({ film: 'filme' })
export type TonightCommand = Command<ReturnType<typeof tonightInput.read>>

const pairwiseDecisionInput = input({
  person: 'presente',
  decision: 'decisao',
})
export type PairwiseDecisionCommand = Command<
  ReturnType<typeof pairwiseDecisionInput.read>
>

export const replyInput = input({
  text: 'texto',
  addition: 'acrescentar',
  confirmed: 'confirmar',
})
export type ReplyCommand = Command<ReturnType<typeof replyInput.read>>

const quickReactionMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      session: string
      person: string
      input: ReturnType<typeof quickReactionInput.read>
    }) => ({
      session: data.session,
      person: data.person,
      input: quickReactionInput.decode(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveQuickReaction } = await import('#/platform/quick-reaction')
    return serveQuickReaction(
      { ...requestContext(), data: data.input },
      parameter(data.session),
      parameter(data.person),
    )
  })
export const quickReactionSubmit = submit(
  quickReactionMutation,
  (form, url) => ({
    session: segment(url, 2),
    person: segment(url, 3),
    input: quickReactionInput.read(form),
  }),
)

const feedbackActionMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', feedbackActionInput))
  .handler(async ({ data }) => {
    const { serveFeedbackAction } = await import('#/platform/sessions')
    return serveFeedbackAction(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const feedbackActionSubmit = submit(
  feedbackActionMutation,
  (form, url) => ({
    session: segment(url, 2),
    input: feedbackActionInput.read(form),
  }),
)

export const phoneVotesMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', phoneVotesInput))
  .handler(async ({ data }) => {
    const { servePhoneVotes } = await import('#/platform/session-votes')
    return servePhoneVotes(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const tonightMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', tonightInput))
  .handler(async ({ data }) => {
    const { serveTonight } = await import('#/platform/sessions')
    return serveTonight(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const tonightSubmit = submit(tonightMutation, (form, url) => ({
  session: segment(url, 2),
  input: tonightInput.read(form),
}))

const pairwiseDecisionMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', pairwiseDecisionInput))
  .handler(async ({ data }) => {
    const { servePairwiseDecision } = await import('#/platform/billboard')
    return servePairwiseDecision(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const pairwiseDecisionSubmit = submit(
  pairwiseDecisionMutation,
  (form, url) => ({
    session: segment(url, 2),
    input: pairwiseDecisionInput.read(form),
  }),
)

const replyMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', replyInput))
  .handler(async ({ data }) => {
    const { serveReply } = await import('#/platform/billboard')
    return serveReply(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const replySubmit = submit(replyMutation, (form, url) => ({
  session: segment(url, 2),
  input: replyInput.read(form),
}))
