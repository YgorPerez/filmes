import { createServerFn } from '@tanstack/react-start'
import { requestContext } from '#/platform/form-post'
import { input, submit, type Command } from './form-fields'

// The post of the Curtidas and comments (#602), on its own: Amigos gives a heart in its cards (#2960), and its file is at
// the most it may weigh.

export const reactionsInput = input({
  action: 'acao',
  target: 'alvo',
  id: 'id',
  text: 'texto',
  spoiler: 'spoiler',
  back: 'voltar',
})
export type ReactionsInput = ReturnType<typeof reactionsInput.read>
export type ReactionsCommand = Command<ReactionsInput>

const reactionsMutation = createServerFn({ method: 'POST' })
  .validator(reactionsInput.decode)
  .handler(async ({ data }) => {
    const { serveReactions } = await import('#/platform/lists')
    return serveReactions({ ...requestContext(), data })
  })
export const reactionsSubmit = submit(reactionsMutation, reactionsInput.read)
