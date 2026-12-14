import { createServerFn } from '@tanstack/react-start'
import {
  historyInput,
  moderationActionInput,
  profileSwitchInput,
  showHistoryInput,
  reactionsInput,
  followInput,
} from './social-inputs'
import { submit, segment } from './mutation-call'
import { requestContext, parameter } from './mutation-context'

const historyMutation = createServerFn({ method: 'POST' })
  .validator(historyInput.decode)
  .handler(async ({ data }) => {
    const { serveHistory } = await import('#/platform/history')
    return serveHistory({ ...requestContext(), data })
  })
export const historySubmit = submit(historyMutation, historyInput.read)

const moderationActionMutation = createServerFn({ method: 'POST' })
  .validator(moderationActionInput.decode)
  .handler(async ({ data }) => {
    const { serveModerationAction } = await import('#/platform/moderation')
    return serveModerationAction({ ...requestContext(), data })
  })
export const moderationActionSubmit = submit(
  moderationActionMutation,
  moderationActionInput.read,
)

const profileSwitchMutation = createServerFn({ method: 'POST' })
  .validator(profileSwitchInput.decode)
  .handler(async ({ data }) => {
    const { serveProfileSwitch } = await import('#/platform/profile')
    return serveProfileSwitch({ ...requestContext(), data })
  })
export const profileSwitchSubmit = submit(
  profileSwitchMutation,
  profileSwitchInput.read,
)

const showHistoryMutation = createServerFn({ method: 'POST' })
  .validator(showHistoryInput.decode)
  .handler(async ({ data }) => {
    const { serveShowHistory } = await import('#/platform/profile')
    return serveShowHistory({ ...requestContext(), data })
  })
export const showHistorySubmit = submit(
  showHistoryMutation,
  showHistoryInput.read,
)

const reactionsMutation = createServerFn({ method: 'POST' })
  .validator(reactionsInput.decode)
  .handler(async ({ data }) => {
    const { serveReactions } = await import('#/platform/reactions')
    return serveReactions({ ...requestContext(), data })
  })
export const reactionsSubmit = submit(reactionsMutation, reactionsInput.read)

const followMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: { handle: string; input: ReturnType<typeof followInput.read> }) => ({
      handle: data.handle,
      input: followInput.decode(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveFollow } = await import('#/platform/follows')
    return serveFollow(
      { ...requestContext(), data: data.input },
      parameter(data.handle),
    )
  })
export const followSubmit = submit(followMutation, (form, url) => ({
  handle: segment(url, 2),
  input: followInput.read(form),
}))
