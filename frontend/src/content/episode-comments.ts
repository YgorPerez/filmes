import { createServerFn } from '@tanstack/react-start'
import { profileMiddleware } from './owner'

export type EpisodeThread = {
  target: string
  viewer: string
  page: number
  reveal: boolean
}
function thread(input: EpisodeThread) {
  if (
    typeof input?.target !== 'string' ||
    !/^episode:tt\d{1,15}(?:\.\d{1,9}\.\d{1,9})?$/u.test(input.target) ||
    typeof input.viewer !== 'string' ||
    !Number.isSafeInteger(input.page) ||
    input.page < 1
  )
    throw new Error('Invalid episode')
  return {
    target: input.target,
    viewer: input.viewer,
    page: input.page,
    reveal: input.reveal === true,
  }
}

export const readEpisodeComments = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(thread)
  .handler(async ({ data, context }) => {
    if (!context.owner || context.owner.person !== data.viewer) return null
    const { appEpisodeComments } = await import('#/platform/lists')
    const result = await appEpisodeComments(data)
    return result && { ...result, admin: context.owner.admin }
  })
