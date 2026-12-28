import type { TvTitle } from './live.ts'
import { REPLACED, type remoteLink } from './remote-link.ts'
import { AWAY, type Said, type watchOnTv } from './watch-on-tv.ts'

// Ver na TV (#3768): what plays in this device's player goes on on a TV, from
// here. It is Assistir na TV (`watch-on-tv.ts`), with the place and with an
// end this player waits for: it closes only on `accepted`, and in any other
// end the film stays here. The app's player is native, so nothing here keeps
// time: each wait says how long it is, and who shows it calls `late`.

/** What the player shows meanwhile. */
export type HandStep =
  | { step: 'wait'; words: string; seconds: number }
  /** `reason`: what went wrong, when that is why it asks. */
  | {
      step: 'ask'
      title: string
      text?: string
      answers: string[]
      reason?: string
    }
  /** The film stays here, and the words say why; `reason` is their kind, for
   * the player's last steps. */
  | {
      step: 'refused'
      words: string
      reason:
        | Exclude<Said, 'opening' | 'asking' | 'waiting'>
        | 'no_answer'
        | 'replaced'
    }
  | { step: 'accepted' }

const ANSWER_SECONDS = 15
/** Someone goes to the TV, and may type a PIN on it. A TV from before `place`
 * asks for it too, and does not say that it does when it had a player open. */
const PERSON_SECONDS = 120
/** The TV keeps the title for `PERSON_SECONDS` while it asks who is watching
 * (#4924), and says when that is over. */
const CHOOSER_SECONDS = PERSON_SECONDS + 10

/** Which TVs the player can offer; undefined while nobody said
 * so, and then it offers neither the TV nor the guide of them (#4027). */
export const openTvs = (
  link: Pick<ReturnType<typeof remoteLink>, 'state' | 'connected'>,
) => {
  const { tv, tvs } = link.state()
  if (!link.connected() || !(tv ?? tvs)) return undefined
  return tv && !tvs?.some(({ id }) => id === tv.id) ? [tv, ...(tvs ?? [])] : tvs
}

export const tvOpen = (link: Parameters<typeof openTvs>[0]) => {
  const open = openTvs(link)
  return open && open.length > 0
}

export function handToTv(
  link: Pick<ReturnType<typeof remoteLink>, 'state' | 'subscribe' | 'release'>,
  play: ReturnType<typeof watchOnTv>,
  show: (step: HandStep) => void,
) {
  /** The film on its way to a TV; none when it is over. */
  let going:
    | {
        title: TvTitle
        /** The TV it was sent to. */
        tv?: string
        /** What the TV played before the film was sent to it. */
        before?: number
        answers: readonly (() => void)[]
        drop?: () => void
      }
    | undefined

  function refuse(
    words: string,
    reason: Extract<HandStep, { step: 'refused' }>['reason'],
  ) {
    going = undefined
    show({ step: 'refused', words, reason })
  }
  /** Out of this device's control, the TV drops what it still asks, so that
   * nothing starts there after the film stayed here. */
  function giveUp() {
    const sent = going && !going.answers.length
    going?.drop?.()
    going = undefined
    if (sent) link.release()
  }
  function lost(reason: 'away' | 'no_answer') {
    const { tv, lost } = link.state()
    const name = (tv ?? lost)?.name
    giveUp()
    refuse(AWAY(name), reason)
  }
  const wait = (words: string, seconds: number) =>
    show({ step: 'wait', words, seconds })

  link.subscribe(() => {
    if (going?.tv === undefined) return
    const { tv, frame, notice } = link.state()
    if (tv?.id !== going.tv) return lost('away')
    if (notice === REPLACED) return refuse(REPLACED, 'replaced')
    // A TV from before this says nothing of a title it starts or replaces:
    // the answer is that it plays it.
    if (
      frame?.type === 'state' &&
      frame.film === going.title.film &&
      frame.episodeId === going.title.episodeId &&
      frame.generation !== going.before
    ) {
      going = undefined
      show({ step: 'accepted' })
    }
  })

  return {
    /** `title` has the place, when it plays here. `which`: the question of
     * several TVs. */
    start(
      title: TvTitle,
      name: string,
      which = 'Ver em qual TV?',
      selected?: string,
    ) {
      const mine: NonNullable<typeof going> = { title, answers: [] }
      going = mine
      mine.drop = play(title, name, {
        which,
        selected,
        ask({ title, text, answers }) {
          if (going !== mine) return
          mine.answers = answers.map(({ onPress }) => onPress)
          // Until she answers, what the TV does is not about this film.
          mine.tv = undefined
          show({
            step: 'ask',
            title,
            ...(text !== undefined && { text }),
            answers: answers.map((each) => each.text),
          })
        },
        say(words, answer) {
          if (going !== mine) return
          if (answer === 'asking') return wait(words, PERSON_SECONDS)
          if (answer === 'waiting') return wait(words, CHOOSER_SECONDS)
          if (answer !== 'opening') return refuse(words, answer)
          going = undefined
          show({ step: 'accepted' })
        },
        taking: (tv) =>
          going === mine && wait(`Esperando ${tv}…`, ANSWER_SECONDS),
        sent() {
          if (going !== mine) return
          const { tv, frame, accepts } = link.state()
          const { type } = frame ?? {}
          if (!accepts?.includes('place') && type && type !== 'idle')
            wait(`Esperando ${tv?.name}…`, PERSON_SECONDS)
          mine.tv = tv?.id
          mine.before = frame?.type === 'state' ? frame.generation : undefined
        },
      })
    },
    answer(index: number) {
      const run = going?.answers[index]
      if (!going || !run) return
      going.answers = []
      run()
    },
    /** She stopped waiting, or closed the question. */
    cancel: giveUp,
    /** The time of the last `wait` is over. */
    late: () => {
      if (going) lost('no_answer')
    },
  }
}
