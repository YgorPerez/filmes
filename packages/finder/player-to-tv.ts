import { castPath } from './cast-address.ts'
import { chooseTv, type SendStep } from './choose-tv.ts'
import { tellHere } from './from-tv.ts'
import { openTvs } from './hand-to-tv.ts'
import type { tvOpener } from './open-tv.ts'
import type { PlayerTvChoice } from './player-options.ts'
import type { TvTitle } from './live.ts'
import type { remoteLink } from './remote-link.ts'
import type { watchOnTv } from './watch-on-tv.ts'

// Ver na TV (#3768) from the app's player, which is a native screen over
// these pages (`HandToTv.kt`): it asks, and hears each step.

export type PlayerAsks =
  /** It plays: is there a TV? */
  | { do: 'look' }
  /** The list of Ver na TV is on the screen, or left it (#4924). */
  | { do: 'search' }
  | { do: 'searched' }
  /** `service`: a TV of this network with Finder closed. */
  | { do: 'start'; id?: string; service?: string; title: TvTitle; name: string }
  /** What she read on that TV. */
  | { do: 'code'; code: string }
  | { do: 'answer'; index: number }
  | { do: 'cancel' }
  /** The time of the last wait is over. */
  | { do: 'late' }
  /** The picture of a title that came from the TV is on (#3767). */
  | { do: 'here'; title: TvTitle }
  /** Its place is saved: the guide of the TVs opens (#4027). */
  | { do: 'guide' }
  /** Its place is saved: Chrome opens at the title, to cast it (#4030). */
  | { do: 'cast'; title: TvTitle }
  | { do: 'closed' }
type PlayerHears =
  /** `none`: no TV is open, as the site said. With neither, nobody said yet.
   * `cast`: the site casts to a Chromecast, whatever TVs are open. */
  | {
      step: 'tvs'
      open: boolean
      none: boolean
      cast: boolean
      choices?: PlayerTvChoice[]
      /** Under the list: how the search of this network goes. */
      note?: string
    }
  /** The TV let go of that title: this player keeps the place from now on. */
  | { step: 'letGo' }
  | SendStep
  | { step: 'refused'; words: string; reason: 'no_chrome' }

/** Transmitir opens a page of the site in Chrome, which is not there. */
export const NO_CHROME =
  'Para transmitir, instale ou ative o Chrome neste celular.'

export function playerToTv(
  link: ReturnType<typeof remoteLink>,
  play: ReturnType<typeof watchOnTv>,
  opener: ReturnType<typeof tvOpener>,
  {
    tell,
    accepted,
    guide,
    chrome,
    hidden,
  }: {
    tell: (frame: PlayerHears) => void
    accepted: () => void
    guide: () => void
    /** Opens a page of the site in Chrome; false when Chrome is not there. */
    chrome: (path: string) => Promise<boolean>
    /** The pages are not on the screen, where they follow no TV. */
    hidden: () => boolean
  },
) {
  let looking = false
  let told: string | undefined
  let telling: (() => void) | undefined
  const tvs = chooseTv(link, play, opener, {
    tell(step) {
      // Before the player closes over it.
      if (step.step === 'accepted') accepted()
      tell(step)
    },
    changed: () => look(),
    casts: link.casts,
    cast: (title) => void openChrome(title),
  })
  function look() {
    if (!looking) return
    const open = openTvs(link)
    const cast = link.casts()
    const { choices, note } = tvs.list()
    const key = JSON.stringify([choices, note])
    if (key === told) return
    told = key
    tell({
      step: 'tvs',
      open: !!open?.length,
      none: open?.length === 0,
      cast,
      ...(choices.length && { choices }),
      ...(note !== undefined && { note }),
    })
  }
  const unsubscribe = link.subscribe(look)
  async function openChrome(title: TvTitle) {
    const opened = await chrome(castPath(title))
    tell(
      opened
        ? { step: 'accepted' }
        : { step: 'refused', words: NO_CHROME, reason: 'no_chrome' },
    )
  }
  function closed() {
    looking = false
    tvs.search(false)
    tvs.cancel()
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
        case 'search':
          return tvs.search(true)
        case 'searched':
          return tvs.search(false)
        case 'start':
          return tvs.start(frame.title, frame.name, frame)
        case 'code':
          return tvs.code(frame.code)
        case 'answer':
          return tvs.answer(frame.index)
        case 'cancel':
          return tvs.cancel()
        case 'late':
          return tvs.late()
        case 'here':
          telling?.()
          telling = tellHere(link, frame.title, () => tell({ step: 'letGo' }))
          return
        case 'guide':
          return guide()
        case 'cast':
          return void openChrome(frame.title)
        case 'closed':
          return closed()
      }
    },
    end() {
      unsubscribe()
      tvs.end()
      if (looking || telling) closed()
    },
  }
}
