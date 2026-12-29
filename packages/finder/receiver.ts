import {
  CANCEL,
  sameTitle,
  type Playback,
  type RememberedRemote,
  type RemoteKey,
  type TitleAnswer,
  type TvAccepts,
  type TvCommand,
  type TvFrame,
  type TvReply,
  type TvScreen,
  type TvTitle,
} from './live.ts'

// The TV's side of the live connection for a page (#4024, #4025): what it
// hears, what it says back and what the page has to do, as the app does in
// Kotlin. It has no DOM, no socket and no Cast, so the Cast receiver runs it
// too. The page plays, and tells it what it played.

/** What this receiver does of `RECEIVER_ACCEPTS`. Only what is written here. */
const ACCEPTS: TvAccepts[] = ['place', 'replace', 'lists']
/** A server that is there answers an `invite` well before. */
const ANSWER_MS = 20_000
/** The server drops a report older than this, and so does the TV. */
const FRESH_MS = 10_000

export type Invite = { code: string; qrSvg?: string }
/** The PIN of `name`, asked before a title plays as them. Whether to replace
 * what is on is asked of the sender alone (#4921). */
export type Question = {
  name: string
  /** Another title is on, and this one takes its place. */
  replaces: boolean
}
export type ReceiverState = {
  /** The server has it as an open TV. */
  open: boolean
  remotes: readonly RememberedRemote[]
  /** The code of Conectar celular to show now. */
  invite?: Invite
  question?: Question
}

/** What the page does. */
export type Action =
  /** Reads the profile, and says it with `known`. */
  | { do: 'look'; person: string }
  /** Pauses what plays and keeps its place, and says it with `left`. */
  | { do: 'leave' }
  | { do: 'start'; title: TvTitle; person: string }
  | { do: 'play' | 'pause' | 'next' | 'cancel' | 'close' | 'submit' }
  | { do: 'seek'; position: number }
  /** One of the choices the player reports. */
  | { do: 'quality'; value: number }
  | { do: 'source'; value: number }
  | { do: 'audio'; value: number }
  | { do: 'subtitleScale' | 'subtitleDelay'; value: number }
  | { do: 'subtitleReset' }
  | { do: 'subtitleUndo' }
  | { do: 'subtitles'; value: number }
  /** One of the `choices` it reports. */
  | { do: 'choose'; value: string }
  | { do: 'key'; key: RemoteKey }
  /** The whole value of the field of the question. */
  | { do: 'type'; value: string }
export type Step = { say: TvFrame[]; act?: Action }

/** What the player says of itself; `loading` while it has no picture. */
export type PlayerReport =
  | 'loading'
  /** It waits for her to choose, by the words of each (#3940). */
  | { choices: string[]; pick?: string }
  | {
      playing: boolean
      position: number
      duration: number
      buffering?: boolean
      hasNext?: boolean
      countdown?: boolean
      /** The languages to choose from, by number and name, and the one on. */
      audio?: number[]
      audioNames?: string[]
      selectedAudio?: number
      qualities?: number[]
      quality?: number
      qualityProofs?: Playback['qualityProofs']
      qualityNotes?: string[]
      sources?: number[]
      sourceNames?: string[]
      source?: number
      subtitles?: number[]
      subtitleNames?: string[]
      selectedSubtitles?: number
      subtitleSettings?: Playback['subtitleSettings']
      pick?: string
      waiting?: boolean
    }

type Sent = {
  title: TvTitle
  person: string
  controller: string
  /** As it was sent, whatever episode it went on to. */
  first: TvTitle
}
type Offer = Sent & {
  /** The sender waits for the answer. */
  answers: boolean
  /** Its sender said yes to replacing whatever is here (#4921). */
  confirmed: boolean
}

const titleOf = ({ film, position, ...m }: TvTitle): TvTitle => {
  const place = position === undefined ? {} : { position }
  return m.episodeId === undefined
    ? { film, ...place }
    : {
        film,
        episodeId: m.episodeId,
        season: m.season,
        episode: m.episode,
        ...place,
      }
}
const nothing: Step = { say: [] }
const act = (action: Action): Step => ({ say: [], act: action })

export function receiver(
  household: string,
  now: () => number = Date.now,
  previousGeneration = 0,
) {
  let state: ReceiverState = { open: false, remotes: [] }
  /** When the code on the screen stops working. */
  let until = 0
  /** When it asked for a code not given yet. */
  let asked: number | undefined
  let playing: Sent | undefined
  let offer: Offer | undefined
  /** What plays was paused for the offer. */
  let leaving = false
  /** The buttons it shows with no picture; none once it plays. */
  let choices: string[] = []
  let generation = previousGeneration
  let sample = 0
  let lastObsolete = 0
  /** When it said each report that a command may still answer. The first one
   * spends them all. A report that crosses a command leaves it good (#4138). */
  const reports = new Map<number, number>()

  function ask(): TvFrame {
    asked = now()
    return { type: 'invite' }
  }
  const viewing = (): TvFrame => ({
    type: 'viewing',
    attendees: playing ? [playing.person] : [],
  })
  function here(): TvScreen {
    const { question } = state
    return {
      type: 'screen',
      at: playing ? 'player' : 'app',
      ...(question && {
        field: {
          secret: true,
          numeric: true,
          label: `PIN de ${question.name}`,
        },
      }),
      // A page has no say in the volume of the TV.
      volume: { fixed: true, level: 0, max: 0, muted: false },
    }
  }
  const answer = (
    { controller, answers }: Offer,
    said: TitleAnswer,
  ): TvFrame[] => (answers ? [{ type: 'title', controller, answer: said }] : [])

  /** The title sent is not to be played, and nothing on the TV changes. */
  function drop(said?: TitleAnswer): Step {
    if (!offer) return nothing
    const gone = offer
    offer = undefined
    state = { ...state, question: undefined }
    const resumes = leaving && playing !== undefined
    leaving = false
    return {
      say: [...(said ? answer(gone, said) : []), here()],
      ...(resumes && { act: { do: 'play' } }),
    }
  }
  function leave(): Action {
    leaving = true
    return { do: 'leave' }
  }
  /** Whoever sent `old` hears that `next` took its place, unless it is the
   * same title from the same remote. */
  function replaced(old: Sent | undefined, next: Sent): TvFrame[] {
    if (!old) return []
    const { controller, first } = old
    if (controller === next.controller && sameTitle(first, next.first))
      return []
    const { position: _, ...title } = first
    return [{ type: 'replaced', controller, ...title }]
  }
  /** A title a remote sent, which its sender confirmed when something is on:
   * it takes the place of what plays, opens or still asks. */
  function take(sent: Offer): Step {
    const gave = replaced(offer, sent)
    offer = sent
    if (state.question) {
      state = { ...state, question: undefined }
      gave.push(here())
    }
    // The PIN another remote gave is not this one's.
    const known =
      playing?.person === sent.person && playing.controller === sent.controller
    return {
      say: gave,
      act: known ? leave() : { do: 'look', person: sent.person },
    }
  }
  function spend(frame: TvCommand) {
    const { generation: of, sample: seen } = frame
    if (
      seen <= lastObsolete &&
      ('value' in frame ||
        frame.type === 'subtitleReset' ||
        frame.type === 'subtitleUndo')
    )
      return false
    const at = reports.get(seen)
    const fresh = at !== undefined && of === generation && now() - at < FRESH_MS
    if (fresh) reports.clear()
    return fresh
  }
  function command(frame: TvCommand): Step {
    if (!playing || !spend(frame)) return nothing
    switch (frame.type) {
      case 'play':
      case 'pause':
      case 'next':
      case 'subtitleReset':
      case 'subtitleUndo':
      case 'cancel':
        return act({ do: frame.type })
      case 'seek':
        return act({ do: 'seek', position: frame.position })
      case 'quality':
      case 'source':
      case 'audio':
      case 'subtitleScale':
      case 'subtitleDelay':
      case 'subtitles':
        return act({ do: frame.type, value: frame.value })
      case 'replace':
        return take({
          title: titleOf(frame),
          first: titleOf(frame),
          person: frame.chooser,
          controller: frame.controller,
          // An older remote does not know the answer here.
          answers: frame.position !== undefined,
          confirmed: false,
        })
      default:
        return nothing
    }
  }
  /** Who may send titles changed. A phone that only disconnected leaves its
   * film on; one the TV no longer knows ends it. */
  function heard(remotes: readonly RememberedRemote[]): Step {
    state = { ...state, remotes }
    const find = (sent?: Sent) => remotes.find((r) => r.id === sent?.controller)
    const step = offer && !find(offer)?.connected ? drop() : nothing
    return playing && !find(playing) ? { ...step, act: { do: 'close' } } : step
  }

  return {
    state: () => state,
    /** Whose PIN the question asks for. */
    asks: () => offer?.person,
    /** The first word of each connection. */
    hello: (): TvFrame => ({ type: 'open', household, accepts: ACCEPTS }),
    /** What to say back, and to do. */
    receive(frame: TvReply): Step {
      switch (frame.type) {
        case 'opened': {
          state = { ...state, open: true }
          const step = heard(frame.remotes)
          // The server starts a connection with nobody watching.
          return {
            ...step,
            say: [...step.say, ...(playing ? [viewing()] : []), here(), ask()],
          }
        }
        case 'remotes':
          return heard(frame.remotes)
        case 'invite':
          asked = undefined
          until = now() + frame.expiresIn * 1000
          state = {
            ...state,
            invite: { code: frame.code, qrSvg: frame.qrSvg },
          }
          return nothing
        case 'claimed':
          return frame.code === state.invite?.code ? { say: [ask()] } : nothing
        case 'title': {
          const sent = {
            title: titleOf(frame),
            first: titleOf(frame),
            person: frame.chooser,
            controller: frame.controller,
            answers: true,
            confirmed: frame.replace === true,
          }
          // Over what is on, the remote asks first and says `replace`.
          const busy = (playing ?? offer) && !frame.replace
          return busy ? { say: answer(sent, 'busy') } : take(sent)
        }
        case 'left': {
          const step = offer?.controller === frame.controller ? drop() : nothing
          return playing?.controller === frame.controller
            ? { ...step, act: { do: 'close' } }
            : step
        }
        case 'key':
          return frame.action === 'down'
            ? act({ do: 'key', key: frame.key })
            : nothing
        case 'text':
          return state.question
            ? act({ do: 'type', value: frame.value })
            : nothing
        case 'submit':
          return state.question ? act({ do: 'submit' }) : nothing
        case 'choose':
          if (!choices.includes(frame.value)) return nothing
          return act(
            frame.value === CANCEL
              ? { do: 'close' }
              : { do: 'choose', value: frame.value },
          )
        case 'here':
        case 'volume':
          return nothing
        default:
          return command(frame)
      }
    },
    /** The profile of the title sent, as the site has it now; none when it
     * may not play here. */
    known(profile?: { name: string; locked?: boolean }): Step {
      if (!offer) return nothing
      if (!profile) return drop('declined')
      const { name, locked = false } = profile
      if (!locked) return { say: [], act: leave() }
      state = {
        ...state,
        question: { name, replaces: playing !== undefined },
      }
      return { say: [...answer(offer, 'asking'), here()] }
    },
    /** The PIN was taken. */
    accept(): Step {
      if (!offer) return nothing
      state = { ...state, question: undefined }
      return { say: [here()], act: leave() }
    },
    decline: () => drop('declined'),
    /** What played is paused, and its place kept or not. One that is not kept
     * stays on, unless the title over it was confirmed: the place is also saved
     * as it plays, so only the last stretch is lost. */
    left(kept: boolean): Step {
      if (!kept && !offer?.confirmed) return drop('declined')
      leaving = false
      if (!offer) return playing ? act({ do: 'play' }) : nothing
      const sent = offer
      const gave = replaced(playing, sent)
      offer = undefined
      playing = sent
      generation += 1
      reports.clear()
      const { title, person } = sent
      return {
        say: [...gave, ...answer(sent, 'opening'), viewing(), here()],
        act: { do: 'start', title, person },
      }
    },
    /** It went on to the next episode by itself. */
    advanced(title: TvTitle) {
      if (!playing) return
      playing = { ...playing, title }
      generation += 1
      reports.clear()
    },
    /** The player closed. */
    stopped(): Step {
      playing = undefined
      leaving = false
      choices = []
      reports.clear()
      return { say: [viewing(), here()] }
    },
    /** A number from the previous file may mean a different track now. */
    invalidateChoices(this: void) {
      lastObsolete = sample
    },
    report(player: PlayerReport): TvFrame[] {
      if (!playing) return []
      choices = []
      const { position: _, ...title } = playing.title
      if (player === 'loading' || 'choices' in player) {
        reports.clear()
        const asks = player === 'loading' ? undefined : player
        if (asks) choices = asks.choices
        choices = choices.concat(CANCEL)
        const pick = asks?.pick && { pick: asks.pick }
        return [{ type: 'idle', loading: { ...title, choices, ...pick } }]
      }
      const at = now()
      for (const [old, said] of reports)
        if (at - said >= FRESH_MS) reports.delete(old)
      sample += 1
      reports.set(sample, at)
      return [{ type: 'state', ...title, ...player, generation, sample }]
    },
    /** What to say now and then, so that nothing between the two takes the
     * connection as idle. It also changes a code that ran out. */
    beat: (): TvFrame[] =>
      asked === undefined && now() >= until ? [ask()] : [here()],
    /** Nothing came back in time: the connection is gone, though the browser
     * did not notice, as after the TV slept. */
    silent: () => asked !== undefined && now() - asked >= ANSWER_MS,
    /** The connection ended, with its code and the title on its way. What
     * plays goes on. */
    closed() {
      asked = undefined
      reports.clear()
      offer = undefined
      state = { open: false, remotes: state.remotes }
    },
  }
}
export type Receiver = ReturnType<typeof receiver>
