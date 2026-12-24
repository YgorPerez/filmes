import { Text } from 'react-native'
import { Choice, dangerLabel } from './access'
import { leaveAccount, storageFailed } from './edit-feedback'
import { ListRow } from './page-parts'
import { ask } from './question'

const LEAVE = 'Sair deste aparelho'

export function Disconnect({
  person,
  television,
  disconnect,
  network,
  row = false,
}: {
  person?: string
  television: boolean
  disconnect: () => void
  network: (
    action: string,
    data: Record<string, unknown>,
  ) => Promise<{ pending: boolean }>
  /** A row of a list, as the ones beside it; else a button of its own. */
  row?: boolean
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
  const leave = () =>
    ask({
      title: LEAVE + '?',
      text: television
        ? 'Os downloads de todos os perfis serão apagados desta TV.'
        : 'Os downloads de todos os perfis serão apagados deste celular.',
      answers: [{ text: 'Sair', danger: true, onPress: confirmExit }],
    })
  if (row) return <ListRow title={LEAVE} onPress={leave} />
  return (
    <Choice danger onPress={leave}>
      <Text className={dangerLabel}>{LEAVE}</Text>
    </Choice>
  )
}
