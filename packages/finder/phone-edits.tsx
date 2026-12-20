import { useRef, useEffect, useState } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import type { PersonalClient } from './personal'
import { editLabel, type Edit } from './edits'

import { storageFailed, editResult } from './edit-feedback'
export function PhoneEdits({
  account,
  person,
}: {
  account: PersonalClient
  person: string
}) {
  const [rows, setRows] = useState<Edit[]>([])
  const busy = useRef(false)
  useEffect(() => {
    void account.edits(person).pending().then(setRows, storageFailed)
  }, [account, person])
  function resolve(row: Edit, send: boolean) {
    if (busy.current) return
    busy.current = true
    return apply(row, send)
      .catch(storageFailed)
      .finally(() => {
        busy.current = false
      })
  }
  async function apply(row: Edit, send: boolean) {
    const edits = account.edits(person)
    if (send) {
      const result = await edits.retry(row)
      if (result.locked) {
        setRows([])
        return
      }
      if (!result.conflict) editResult(result)
    } else await edits.discard(row.id)
    setRows(await edits.pending())
  }
  return (
    <>
      {rows.map((row) => (
        <View className="gap-2" key={row.id}>
          <Text className={label}>Salvo neste aparelho · {editLabel(row)}</Text>
          {row.conflict && (
            <Text className={label}>
              O conteúdo mudou em outro aparelho. Substituir pela sua alteração?
            </Text>
          )}
          <Choice onPress={() => void resolve(row, true)}>
            <Text className={label}>
              {row.conflict ? 'Usar minha alteração' : 'Enviar alteração'}
            </Text>
          </Choice>
          <Choice quiet onPress={() => void resolve(row, false)}>
            <Text className={label}>
              {row.conflict ? 'Manter a do servidor' : 'Descartar'}
            </Text>
          </Choice>
        </View>
      ))}
    </>
  )
}
