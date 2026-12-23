import { PENDING_EDITS } from './edit-words'
import type { Answer } from './edits'
import { ask } from './question'
import { toast } from './toast'

type ExitEdits = {
  pending: () => Promise<boolean>
  sync: () => Promise<unknown>
  discard: () => Promise<unknown>
}
export function editResult(result: Answer) {
  if (result.to && !result.to.includes('?erro=')) return true
  toast(
    result.locked
      ? 'Entre novamente na sua Conta.'
      : result.to
        ? 'O Finder recusou a alteração.'
        : 'Salvo neste aparelho. O Finder envia quando a conexão voltar.',
  )
  return false
}
export function storageFailed() {
  toast('Não foi possível confirmar a gravação neste aparelho.')
}

/** Called after the ordinary exit confirmation. A profile switch never gets here. */
export async function leaveAccount(edits: ExitEdits, leave: () => void) {
  if (!(await edits.pending())) return leave()
  async function finish(send: boolean) {
    if (send) await edits.sync()
    else await edits.discard()
    if (!(await edits.pending())) return leave()
    toast(
      'Ainda há alterações pendentes. Confira a conexão, o acesso e os conflitos.',
    )
  }
  ask({
    title: 'Há alterações suas neste aparelho.',
    text: PENDING_EDITS.leave.note,
    answers: [
      {
        text: PENDING_EDITS.leave.send,
        onPress: () => void finish(true).catch(storageFailed),
      },
      {
        text: PENDING_EDITS.leave.discard,
        onPress: () =>
          ask({
            title: PENDING_EDITS.leave.confirm,
            text: PENDING_EDITS.leave.final,
            answers: [
              {
                text: PENDING_EDITS.discard(false),
                danger: true,
                onPress: () => void finish(false).catch(storageFailed),
              },
            ],
          }),
      },
    ],
  })
}
