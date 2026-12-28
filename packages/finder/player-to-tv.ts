import { castPath } from './cast-address.ts'
import { tellHere } from './from-tv.ts'
import { handToTv, openTvs, type HandStep } from './hand-to-tv.ts'
import {
  closedTvs,
  nearNote,
  type OpenFailure,
  type OpenStep,
  type tvOpener,
} from './open-tv.ts'
import {
  CHROMECAST_LABEL,
  tvChoices,
  type PlayerTvChoice,
} from './player-options.ts'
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
  | HandStep
  | OpenStep
  | { step: 'refused'; words: string; reason: 'no_chrome' | OpenFailure }

const NO_CHROME = 'Para transmitir, instale ou ative o Chrome neste celular.'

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
  let searching = false
  /** The film a TV did not open for, which Chrome can still cast. */
  let instead: TvTitle | undefined
  const hand = handToTv(link, play, (step) => {
    // Before the player closes over it.
    if (step.step === 'accepted') accepted()
    tell(step)
  })
  function look() {
    if (!looking) return
    const open = openTvs(link)
    const cast = link.casts()
    const closed = searching ? closedTvs(open ?? [], opener.near()) : []
    const choices = tvChoices(open, cast, closed)
    const note = searching ? nearNote(opener.trouble()) : undefined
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
  opener.onChange(look)
  /** Finder opens there first; from then on it is a TV as any other. */
  function openThere(service: string, title: TvTitle, name: string) {
    opener.open(service, {
      show: tell,
      opened: ({ id }) => hand.start(title, name, undefined, id),
      fail(words, reason) {
        if (!link.casts()) return tell({ step: 'refused', words, reason })
        instead = title
        tell({
          step: 'ask',
          title: 'O filme não foi para a TV',
          text: words,
          answers: [CHROMECAST_LABEL],
          reason,
        })
      },
    })
  }
  function answer(index: number) {
    const title = instead
    instead = undefined
    if (title) return void openChrome(title)
    hand.answer(index)
  }
  function giveUp() {
    instead = undefined
    opener.cancel()
    hand.cancel()
  }
  function search(on: boolean) {
    if (searching === on) return
    searching = on
    if (on) {
      opener.search()
      look()
    } else opener.stop()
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
    search(false)
    giveUp()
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
          return search(true)
        case 'searched':
          return search(false)
        case 'start':
          // The setup needs what the search found: it ends the search itself.
          searching = false
          if (frame.service !== undefined)
            return openThere(frame.service, frame.title, frame.name)
          return hand.start(frame.title, frame.name, undefined, frame.id)
        case 'code':
          return opener.code(frame.code)
        case 'answer':
          return answer(frame.index)
        case 'cancel':
          return giveUp()
        case 'late':
          return opener.going() ? opener.late() : hand.late()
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
      if (looking || telling) closed()
    },
  }
}
