import { handToTv, openTvs, type HandStep } from './hand-to-tv.ts'
import type { TvTitle } from './live.ts'
import {
  closedTvs,
  type OpenFailure,
  type OpenStep,
  type tvOpener,
} from './open-tv.ts'
import {
  CHROMECAST_LABEL,
  tvChoices,
  type PlayerTvChoice,
} from './player-options.ts'
import type { remoteLink } from './remote-link.ts'
import type { watchOnTv } from './watch-on-tv.ts'

// The list of TVs and what comes of the one she picks (#4937): the open ones
// and the ones whose Finder is closed, by whatever opens it there. The app's
// player, its title page and the site's two all go through here. Nothing here
// keeps time, as in `open-tv.ts`.

/** What is shown from her pick on. */
export type SendStep =
  | HandStep
  | OpenStep
  | { step: 'refused'; words: string; reason: OpenFailure }

/** The list, while it is on the screen. */
export type TvList = {
  choices: PlayerTvChoice[]
  /** Under it: how the search of this network goes. */
  note?: string
}

export function chooseTv(
  link: ReturnType<typeof remoteLink>,
  play: ReturnType<typeof watchOnTv>,
  /** None where nothing opens Finder on a TV: the open ones alone. */
  opener: ReturnType<typeof tvOpener> | undefined,
  {
    tell,
    changed,
    casts,
    listsCast = true,
    cast,
  }: {
    tell: (step: SendStep) => void
    /** The list is another now. */
    changed: () => void
    /** Whether there is a Chromecast to offer. */
    casts: () => boolean
    /** A title's page offers it only once a TV did not open. */
    listsCast?: boolean
    /** The way left when a TV did not open. */
    cast: (title: TvTitle) => void
  },
) {
  let searching = false
  /** The title a TV did not open for, which Chrome can still cast. */
  let instead: TvTitle | undefined
  const hand = handToTv(link, play, tell)
  const deafen = opener?.onChange(changed)

  /** Finder opens there first; from then on it is a TV as any other. */
  function openThere(service: string, title: TvTitle, name: string) {
    opener?.open(service, {
      show: tell,
      opened: ({ id }) => hand.start(title, name, undefined, id),
      fail(words, reason) {
        if (!casts()) return tell({ step: 'refused', words, reason })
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
  return {
    list(): TvList {
      const open = openTvs(link)
      const closed =
        searching && opener ? closedTvs(open ?? [], opener.near()) : []
      const note = searching ? opener?.note() : undefined
      return {
        choices: tvChoices(open, listsCast && casts(), closed),
        ...(note !== undefined && { note }),
      }
    },
    /** The network is searched only while the list is on the screen. */
    search(on: boolean) {
      if (searching === on) return
      searching = on
      if (on) {
        opener?.search()
        changed()
      } else opener?.stop()
    },
    /** `service`: a TV of this network with Finder closed; `id`: an open one,
     * and with neither it takes the one there is, or asks. */
    start(
      title: TvTitle,
      name: string,
      { id, service, which }: { id?: string; service?: string; which?: string },
    ) {
      // The setup needs what the search found: it ends the search itself.
      searching = false
      if (service !== undefined) return openThere(service, title, name)
      hand.start(title, name, which, id)
    },
    /** What she read on that TV. */
    code: (code: string) => opener?.code(code),
    answer(index: number) {
      const title = instead
      instead = undefined
      if (title) return cast(title)
      hand.answer(index)
    },
    cancel() {
      instead = undefined
      opener?.cancel()
      hand.cancel()
    },
    /** Nobody shows this list again. */
    end: () => deafen?.(),
    /** The time of the last wait is over. */
    late: () => (opener?.going() ? opener.late() : hand.late()),
  }
}
