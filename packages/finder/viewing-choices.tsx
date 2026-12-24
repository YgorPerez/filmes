import { useEffect, useMemo, useState, type Ref } from 'react'
import { Text, View, AppState, DeviceEventEmitter } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import type { ViewNode } from './native-refs'
import { pendingRatings, type PendingRating } from './pending-ratings'
import { starsLabel } from './stars'
import { toast } from './toast'

// Only mounted for a single, active viewer. The bridge rechecks the
// pairing, membership and unlock before returning or changing any row.
export function ViewingChoices({
  person,
  request,
}: {
  person: string
  request: Parameters<typeof pendingRatings>[0]
}) {
  const [rows, set] = useState<PendingRating[]>([])
  const pending = useMemo(() => pendingRatings(request), [request])
  useEffect(() => {
    const refresh = () =>
      void pending.read(person).then(
        (read) => read && set(read),
        // The device no longer says these are hers to see. The next reading
        // asks again.
        () => set([]),
      )
    refresh()
    const sync = DeviceEventEmitter.addListener('FinderViewingSync', refresh)
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh()
      else {
        pending.leave()
        set([])
      }
    })
    return () => {
      sync.remove()
      subscription.remove()
    }
  }, [person, pending])
  return (
    <RatingChoices
      rows={rows}
      decide={async (row, mine) => {
        const left = await pending.decide(person, row, mine)
        if (left) set(left)
        return left !== null
      }}
    />
  )
}

/** The Notas to settle, each with its two ways. */
export function RatingChoices({
  rows,
  decide,
  first,
  preferred,
}: {
  rows: readonly PendingRating[]
  /** Keeps the Nota of this device (`mine`) or the saved one; false when it
   * failed. Never asked twice at once. */
  decide: (row: PendingRating, mine: boolean) => Promise<boolean>
  /** The first button of all. */
  first?: Ref<ViewNode>
  /** The TV's page opens on it. */
  preferred?: boolean
}) {
  const [busy, wait] = useState(false)
  async function choose(row: PendingRating, mine: boolean) {
    if (busy) return
    wait(true)
    if (!(await decide(row, mine)))
      toast('Não deu para guardar a escolha. Tente de novo.')
    wait(false)
  }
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
        onPress={() => void choose(row, false)}
      >
        <Text className={label}>
          {row.current
            ? 'Manter a nota salva · ' + starsLabel(row.current)
            : 'Manter sem nota'}
        </Text>
      </Choice>
      <Choice onPress={() => void choose(row, true)}>
        <Text className={label}>
          Usar a deste aparelho · {starsLabel(row.mine)}
        </Text>
      </Choice>
    </View>
  ))
}
