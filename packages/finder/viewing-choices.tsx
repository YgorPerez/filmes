import { useEffect, useRef, useState } from 'react'
import { Text, View, AppState, DeviceEventEmitter } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import { starsLabel } from './stars'

type Pending = {
  id: string
  title: string
  day: string
  /** The Nota of this device, 1 to 10. */
  mine: number
  /** The saved one; 0 without one. */
  current: number
}
type Read = (
  action: string,
  data: Record<string, unknown>,
) => Promise<{ choices: Pending[] }>
// Only mounted for a single, active viewer. The bridge rechecks the
// pairing, membership and unlock before returning or changing any row.
export function ViewingChoices({
  person,
  request,
}: {
  person: string
  request: Read
}) {
  const [rows, set] = useState<Pending[]>([])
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
  async function decide({ id, current }: Pending, mine: boolean) {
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
  return rows.map((row) => (
    <View key={row.id} className="gap-2">
      <Text className={label}>
        {row.title} · {row.day}
      </Text>
      <Text className={body}>
        As notas desta assistida são diferentes. Qual quer manter?
      </Text>
      <Choice onPress={() => void decide(row, false)}>
        <Text className={label}>
          {row.current
            ? 'Manter a nota salva · ' + starsLabel(row.current)
            : 'Manter sem nota'}
        </Text>
      </Choice>
      <Choice onPress={() => void decide(row, true)}>
        <Text className={label}>
          Usar a deste aparelho · {starsLabel(row.mine)}
        </Text>
      </Choice>
    </View>
  ))
}
