import { createServerFn } from '@tanstack/react-start'
import { input } from './mutation-input'
import { submit, segment } from './mutation-call'
import { context, parameter } from './mutation-context'

const quickReactionInput = input({ token: 'chave', rating: 'nota' })
const quickReactionMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      session: string
      person: string
      input: ReturnType<typeof quickReactionInput.read>
    }) => ({
      session: data.session,
      person: data.person,
      fields: quickReactionInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveQuickReaction } = await import('#/platform/quick-reaction')
    return serveQuickReaction(
      context(data.fields),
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

const feedbackActionInput = input(
  { search: 'busca', correct: 'corrigir', film: 'filme' },
  { attendees: 'presentes' },
  'responses',
)
const feedbackActionMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      session: string
      input: ReturnType<typeof feedbackActionInput.read>
    }) => ({
      session: data.session,
      fields: feedbackActionInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveFeedbackAction } = await import('#/platform/feedback')
    return serveFeedbackAction(context(data.fields), parameter(data.session))
  })
export const feedbackActionSubmit = submit(
  feedbackActionMutation,
  (form, url) => ({
    session: segment(url, 2),
    input: feedbackActionInput.read(form),
  }),
)

const phoneVotesInput = input(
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
export const phoneVotesMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      session: string
      input: ReturnType<typeof phoneVotesInput.read>
    }) => ({
      session: data.session,
      fields: phoneVotesInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { servePhoneVotes } = await import('#/platform/phone-swipe')
    return servePhoneVotes(context(data.fields), parameter(data.session))
  })
const tonightInput = input({ film: 'filme' })
export const tonightMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      session: string
      input: ReturnType<typeof tonightInput.read>
    }) => ({
      session: data.session,
      fields: tonightInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveTonight } = await import('#/platform/tonight')
    return serveTonight(context(data.fields), parameter(data.session))
  })
export const tonightSubmit = submit(tonightMutation, (form, url) => ({
  session: segment(url, 2),
  input: tonightInput.read(form),
}))

const pairwiseDecisionInput = input({ person: 'presente', decision: 'decisao' })
const pairwiseDecisionMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: {
      session: string
      input: ReturnType<typeof pairwiseDecisionInput.read>
    }) => ({
      session: data.session,
      fields: pairwiseDecisionInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { servePairwiseDecision } = await import('#/platform/billboard')
    return servePairwiseDecision(context(data.fields), parameter(data.session))
  })
export const pairwiseDecisionSubmit = submit(
  pairwiseDecisionMutation,
  (form, url) => ({
    session: segment(url, 2),
    input: pairwiseDecisionInput.read(form),
  }),
)

const replyInput = input({
  text: 'texto',
  addition: 'acrescentar',
  confirmed: 'confirmar',
})
const replyMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: { session: string; input: ReturnType<typeof replyInput.read> }) => ({
      session: data.session,
      fields: replyInput.validate(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveReply } = await import('#/platform/billboard')
    return serveReply(context(data.fields), parameter(data.session))
  })
export const replySubmit = submit(replyMutation, (form, url) => ({
  session: segment(url, 2),
  input: replyInput.read(form),
}))
