import { input } from './mutation-input'
import type { requestContext } from './mutation-context'

type Command<T> = ReturnType<typeof requestContext> & { data: T }

export const queueActionInput = input({
  action: 'acao',
  file: 'arquivo',
  film: 'filme',
  id: 'id',
  reason: 'motivo',
  from: 'de',
})
export type QueueActionCommand = Command<
  ReturnType<typeof queueActionInput.read>
>
