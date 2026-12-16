export type Playback = {
  type: 'state'
  film: string
  playing: boolean
  position: number
  duration: number
  countdown?: boolean
  source?: number
  nonce: string
}
export type RemoteFrame =
  | Playback
  | { type: 'ready'; nonce: string }
  | { type: 'waiting'; controller: string }
  | { type: 'idle' | 'closed' }
  | { type: 'list'; ids: string[] }
export function liveController(send: (frame: object) => void, now = Date.now) {
  let last: Playback | undefined
  let ready: string | undefined
  let received = 0
  const state = () => (now() - received < 10000 ? last : undefined)
  return {
    state,
    receive(frame: RemoteFrame) {
      last = frame.type === 'state' ? frame : undefined
      ready = frame.type === 'ready' ? frame.nonce : undefined
      received = now()
    },
    start(film: string) {
      if (!ready || now() - received >= 10000) return
      send({ type: 'start', film, nonce: ready })
      ready = undefined
    },
    command(
      type: 'play' | 'pause' | 'seek' | 'cancel' | 'next',
      position?: number,
    ) {
      const current = state()
      if (!current) return
      last = undefined
      send({
        type,
        nonce: current.nonce,
        ...(type === 'seek' ? { position } : {}),
      })
    },
  }
}

export function resumeLabel({
  title,
  position,
  episode,
}: {
  title: string
  position: number
  episode?: { code: string }
}) {
  return [title, episode?.code, position ? clockText(position) : undefined]
    .filter(Boolean)
    .join(' · ')
}

export function clockText(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

export function playbackButtons(
  state: Playback,
  remote: ReturnType<typeof liveController>,
) {
  if (state.countdown !== undefined) {
    const next = {
      label: 'Próximo episódio',
      run: () => remote.command('next'),
    }
    return state.countdown
      ? [{ label: 'Cancelar', run: () => remote.command('cancel') }, next]
      : [next]
  }
  return [
    {
      label: 'Voltar 10 s',
      run: () => remote.command('seek', Math.max(0, state.position - 10000)),
    },
    {
      label: state.playing ? 'Pausar' : 'Reproduzir',
      run: () => remote.command(state.playing ? 'pause' : 'play'),
    },
    {
      label: 'Avançar 10 s',
      run: () =>
        remote.command(
          'seek',
          Math.min(state.duration, state.position + 10000),
        ),
    },
  ]
}

export function playbackStatus({
  countdown,
  playing,
  position,
  duration,
  source,
}: Pick<
  Playback,
  'countdown' | 'playing' | 'position' | 'duration' | 'source'
>) {
  if (countdown !== undefined)
    return countdown ? 'Próximo episódio em instantes' : 'Episódio encerrado'
  return (
    (playing ? 'Em reprodução' : 'Em pausa') +
    ' · ' +
    clockText(position) +
    ' / ' +
    clockText(duration) +
    (source ? ' · Fonte ' + source : '')
  )
}
