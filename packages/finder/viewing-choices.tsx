import { useEffect, useRef, useState, type Ref } from 'react'
import { Text, View, AppState, DeviceEventEmitter } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import type { ViewNode } from './native-refs'
import { starsLabel } from './stars'
import type { PendingNota } from './waiting-notices'

type Read = (
  action: string,
  data: Record<string, unknown>,
) => Promise<{ choices: PendingNota[] }>
// Only mounted for a single, active viewer. The bridge rechecks the
// pairing, membership and unlock before returning or changing any row.
export function ViewingChoices({
  person,
  request,
}: {
  person: string
  request: Read
}) {
  const [rows, set] = useState<PendingNota[]>([])
  const sequence = useRef(0)
  const [busy, wait] = useState(false)
  useEffect(() => {
    const refresh = () => {
      const id = ++sequence.current
      void request('notas-pendentes', { person }).then(
        ({ choices }) => {
          if (id === sequence.current) set(choices)
        },
        () => {
          if (id === sequence.current) set([])
        },
      )
    }
    refresh()
    const sync = DeviceEventEmitter.addListener('FinderViewingSync', refresh)
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh()
      else {
        sequence.current++
        set([])
      }
    })
    return () => {
      sync.remove()
      subscription.remove()
    }
  }, [person, request])
  async function decide({ id, current }: PendingNota, mine: boolean) {
    if (busy) return
    wait(true)
    const read = ++sequence.current
    const { choices } = await request('notas-pendentes', {
      person,
      id,
      current,
      mine,
    }).catch(() => ({ choices: [] }))
    if (read === sequence.current) set(choices)
    wait(false)
  }
  return (
    <NotaChoices rows={rows} decide={(row, mine) => void decide(row, mine)} />
  )
}

/** The Notas to settle, each with its two ways. */
export function NotaChoices({
  rows,
  decide,
  first,
  preferred,
}: {
  rows: readonly PendingNota[]
  /** Keeps the Nota of this device (`mine`) or the saved one. */
  decide: (row: PendingNota, mine: boolean) => void
  /** The first button of all. */
  first?: Ref<ViewNode>
  /** The TV's page opens on it. */
  preferred?: boolean
}) {
  return rows.map((row, index) => (
    <View key={row.id} className="gap-2">
      <Text className={label}>
        {row.title} · {row.day}
      </Text>
      <Text className={body}>
        As notas desta assistida são diferentes. Qual quer manter?
      </Text>
      <Choice
        ref={index ? undefined : first}
        preferred={preferred && !index}
        onPress={() => decide(row, false)}
      >
        <Text className={label}>
          {row.current
            ? 'Manter a nota salva · ' + starsLabel(row.current)
            : 'Manter sem nota'}
        </Text>
      </Choice>
      <Choice onPress={() => decide(row, true)}>
        <Text className={label}>
          Usar a deste aparelho · {starsLabel(row.mine)}
        </Text>
      </Choice>
    </View>
  ))
}
