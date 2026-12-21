import { Alert } from 'react-native'
import type { Answer } from './edits'
type ExitEdits = {
  pending: () => Promise<boolean>
  sync: () => Promise<unknown>
  discard: () => Promise<unknown>
}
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

/** Called after the ordinary exit confirmation. A profile switch never gets here. */
export async function leaveAccount(edits: ExitEdits, leave: () => void) {
  if (!(await edits.pending())) return leave()
  async function finish(send: boolean) {
    if (send) await edits.sync()
    else await edits.discard()
    if (!(await edits.pending())) return leave()
    Alert.alert(
      'Ainda há alterações pendentes.',
      'Confira a conexão, o acesso e os conflitos antes de sair.',
    )
  }
  Alert.alert(
    'Há alterações suas neste aparelho.',
    'Enviar exige internet. Trocar de perfil mantém suas alterações.',
    [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Descartar e sair',
        onPress: () =>
          Alert.alert(
            'Descartar suas alterações pendentes e sair?',
            'Não é possível desfazer.',
            [
              { text: 'Cancelar', style: 'cancel' },
              {
                text: 'Descartar',
                style: 'destructive',
                onPress: () => void finish(false).catch(storageFailed),
              },
            ],
          ),
      },
      {
        text: 'Enviar e sair',
        onPress: () => void finish(true).catch(storageFailed),
      },
    ],
  )
}
