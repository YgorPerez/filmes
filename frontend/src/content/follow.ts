import { createServerFn } from '@tanstack/react-start'
import { requestContext, parameter } from '#/platform/form-post'
import { input, segment, submit, type Command } from './form-fields'

// Seguir and unfollow, from a Perfil and from a row of Adicionar (#3200).

const followInput = input({ action: 'acao' })
type FollowInput = ReturnType<typeof followInput.read>
export type FollowCommand = Command<FollowInput>

const followMutation = createServerFn({ method: 'POST' })
  .validator(
    (data: { handle: string; input: ReturnType<typeof followInput.read> }) => ({
      handle: data.handle,
      input: followInput.decode(data.input),
    }),
  )
  .handler(async ({ data }) => {
    const { serveFollow } = await import('#/platform/lists')
    return serveFollow(
      { ...requestContext(), data: data.input },
      parameter(data.handle),
    )
  })
export const followSubmit = submit(followMutation, (form, url) => ({
  handle: segment(url, 2),
  input: followInput.read(form),
}))
