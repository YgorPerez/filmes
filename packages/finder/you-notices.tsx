// What waits for her at the top of the TV's Você (#3425): the Faixa da
// Política and the Notas to settle, which the phone has on Início.
import { type RefObject, useEffect, useRef } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import { FailureNoticeStrip } from './failure-notice-strip'
import type { ViewNode } from './native-refs'
import { landFocus } from './tv-focus'
import { RatingChoices } from './viewing-choices'
import { waitingCount, type WaitingNotices } from './waiting-notices'

export type YouNoticesProps = {
  shown: ReturnType<WaitingNotices['now']>
  notices: Pick<WaitingNotices, 'seen' | 'close' | 'decide'>
  /** To the switch of Relatórios de falha. */
  see: () => void
  /** Asks her PIN: Você reads the profiles again, which locks hers, and the
   * device settles nothing for a locked one. None while it is open. */
  unlock?: () => void
}

export function YouNotices({
  shown,
  notices: { seen, close, decide },
  see,
  unlock,
  opens,
  top,
  start,
}: YouNoticesProps & {
  /** Você opens on the first of them. */
  opens: boolean
  /** Você opened at its top, and not on a row further down. */
  top: boolean
  /** The piece of Você the remote starts on. */
  start: RefObject<ViewNode | null>
}) {
  const { failureNotice, ratings } = shown
  const first = useRef<ViewNode>(null)
  // Her reports may leave once the strip was on her screen: further down the
  // page it may not have been.
  const isNew = failureNotice === 'new' && top && !unlock
  useEffect(() => {
    if (isNew) void seen()
  }, [isNew, seen])
  // The button she pressed goes with what it settled: the remote goes on to
  // the next one, or to Você itself.
  const left = waitingCount(shown)
  // How many there were when she pressed it.
  const pressed = useRef(0)
  useEffect(() => {
    if (left >= pressed.current) return
    pressed.current = 0
    landFocus(true, first.current ?? start.current)
  }, [left, start])
  if (!left) return null
  if (unlock)
    return (
      <View className="items-start gap-2 rounded-md bg-sunken p-4">
        <Text className={body}>
          Há algo esperando você aqui. Digite seu PIN para ver.
        </Text>
        <Choice preferred={opens} onPress={unlock}>
          <Text className={label}>Digitar PIN</Text>
        </Choice>
      </View>
    )
  return (
    <>
      {failureNotice && (
        <FailureNoticeStrip
          first={first}
          preferred={opens}
          see={see}
          close={() => {
            pressed.current = left
            close()
          }}
        />
      )}
      <RatingChoices
        rows={ratings}
        first={failureNotice ? undefined : first}
        preferred={opens && !failureNotice}
        decide={async (row, mine) => {
          pressed.current = left
          const settled = await decide(row, mine)
          // Its button stays, and so does the remote.
          if (!settled) pressed.current = 0
          return settled
        }}
      />
    </>
  )
}
