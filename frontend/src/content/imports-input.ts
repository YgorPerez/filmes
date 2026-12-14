import { input, type Command } from './mutation-input'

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
