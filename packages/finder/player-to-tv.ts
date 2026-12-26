import { handToTv, tvToOffer, type HandStep } from './hand-to-tv.ts'
import type { TvTitle } from './live.ts'
import type { remoteLink } from './remote-link.ts'
import type { watchOnTv } from './watch-on-tv.ts'

// Ver na TV (#3768) from the app's player, which is a native screen over
// these pages (`HandToTv.kt`): it asks, and hears each step.

export type PlayerAsks =
  /** It plays: is there a TV? */
  | { do: 'look' }
  | { do: 'start'; title: TvTitle; name: string }
  | { do: 'answer'; index: number }
  | { do: 'cancel' }
  /** The time of the last wait is over. */
  | { do: 'late' }
  | { do: 'closed' }
type PlayerHears = { step: 'tvs'; open: boolean } | HandStep

export function playerToTv(
  link: ReturnType<typeof remoteLink>,
  play: ReturnType<typeof watchOnTv>,
  {
    tell,
    accepted,
    hidden,
  }: {
    tell: (frame: PlayerHears) => void
    accepted: () => void
    /** The pages are not on the screen, where they follow no TV. */
    hidden: () => boolean
  },
) {
  let looking = false
  let told: boolean | undefined
  const hand = handToTv(link, play, (step) => {
    // Before the player closes over it.
    if (step.step === 'accepted') accepted()
    tell(step)
  })
  function look() {
    const open = tvToOffer(link)
    if (!looking || open === told) return
    told = open
    tell({ step: 'tvs', open })
  }
  const unsubscribe = link.subscribe(look)
  function closed() {
    looking = false
    hand.cancel()
    if (hidden()) link.pause()
  }
  return {
    receive(frame: PlayerAsks) {
      switch (frame.do) {
        case 'look':
          looking = true
          told = undefined
          link.resume()
          return look()
        case 'start':
          return hand.start(frame.title, frame.name)
        case 'answer':
          return hand.answer(frame.index)
        case 'cancel':
          return hand.cancel()
        case 'late':
          return hand.late()
        case 'closed':
          return closed()
      }
    },
    end() {
      unsubscribe()
      if (looking) closed()
    },
  }
}
