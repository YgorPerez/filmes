import type { RemoteKey } from './live.ts'
import type { RemoteTv } from './remote-link.ts'

// The remote of the whole TV (#3145), outside Finder: what the phone knows of
// the TVs it was set up on and of the setup on the screen. The connection
// itself is native (WholeTv.kt), and here is what to ask of it.

export type TvKey =
  | RemoteKey
  | 'volume-up'
  | 'volume-down'
  | 'volume-mute'
  | 'power'

type Connection =
  | 'connecting'
  | 'ready'
  /** Another network, off, or without Google's service: they look the same. */
  | 'away'
  | 'no-wifi'
  /** The TV forgot this phone. */
  | 'unpaired'
  /** Another certificate answers in the TV's place. */
  | 'changed'
  | 'unsupported'

type Step =
  | 'search'
  /** Waiting for the TV to show its code. */
  | 'asking'
  | 'code'
  | 'checking'
  | 'wrong'
  | 'expired'
  | 'away'

/** An Android TV on this network, by its name there. */
export type NearTv = {
  service: string
  /** The setup this phone has on it: Finder's id of it or, while no code
   * tied it to one, `NEW_TV` and the service. */
  tv?: string
  /** The setup's name. */
  name?: string
  /** The mark of its address, as an open TV says its own. */
  near?: string
}
export const NEW_TV = 'new:'
/** Why this phone, or this computer, finds no TV. */
export type NearTrouble =
  | 'no-wifi'
  /** Android did not let the app look. */
  | 'denied'
  /** The search broke for another reason. */
  | 'failed'
  /** On a computer (#4937): the browser never met a Motor, it does not answer,
   * or it is from before it opened TVs. */
  | 'get-motor'
  | 'no-motor'
  | 'old-motor'
/** `sent`: the TV has the link. */
export type LaunchStep =
  | 'sent'
  | Extract<
      Connection,
      'away' | 'no-wifi' | 'unpaired' | 'changed' | 'unsupported'
    >

export type WholeTvState = {
  setups: readonly RemoteTv[]
  /** The one it is connected to, or tries to be. */
  tv?: string
  state?: Connection
  /** Its screen is on. */
  on?: boolean
  volume?: { level: number; max: number; muted: boolean }
  /** The setup on the screen, of a TV Finder already knows. */
  setup?: { tv: RemoteTv; step: Step; nearby: readonly string[] }
}

export type WholeTvFrame =
  | { type: 'setups'; tvs: readonly RemoteTv[] }
  | {
      type: 'nearby'
      tvs: readonly string[]
      /** The same TVs, for Ver na TV (`open-tv.ts`). */
      near?: readonly NearTv[]
      trouble?: NearTrouble
    }
  | { type: 'setup'; step: Step | 'done' }
  | { type: 'state'; tv: string; state: Connection; on?: boolean }
  | { type: 'volume'; level: number; max: number; muted: boolean }
  | { type: 'lost' }
  | { type: 'launch'; step: LaunchStep }

/** Google's code as typed, any case and spacing; none while incomplete. */
export const googleCode = (typed: string) => {
  const code = typed.toUpperCase().replace(/[\s-]/g, '')
  return /^[0-9A-F]{6}$/.test(code) ? code : undefined
}

export function wholeTv(
  act: (action: string, body: object) => void,
  /** The TV did not take the last key. */
  lost: () => void,
) {
  let state: WholeTvState = { setups: [] }
  /** The TV of the remote on the screen. */
  let wanted: string | undefined
  const listeners = new Set<() => void>()

  function set(next: Partial<WholeTvState>) {
    state = { ...state, ...next }
    for (const listener of listeners) listener()
  }
  /** Connects to the wanted TV once it is set up, and lets go of any other. */
  function connect() {
    const tv = state.setups.find(({ id }) => id === wanted)?.id
    if (tv === state.tv) return
    if (state.tv !== undefined) act('close', {})
    set({
      tv,
      state: tv === undefined ? undefined : 'connecting',
      on: undefined,
      volume: undefined,
    })
    if (tv !== undefined) act('open', { tv })
  }
  function stepped(step: Step | 'done') {
    const { setup } = state
    if (!setup) return
    if (step !== 'done') return set({ setup: { ...setup, step } })
    // Set up again, it answers to another key.
    if (state.tv === setup.tv.id) act('close', {})
    set({ setup: undefined, tv: undefined, state: undefined })
    connect()
  }
  return {
    state: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    load: () => act('list', {}),
    /** The TV of the remote on the screen; none when it closes. */
    follow(tv: string | undefined) {
      wanted = tv
      connect()
    },
    /** Looks for the TVs of this network: this is where the phone first uses
     * it, on her tap. */
    start: (tv: RemoteTv) => {
      set({ setup: { tv, step: 'search', nearby: [] } })
      act('search', {})
    },
    choose: (service: string) => {
      const { setup } = state
      if (!setup) return
      set({ setup: { ...setup, step: 'asking' } })
      act('pair', { tv: setup.tv.id, name: setup.tv.name, service })
    },
    /** What she read on the TV goes to the TV and is not kept. */
    code: (code: string) => {
      if (!state.setup) return
      set({ setup: { ...state.setup, step: 'checking' } })
      act('code', { code })
    },
    cancel: () => {
      if (!state.setup) return
      set({ setup: undefined })
      act('cancel', {})
      connect()
    },
    press: (key: TvKey) => act('key', { key }),
    forget: (tv: string) => act('forget', { tv }),
    receive(frame: WholeTvFrame) {
      switch (frame.type) {
        case 'setups':
          set({ setups: frame.tvs })
          // The end of a setup connects, with the key it left.
          return state.setup ? undefined : connect()
        case 'nearby':
          if (state.setup) set({ setup: { ...state.setup, nearby: frame.tvs } })
          return
        case 'setup':
          return stepped(frame.step)
        case 'state':
          if (frame.tv === state.tv) set({ state: frame.state, on: frame.on })
          return
        case 'volume': {
          const { level, max, muted } = frame
          return set({ volume: { level, max, muted } })
        }
        case 'lost':
          return lost()
        // Ver na TV's alone.
        case 'launch':
          return
      }
    },
  }
}

const STILL = 'Com o Finder aberto na TV, o controle funciona de qualquer rede.'
const WORDS: Record<Connection, string> = {
  connecting: 'Conectando à TV…',
  ready:
    'Controlando a TV, fora do Finder. O campo de texto e a reprodução voltam quando o Finder abrir nela.',
  away: `A TV não respondeu nesta rede. Ela pode estar desligada, em outro Wi-Fi ou sem o controle remoto do Google. ${STILL}`,
  'no-wifi': `O celular está fora do Wi-Fi da TV. ${STILL}`,
  unpaired: `A TV não reconhece mais este celular. Configure de novo com o código dela. ${STILL}`,
  changed: `Outra TV respondeu no lugar desta, e nada foi enviado a ela. Se você trocou ou restaurou a TV, configure de novo. ${STILL}`,
  unsupported: `Esta TV não aceita teclas pelo controle remoto do Google. ${STILL}`,
}

/** What the remote says while Finder is closed on the TV. `again`: only a new
 * setup brings it back. */
export function wholeTvNote({
  state = 'connecting',
  on,
}: Pick<WholeTvState, 'state' | 'on'>) {
  const again = state === 'unpaired' || state === 'changed'
  if (state === 'ready' && !on)
    return {
      text: 'A tela da TV está desligada. Ligue pelo controle dela.',
      again,
    }
  return { text: WORDS[state], again }
}
