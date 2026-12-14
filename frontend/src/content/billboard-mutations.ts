import { createServerFn } from '@tanstack/react-start'
import {
  quickReactionInput,
  feedbackActionInput,
  phoneVotesInput,
  tonightInput,
  pairwiseDecisionInput,
  replyInput,
} from './billboard-input'
import { routeInput, submit, segment } from './mutation-call'
import { requestContext, parameter } from './mutation-context'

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
    const { serveFeedbackAction } = await import('#/platform/feedback')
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
    const { servePhoneVotes } = await import('#/platform/phone-swipe')
    return servePhoneVotes(
      { ...requestContext(), data: data.input },
      parameter(data.id),
    )
  })
export const tonightMutation = createServerFn({ method: 'POST' })
  .validator(routeInput('session', tonightInput))
  .handler(async ({ data }) => {
    const { serveTonight } = await import('#/platform/tonight')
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
