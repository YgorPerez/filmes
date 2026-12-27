import { tellHere } from './from-tv.ts'
import { handToTv, tvOpen, type HandStep } from './hand-to-tv.ts'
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
  /** The picture of a title that came from the TV is on (#3767). */
  | { do: 'here'; title: TvTitle }
  /** Its place is saved: the guide of the TVs opens (#4027). */
  | { do: 'guide' }
  | { do: 'closed' }
type PlayerHears =
  /** `none`: no TV is open, as the site said. With neither, nobody said yet. */
  | { step: 'tvs'; open: boolean; none: boolean }
  /** The TV let go of that title: this player keeps the place from now on. */
  | { step: 'letGo' }
  | HandStep

export function playerToTv(
  link: ReturnType<typeof remoteLink>,
  play: ReturnType<typeof watchOnTv>,
  {
    tell,
    accepted,
    guide,
    hidden,
  }: {
    tell: (frame: PlayerHears) => void
    accepted: () => void
    guide: () => void
    /** The pages are not on the screen, where they follow no TV. */
    hidden: () => boolean
  },
) {
  let looking = false
  let told: { open?: boolean } | undefined
  let telling: (() => void) | undefined
  const hand = handToTv(link, play, (step) => {
    // Before the player closes over it.
    if (step.step === 'accepted') accepted()
    tell(step)
  })
  function look() {
    const open = tvOpen(link)
    if (!looking || (told && open === told.open)) return
    told = { open }
    tell({ step: 'tvs', open: open === true, none: open === false })
  }
  const unsubscribe = link.subscribe(look)
  function closed() {
    looking = false
    hand.cancel()
    telling?.()
    telling = undefined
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
        case 'here':
          telling?.()
          telling = tellHere(link, frame.title, () => tell({ step: 'letGo' }))
          return
        case 'guide':
          return guide()
        case 'closed':
          return closed()
      }
    },
    end() {
      unsubscribe()
      if (looking || telling) closed()
    },
  }
}
