// A closed section of a title's page on the phone whose list is read when it
// opens (#3812, #3815).
import { useEffect, useState, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { readFailed } from './failure-report'
import { ListRow, RowGroup } from './page-parts'
import { RELEASES } from './release-dates'

type Reading<T> = {
  /** What it says when the read failed, over "Tentar de novo". */
  failed: string
  /** Stays the same while the page does: another one reads again. */
  read: () => Promise<T>
  children: (data: T) => ReactNode
}

export function FoldRead<T>({
  title,
  open,
  turn,
  ...reading
}: Reading<T> & {
  title: string
  open: boolean
  /** Opens it, or closes it. */
  turn: () => void
}) {
  return (
    <View className="gap-3">
      <RowGroup>
        <ListRow title={title} expanded={open} onPress={turn} />
      </RowGroup>
      {open && <ReadBody {...reading} />}
    </View>
  )
}

/** Reads as it appears, and again when she asks after a failure. */
export function ReadBody<T>(reading: Reading<T>) {
  // Each try is a new read, from nothing.
  const [attempt, setAttempt] = useState(0)
  return (
    <Read key={attempt} {...reading} again={() => setAttempt((n) => n + 1)} />
  )
}

function Read<T>({
  failed,
  read,
  again,
  children,
}: Reading<T> & { again: () => void }) {
  const [done, setDone] = useState<{ data: T } | 'failed'>()
  useEffect(() => {
    let active = true
    void read()
      .catch(readFailed)
      .then(
        (data) => active && setDone({ data }),
        // `readFailed` said why.
        () => active && setDone('failed'),
      )
    return () => {
      active = false
    }
  }, [read])
  if (done === 'failed')
    return (
      <View accessibilityRole="alert" className="items-start gap-2">
        <Text className="text-body-m text-fg">{failed}</Text>
        <Choice onPress={again}>
          <Text className={label}>{RELEASES.again}</Text>
        </Choice>
      </View>
    )
  if (!done)
    return <Text className="text-body-m text-fg-2">{RELEASES.loading}</Text>
  return children(done.data)
}
