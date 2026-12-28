import type {
  ClaimRefusal,
  FailedTitle,
  LoadingTitle,
  PhoneFrame,
  PhoneReply,
  RemoteFrame,
  TitleAnswer,
  TvAccepts,
  TvScreen,
  TvTitle,
} from './live.ts'
import type { PanelFrame } from './remote-panels.ts'
import { isTvCode } from './tv-code.ts'

// The side of the TVs' remote (#3035), a phone or a browser (#3040): it
// follows which TVs that remember it are open, takes one, and takes it again
// when either side comes back. The one connection is the native socket, or
// the page's; here is only what to say on it.

export type RemoteTv = {
  id: string
  name: string
  /** Marks of where it is on the house's network (#4924). */
  near?: readonly string[]
}
/** A TV this phone opens Finder on (#4924), from asking for the code on. */
type TvCall = {
  /** For the link that opens it. */
  code?: string
  /** The TV that gave the code back. */
  opened?: RemoteTv
  /** Another Casa's TV gave it back, or one that removed this phone. */
  refused?: 'household' | 'forgotten'
}
export type RemoteLinkState = {
  /** The open TVs that remember this phone; none while not connected. */
  tvs?: readonly RemoteTv[]
  /** The one it controls. */
  tv?: RemoteTv
  /** What that TV takes beyond the first remote. */
  accepts?: readonly TvAccepts[]
  /** The one it controlled, away for now: it takes it again by itself. */
  lost?: RemoteTv
  /** What that TV said last. */
  frame?: RemoteFrame
  /** Where that TV is, the field on it that takes a text and its volume. */
  screen?: TvScreen
  /** The panel it said last (#3765). */
  panel?: PanelFrame
  /** What it did with the last title sent to it (#3037). */
  answer?: { answer: TitleAnswer }
  /** Its last word that a title it played goes on here (#3767). */
  here?: object
  /** None while it opens no TV, and once the connection falls. */
  call?: TvCall
  /** What the last code or connection came to, for the person to read. */
  notice?: string
}
type Wire = {
  /** Connects anew, saying this first. */
  open: (hello: Extract<PhoneFrame, { type: 'claim' | 'watch' }>) => void
  send: (message: object) => void
  close: () => void
}
/** Why a connection ended; with none, it connects again and says nothing. */
type Ending = { revoked?: boolean; forgotten?: boolean; taken?: boolean }
type Viewer = { household: string; person: string }

type Words = Record<ClaimRefusal | 'forgotten' | 'revoked' | 'taken', string>

const PHONE_WORDS: Words = {
  used: 'Este código já foi usado. Na TV, abra Conectar celular de novo.',
  expired: 'Este código venceu. Na TV, abra Conectar celular de novo.',
  household: 'Esta TV está em outra Casa. O celular precisa estar na mesma.',
  invalid: 'Código não reconhecido. Confira na TV e tente de novo.',
  forgotten: 'A TV removeu este celular. Leia o QR dela para voltar.',
  revoked: 'Este celular não tem mais acesso à Casa.',
  taken: 'Este celular já controla a TV em outra conexão.',
}
/** What the site's remote says instead (#3040). */
export const BROWSER_WORDS: Words = {
  ...PHONE_WORDS,
  household: 'Esta TV está em outra Casa. Abra a página da Casa dela.',
  forgotten: 'A TV removeu este navegador. Digite um código dela para voltar.',
  revoked: 'Este navegador não tem mais acesso à Casa. Entre de novo no site.',
  taken: 'Outra aba deste navegador passou a controlar a TV.',
}

/** To whoever sent the title, on any page or device (#4921). */
export const REPLACED =
  'O título que você mandou para a TV foi substituído por outro.'

const TITLES: readonly unknown[] = ['title', 'start', 'replace']
const same = (a: TvTitle, b: TvTitle) =>
  a.film === b.film && a.episodeId === b.episodeId

const FIRST_WAIT = 3000
const LAST_WAIT = 60_000

/** The code as typed: any case, with spaces or hyphens. */
export const connectCode = (typed: string) => {
  const code = typed.toUpperCase().replace(/[\s-]/g, '')
  return isTvCode(code) ? code : undefined
}

export function remoteLink(
  wire: Wire,
  /** Runs it later; what it gives back calls it off. */
  later: (run: () => void, ms: number) => () => void,
  words = PHONE_WORDS,
) {
  let state: RemoteLinkState = {}
  let viewer: Viewer | undefined
  let connected = false
  let casts = false
  let wait = FIRST_WAIT
  let callOff: (() => void) | undefined
  /** The TV to take again when it is back. */
  let wanted: string | undefined
  /** A code not answered yet: read before the profile was open, or sent on a
   * connection that fell. */
  let code: string | undefined
  /** The last title this page sent, until another takes its place. */
  let mine: TvTitle | undefined
  const listeners = new Set<() => void>()

  function send(message: object) {
    if (
      'type' in message &&
      TITLES.includes(message.type) &&
      'film' in message &&
      typeof message.film === 'string'
    ) {
      mine = { ...message, film: message.film }
      if (state.notice !== undefined) set({ ...state, notice: undefined })
    }
    wire.send(message)
  }
  /** Another page of this browser may have sent the one replaced. */
  function lostPlace(title?: TvTitle) {
    if (!title || !mine || !same(title, mine)) return
    mine = undefined
    set({ ...state, notice: REPLACED })
  }
  function set(next: RemoteLinkState) {
    state = next
    for (const listener of listeners) listener()
  }
  function connect() {
    callOff?.()
    callOff = undefined
    if (!viewer) return
    connected = false
    wire.open(
      code === undefined
        ? { type: 'watch', ...viewer }
        : { type: 'claim', ...viewer, code },
    )
  }
  function stop() {
    callOff?.()
    callOff = undefined
    connected = false
    wire.close()
  }
  function closed(frame: Ending) {
    connected = false
    if (frame.forgotten || frame.taken) wanted = undefined
    const why = (['revoked', 'forgotten', 'taken'] as const).find(
      (each) => frame[each],
    )
    const again = wanted !== undefined && !frame.revoked
    const lost = again ? (state.tv ?? state.lost) : undefined
    set({ lost, notice: why ? words[why] : state.notice })
    if (!viewer || frame.revoked) return
    callOff = later(connect, wait)
    wait = Math.min(wait * 2, LAST_WAIT)
  }
  function listed(tvs: readonly RemoteTv[]) {
    const here = (id?: string) => tvs.find((tv) => tv.id === id)
    const tv = here(state.tv?.id)
    if (state.tv && !tv) {
      const { tv: lost, notice, call } = state
      set({ tvs, lost, notice, call })
    } else set({ ...state, tvs, tv })
    if (wanted !== undefined && !state.tv && here(wanted))
      wire.send({ type: 'control', id: wanted })
  }
  function answered() {
    connected = true
    wait = FIRST_WAIT
  }
  return {
    state: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    /** Whether `tvs` is what is open now: a paused connection keeps the last
     * ones it was told. */
    connected: () => connected,
    /** Whether the site has a receiver for a Chromecast (#4030), as it says
     * beside the TVs. */
    casts: () => connected && casts,
    /** Follows the TVs as this Pessoa, for as long as her pages are open. */
    follow(next: Viewer) {
      if (viewer?.household === next.household && viewer.person === next.person)
        return
      if (viewer && viewer.household !== next.household) wanted = undefined
      viewer = next
      wait = FIRST_WAIT
      set({ notice: state.notice })
      connect()
    },
    /** Her pages closed: another profile, or she left the Casa. */
    leave() {
      viewer = undefined
      wanted = undefined
      stop()
      set({})
    },
    /** The app left the screen. A TV in control keeps its phone, for her to
     * come back to. */
    pause() {
      if (viewer && !state.tv) stop()
    },
    resume() {
      if (viewer && !connected) connect()
    },
    /** Spends the code of a TV's QR, now or once her pages are open. */
    claim: (next: string) => {
      code = next
      set({ ...state, notice: undefined })
      if (!viewer) return
      if (connected) wire.send({ type: 'claim', ...viewer, code })
      else connect()
    },
    control: (id: string) => {
      wanted = id
      set({ ...state, lost: undefined, notice: undefined })
      wire.send({ type: 'control', id })
    },
    /** Waits for a TV with Finder closed (#3145): takes it once it opens. */
    expect: (tv: RemoteTv) => {
      wanted = tv.id
      set({ ...state, lost: tv, notice: undefined })
    },
    /** Asks for the code that opens Finder on a TV (#4924). `tv`: the one it
     * is, as an earlier code told. False while not connected. */
    call: (tv?: string) => {
      if (!connected) return false
      set({ ...state, call: {} })
      wire.send({ type: 'call', ...(tv !== undefined && { tv }) })
      return true
    },
    /** The call is over: its code opens nothing from here on. */
    hangUp: () => {
      if (!state.call) return
      const { opened, refused } = state.call
      set({ ...state, call: undefined })
      if (!opened && !refused) wire.send({ type: 'hangUp' })
    },
    /** Stops controlling, still remembered. The TV ends what it plays with
     * her profile, which a connection that only falls leaves on. */
    release() {
      const { tv, tvs } = state
      wanted = undefined
      set({ tvs })
      if (tv) wire.send({ type: 'release' })
    },
    send,
    receive(
      frame:
        | Exclude<RemoteFrame, { type: 'idle' | 'closed' }>
        | { type: 'idle'; loading?: LoadingTitle; failed?: FailedTitle }
        | PhoneReply
        | ({ type: 'closed' } & Ending),
    ) {
      switch (frame.type) {
        case 'closed':
          return closed(frame)
        case 'tvs':
          answered()
          casts = frame.cast === true
          listed(frame.tvs)
          return lostPlace(frame.replaced)
        case 'refused':
          answered()
          code = undefined
          return set({ ...state, notice: words[frame.reason] })
        case 'connected':
          answered()
          code = undefined
          wanted = frame.tv
          return set({
            tvs: state.tvs,
            tv: { id: frame.tv, name: frame.name },
            accepts: frame.accepts,
            call: state.call,
          })
        case 'call':
          // One given up before the code came is not a call any more.
          if (state.call) set({ ...state, call: { code: frame.code } })
          return
        case 'called': {
          const { tv: id, name } = frame
          if (state.call) set({ ...state, call: { opened: { id, name } } })
          return
        }
        case 'uncalled':
          if (state.call) set({ ...state, call: { refused: frame.reason } })
          return
        case 'screen':
          if (state.tv) set({ ...state, screen: frame })
          return
        case 'panel':
          if (state.tv) set({ ...state, panel: frame })
          return
        case 'here':
          if (state.tv) set({ ...state, here: frame })
          return
        case 'title':
          if (state.tv) set({ ...state, answer: { answer: frame.answer } })
          return
        default:
          if (state.tv) set({ ...state, frame })
      }
    },
  }
}
