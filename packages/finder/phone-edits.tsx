import { PENDING_EDITS } from './edit-words'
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
  const [synced, setSynced] = useState(false)
  const busy = useRef(false)
  useEffect(() => {
    let active = true
    const refresh = () =>
      void account
        .edits(person)
        .pending()
        .then(
          (next) => {
            if (active) setRows(next)
          },
          () => {
            if (active) setRows([])
          },
        )
    refresh()
    const stop = account.onSync((author, sent) => {
      if (author !== person) return
      if (sent) setSynced(true)
      refresh()
    })
    return () => {
      active = false
      stop()
    }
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
      {synced && !rows.length && (
        <Text className={label}>{PENDING_EDITS.synced}</Text>
      )}
      {rows.map((row) => (
        <View className="gap-2" key={row.id}>
          <Text
            className={label}
          >{`${PENDING_EDITS.kept} · ${editLabel(row)}`}</Text>
          {row.conflict && (
            <Text className={label}>
              {PENDING_EDITS.conflict(row.current)}{' '}
            </Text>
          )}
          <Choice onPress={() => void resolve(row, true)}>
            <Text className={label}>{PENDING_EDITS.send(!!row.conflict)}</Text>
          </Choice>
          <Choice quiet onPress={() => void resolve(row, false)}>
            <Text className={label}>
              {PENDING_EDITS.discard(!!row.conflict)}
            </Text>
          </Choice>
        </View>
      ))}
    </>
  )
}
