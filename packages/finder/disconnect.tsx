import { Alert, Text } from 'react-native'
import { Choice, dangerLabel } from './access'
import { leaveAccount, storageFailed } from './edit-feedback'
export function Disconnect({
  person,
  television,
  disconnect,
  network,
}: {
  person?: string
  television: boolean
  disconnect: () => void
  network: (
    action: string,
    data: Record<string, unknown>,
  ) => Promise<{ pending: boolean }>
}) {
  function confirmExit() {
    // No active profile at the picker: never query or disclose anyone's edits.
    if (!person) return disconnect()
    const edits = (op: string) => network('edicoes-casa', { person, op })
    void leaveAccount(
      {
        pending: async () => (await edits('pending')).pending,
        sync: () => edits('sync'),
        discard: () => edits('discard'),
      },
      disconnect,
    ).catch(storageFailed)
  }
  return (
    <Choice
      danger
      onPress={() =>
        Alert.alert(
          'Sair deste aparelho?',
          television
            ? 'Os downloads de todos os perfis serão apagados desta TV.'
            : 'Os downloads de todos os perfis serão apagados deste celular.',
          [
            { text: 'Cancelar', style: 'cancel' },
            {
              text: 'Sair',
              onPress: confirmExit,
            },
          ],
        )
      }
    >
      <Text className={dangerLabel}>Sair deste aparelho</Text>
    </Choice>
  )
}
