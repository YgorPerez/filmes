export type CastTitle = {
  film: string
  title: string
  item?: {
    episode: string
    season: number
    number: number
    code: string
    title: string
  }
}
export type Playback = {
  audio?: number[]
  subtitles?: number[]
  sources?: number[]
  selectedAudio?: number
  selectedSubtitles?: number
  hasNext?: boolean
  countdown?: boolean
  generation?: number
  episodeId?: string
  type: 'state'
  film: string
  playing: boolean
  position: number
  duration: number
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
  function consume(basis: Playback | undefined) {
    const current = state()
    if (
      !basis ||
      !current ||
      current.generation !== basis.generation ||
      current.film !== basis.film ||
      current.episodeId !== basis.episodeId
    )
      return
    last = undefined
    return current
  }
  return {
    state,
    receive(frame: RemoteFrame) {
      last = frame.type === 'state' ? frame : undefined
      ready = frame.type === 'ready' ? frame.nonce : undefined
      received = now()
    },
    cast({ film, item }: CastTitle) {
      const target = item
        ? {
            film,
            season: item.season,
            episode: item.number,
            episodeId: item.episode,
          }
        : { film }
      if (ready && now() - received < 10000) {
        send({ type: 'start', ...target, nonce: ready })
        ready = undefined
        return
      }
      const basis = state()
      if (!basis) return
      return () => {
        const current = consume(basis)
        if (!current) return
        send({ type: 'replace', ...target, nonce: current.nonce })
      }
    },
    start(film: string) {
      if (!ready || now() - received >= 10000) return
      send({ type: 'start', film, nonce: ready })
      ready = undefined
    },
    command(
      basis: Playback | undefined,
      type:
        | 'play'
        | 'pause'
        | 'seek'
        | 'source'
        | 'audio'
        | 'subtitles'
        | 'cancel'
        | 'next',
      position?: number,
    ) {
      const current = consume(basis)
      if (!current) return
      send({
        type,
        nonce: current.nonce,
        ...(position === undefined
          ? {}
          : type === 'seek'
            ? { position }
            : { value: position }),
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
  const next = {
    label: 'Próximo episódio',
    run: () => remote.command(state, 'next'),
  }
  if (state.countdown !== undefined)
    return state.countdown
      ? [
          {
            label: 'Cancelar contagem',
            run: () => remote.command(state, 'cancel'),
          },
          next,
        ]
      : [next]
  function choices(
    type: 'source' | 'audio' | 'subtitles',
    label: string,
    values: number[] = [],
    selected?: number,
  ) {
    return values.map((n) => ({
      label:
        (n ? label + ' ' + n : 'Sem legendas') +
        (n === selected ? ' · atual' : ''),
      run: () => remote.command(state, type, n),
    }))
  }
  return [
    {
      label: 'Voltar 10 s',
      run: () =>
        remote.command(state, 'seek', Math.max(0, state.position - 10000)),
    },
    {
      label: state.playing ? 'Pausar' : 'Reproduzir',
      run: () => remote.command(state, state.playing ? 'pause' : 'play'),
    },
    {
      label: 'Avançar 10 s',
      run: () =>
        remote.command(
          state,
          'seek',
          Math.min(state.duration, state.position + 10000),
        ),
    },
    ...choices('source', 'Fonte', state.sources, state.source),
    ...choices('audio', 'Áudio', state.audio, state.selectedAudio),
    ...choices(
      'subtitles',
      'Legenda',
      state.subtitles?.length ? [0, ...state.subtitles] : [],
      state.selectedSubtitles,
    ),
    ...(state.hasNext ? [next] : []),
  ]
}

export function playbackStatus({
  playing,
  position,
  duration,
  source,
}: Pick<Playback, 'playing' | 'position' | 'duration' | 'source'>) {
  return (
    (playing ? 'Em reprodução' : 'Em pausa') +
    ' · ' +
    clockText(position) +
    ' / ' +
    clockText(duration) +
    (source ? ' · Fonte ' + source : '')
  )
}
