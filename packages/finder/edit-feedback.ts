import { Alert } from 'react-native'
import type { PersonalClient } from './personal'
import type { Answer } from './edits'
type Edits = ReturnType<PersonalClient['edits']>
export function editResult(result: Answer) {
  if (result.to && !result.to.includes('?erro=')) return true
  Alert.alert(
    result.locked
      ? 'Entre novamente na sua Conta.'
      : result.to
        ? 'O Finder recusou a alteração.'
        : 'Salvo neste aparelho.',
    result.locked || result.to
      ? undefined
      : 'O Finder envia automaticamente quando a conexão voltar.',
  )
  return false
}
export function storageFailed() {
  Alert.alert('Não foi possível confirmar a gravação neste aparelho.')
}

export async function leaveAccount(edits: Edits, leave: () => void) {
  const rows = await edits.pending()
  if (!rows.length) return leave()
  async function finish(send: boolean) {
    if (send) {
      for (const row of rows) {
        if (row.conflict) {
          Alert.alert('Resolva o conflito antes de sair.')
          return
        }
        const result = await edits.retry(row)
        if (!editResult(result)) return
      }
    } else await edits.discard()
    if (!(await edits.pending()).length) leave()
  }
  Alert.alert('Há alterações pendentes.', 'O que deseja fazer antes de sair?', [
    { text: 'Cancelar', style: 'cancel' },
    {
      text: 'Descartar e sair',
      style: 'destructive',
      onPress: () => void finish(false).catch(storageFailed),
    },
    {
      text: 'Enviar e sair',
      onPress: () => void finish(true).catch(storageFailed),
    },
  ])
}
