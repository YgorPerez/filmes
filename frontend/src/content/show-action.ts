import { createServerFn } from '@tanstack/react-start'
import { requestContext } from '#/platform/form-post'
import { input, type Command, submit } from './form-fields'

// What she does with a show: its page, the episodes and the parts dialog post here.

export const showActionInput = input(
  {
    requestId: 'operacao',
    action: 'acao',
    now: 'agora',
    upTo: 'ate',
    person: 'pessoa',
    show: 'serie',
    rating: 'nota',
    back: 'voltar',
  },
  { episodes: 'episodio' },
)
export type ShowActionInput = ReturnType<typeof showActionInput.read>
export type ShowActionCommand = Command<ShowActionInput>

const showActionMutation = createServerFn({ method: 'POST' })
  .validator(showActionInput.decode)
  .handler(async ({ data }) => {
    const { serveShowAction } = await import('#/platform/film-page')
    return serveShowAction({ ...requestContext(), data })
  })
export const showActionSubmit = submit(showActionMutation, showActionInput.read)
