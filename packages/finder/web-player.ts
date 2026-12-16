import { useEffect, useEffectEvent, useCallback, useRef, useState } from 'react'
import { appLink, playbackLinks, playbackTarget } from './handoff'
import type { Profile } from './client'
import { browserStorage, readMaxQuality } from './settings'

type PlaybackProfile = Profile['playbackProfile']

// HTMLMediaElement.audioTracks is optional in browsers. Leave native
// selection alone when the file or browser exposes no matching language.
type Audio = { language: string; label?: string; enabled: boolean }
type Tracks = ArrayLike<Audio> & EventTarget

const language = (code: string) => code.toLowerCase().split('-')[0]

function preferred<T extends { language: string }>(tracks: T[], code: string) {
  return (
    tracks.find((t) => t.language.toLowerCase() === code.toLowerCase()) ??
    tracks.find((t) => language(t.language) === language(code))
  )
}

function hideSubtitles(audio: Tracks | undefined, profile: PlaybackProfile) {
  const spoken = audio && Array.from(audio).find((t) => t.enabled)?.language
  return (
    profile.subtitlesOnlyWhenAudioDiffers &&
    spoken &&
    language(spoken) === language(profile.subtitleLanguage)
  )
}

type Selection = {
  audio?: string
  subtitles?: string | null
  lastShown?: string | null
}

function subtitleTracks(text: TextTrackList) {
  return Array.from(text).filter(
    (t) => t.kind === 'subtitles' || t.kind === 'captions',
  )
}

function showing(tracks: TextTrack[]) {
  return tracks.find((t) => t.mode === 'showing')?.language ?? null
}

function rememberTracks(video: HTMLVideoElement, selection: Selection) {
  const audio = (video as HTMLVideoElement & { audioTracks?: Tracks })
    .audioTracks
  const spoken = audio && Array.from(audio).find((t) => t.enabled)?.language
  if (spoken) selection.audio = spoken
  const tracks = subtitleTracks(video.textTracks)
  if (!tracks.length) return
  // Native change events can arrive after the player sets the modes or
  // after a source switch has already captured the same selection.
  const shown = showing(tracks)
  if (shown !== selection.lastShown) {
    selection.subtitles = shown
    selection.lastShown = shown
  }
}

function playbackTracks(
  video: HTMLVideoElement,
  profile: PlaybackProfile,
  selection: Selection,
) {
  const audio = (video as HTMLVideoElement & { audioTracks?: Tracks })
    .audioTracks
  const text = video.textTracks
  function subtitles() {
    const hide =
      selection.subtitles === null ||
      (!selection.subtitles && hideSubtitles(audio, profile))
    const tracks = subtitleTracks(text)
    const match = preferred(
      tracks,
      selection.subtitles ?? profile.subtitleLanguage,
    )
    if (hide || match)
      for (const track of tracks)
        track.mode = !hide && track === match ? 'showing' : 'disabled'
    selection.lastShown = showing(tracks)
  }
  function select() {
    if (audio) {
      const tracks = Array.from(audio)
      const choice =
        (selection.audio && preferred(tracks, selection.audio)) ||
        (preferred(tracks, profile.preferredAudioLanguage) ??
          preferred(tracks, profile.fallbackAudioLanguage))
      if (choice) for (const track of tracks) track.enabled = track === choice
    }
    subtitles()
  }
  function changed() {
    if (video.readyState && !video.error) rememberTracks(video, selection)
  }
  function audioChanged() {
    changed()
    subtitles()
  }
  select()
  video.addEventListener('loadedmetadata', select)
  audio?.addEventListener('addtrack', select)
  audio?.addEventListener('change', audioChanged)
  text.addEventListener('addtrack', subtitles)
  text.addEventListener('change', changed)
  return () => {
    video.removeEventListener('loadedmetadata', select)
    audio?.removeEventListener('addtrack', select)
    audio?.removeEventListener('change', audioChanged)
    text.removeEventListener('addtrack', subtitles)
    text.removeEventListener('change', changed)
  }
}

function trackName(track: { language: string; label?: string }, index: number) {
  if (track.label) return track.label
  try {
    if (track.language)
      return (
        new Intl.DisplayNames(['pt-BR'], { type: 'language' }).of(
          track.language,
        ) ?? track.language
      )
  } catch {
    return track.language
  }
  return 'Faixa ' + (index + 1)
}

export function mediaTracks(video: HTMLVideoElement, changed: () => void) {
  const audio = (video as HTMLVideoElement & { audioTracks?: Tracks })
    .audioTracks
  const text = video.textTracks
  const spoken = Array.from(audio ?? [])
  const subtitles = subtitleTracks(text)
  const listen = (active: boolean) => {
    for (const list of [audio, text])
      for (const event of ['addtrack', 'removetrack', 'change']) {
        if (active) list?.addEventListener(event, changed)
        else list?.removeEventListener(event, changed)
      }
  }
  function captions(selected?: TextTrack) {
    for (const track of subtitles)
      track.mode = track === selected ? 'showing' : 'disabled'
    changed()
  }
  return {
    subscribe() {
      listen(true)
      return () => listen(false)
    },
    audio: spoken.map((track, index) => ({
      id: track.language + '-' + index,
      label: trackName(track, index),
      selected: track.enabled,
      choose() {
        for (const other of spoken) other.enabled = other === track
        audio?.dispatchEvent(new Event('change'))
      },
    })),
    subtitles: subtitles.length
      ? [
          {
            id: 'off',
            label: 'Sem legendas',
            selected: !subtitles.some((t) => t.mode === 'showing'),
            choose: () => captions(),
          },
          ...subtitles.map((track, index) => ({
            id: track.language + '-' + index,
            label: trackName(track, index),
            selected: track.mode === 'showing',
            choose: () => captions(track),
          })),
        ]
      : [],
  }
}

export type FilmPlayerProps = {
  details?: {
    title: string
    year?: number | null
    poster?: string | null
    synopsis?: string | null
    genres?: readonly string[]
    duration?: string | null
    imdbRating?: number | null
    episodeTitle?: string
  }
  advance?: (id: string) => void
  shared?: {
    session: string
    viewers: readonly { person: string; name: string }[]
  }
  episode?: { episodeId: string; season: number; episode: number; code: string }
  household: string
  person: string
  film: string
  position: number
  profile: PlaybackProfile
}
export type Source = {
  manualFallback?: boolean
  nextEpisode?: { episode: string; code: string; title: string }
  url: string
  next: number
  sources: number[]
}

/** A torrent the server ranked for a Casa without Real-Debrid. */
export type Torrent = {
  next: number
  magnet: string
  resolution?: number
  seeds?: number
  audio: string[]
  filename?: string
}
class NoSource extends Error {}
class PlaybackProblem extends Error {}
class TorrentOnly extends Error {
  constructor(readonly torrents: Torrent[]) {
    super('torrent_only')
  }
}
const problems: Record<string, string> = {
  preparing:
    'O Real-Debrid está preparando o arquivo. Tente novamente em instantes.',
  provider_denied: 'O Real-Debrid recusou o acesso da conta ou da rede.',
  provider_unavailable: 'O Real-Debrid não respondeu. Tente novamente.',
  invalid_key: 'A chave do Real-Debrid foi recusada. Atualize a chave na Casa.',
  addon_unavailable: 'As fontes de torrent não responderam. Tente novamente.',
  age_rating: 'Este título passa da classificação do perfil infantil.',
}

async function post(
  { household, film, shared, episode, person }: FilmPlayerProps,
  action: 'resolver' | 'posicao' | 'assistida',
  data: object,
) {
  const response = await fetch((shared ? '/api/casa/' : '/api/tv/') + action, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      household,
      film,
      episodeId: episode?.episodeId,
      season: episode?.season,
      episode: episode?.episode,
      ...data,
      ...(action === 'posicao' && !shared
        ? { person }
        : {
            session: shared?.session,
            attendees: shared?.viewers.map((v) => v.person) ?? [person],
          }),
    }),
    keepalive: action === 'posicao',
  })
  if (action === 'resolver' && response.status === 404) throw new NoSource()
  if (!response.ok && action === 'resolver') {
    const data = (await response.json().catch(() => null)) as {
      error: string
      torrents?: Torrent[]
    } | null
    if (data?.error === 'torrent_only' && Array.isArray(data.torrents))
      throw new TorrentOnly(data.torrents)
    if (data && Object.hasOwn(problems, data.error))
      throw new PlaybackProblem(problems[data.error])
  }
  if (!response.ok) throw new Error('Playback request failed')
  return response
}

function watched(video: HTMLVideoElement) {
  return video.duration > 0 && video.currentTime > video.duration * 0.9
}

async function reportViewing(
  props: FilmPlayerProps,
  viewers: readonly { person: string }[],
  index: number,
  day?: string,
  rating?: number,
) {
  const response = await post(props, 'assistida', {
    viewers: viewers.map(({ person }, i) => ({
      person,
      rating: i === index ? rating : undefined,
    })),
    day,
  })
  const { watched } = (await response.json()) as { watched: string }
  return watched
}

type Checkpoint = { position: number; revisions: number[]; completed?: boolean }

type Sample = { position: number; completed: boolean }

function samePoint(a: Sample, b: Sample | Checkpoint) {
  return a.position === b.position && a.completed === Boolean(b.completed)
}

function checkpointWriter(
  props: FilmPlayerProps,
  initial: Checkpoint,
  finish: (done: boolean) => void,
) {
  let saved = initial
  let pending: (Sample & { checkpoint: string }) | undefined
  let queued: Sample | undefined
  let failed: typeof pending

  async function send(sample: Sample, previous?: string) {
    const checkpoint =
      failed && samePoint(sample, failed)
        ? failed.checkpoint
        : crypto.randomUUID()
    const writing = { ...sample, checkpoint }
    pending = writing
    try {
      const response = await post(props, 'posicao', {
        position: sample.position,
        completed: props.episode && sample.completed,
        revisions: saved.revisions,
        checkpoint,
        previous,
      })
      const result = (await response.json()) as Checkpoint
      if (pending !== writing) return
      saved = { ...result, completed: sample.completed }
      failed = undefined
      if (props.episode) finish(sample.completed)
    } catch {
      if (pending !== writing) return
      failed = writing
    }
    pending = undefined
    const next = queued
    queued = undefined
    if (next && !samePoint(next, saved)) void send(next)
  }

  return (sample: Sample | undefined, exiting: boolean) => {
    // On exit Chrome can already have detached the media. Flush the last
    // confirmed seek even if the element can no longer supply a fresh sample.
    sample ??= queued
    if (!sample) return
    if (pending) {
      queued = undefined
      if (samePoint(sample, pending)) return
      // Start keepalive before the document disappears, even if the prior
      // POST has committed but its response has not reached this tab.
      if (exiting) void send(sample, pending.checkpoint)
      else queued = sample
    } else if (!samePoint(sample, saved)) void send(sample)
  }
}

function useCheckpoint(props: FilmPlayerProps) {
  const [finished, setFinished] = useState(false)
  const position = useRef(props.position / 1000)
  const write = useRef<ReturnType<typeof checkpointWriter> | undefined>(
    undefined,
  )
  async function restore() {
    if (write.current) return
    const saved = await post(props, 'posicao', {})
    const current = (await saved.json()) as Checkpoint
    position.current = current.position / 1000
    write.current = checkpointWriter(props, current, setFinished)
  }
  const save = useCallback((video: HTMLVideoElement, exiting = false) => {
    if (!video.readyState || video.error || video.seeking) {
      if (exiting) write.current?.(undefined, true)
      return
    }
    const completed = video.ended || watched(video)
    const ms = completed ? 0 : Math.round(video.currentTime * 1000)
    write.current?.({ position: ms, completed }, exiting)
  }, [])
  function rememberPosition(video: HTMLVideoElement) {
    position.current = video.currentTime
  }
  return { position, restore, save, rememberPosition, finished }
}

function useSource(
  props: FilmPlayerProps,
  restore: () => Promise<void>,
  remember: () => void,
) {
  const [source, setSource] = useState<Source>()
  const [failure, setFailure] = useState<{
    mediaFailed: boolean
    message?: string
    links?: ReturnType<typeof playbackLinks>
    torrents?: Torrent[]
  }>()
  const [pending, setPending] = useState(false)
  async function play(from: number, mediaFailed = false) {
    if (pending) return
    if (mediaFailed && source?.manualFallback) {
      setFailure({
        mediaFailed,
        message:
          'O navegador não conseguiu abrir este arquivo. Escolha outra fonte.',
      })
      return
    }
    setPending(true)
    setFailure(undefined)
    if (failure?.mediaFailed) setSource(undefined)
    try {
      const response = await post(props, 'resolver', {
        from,
        sources: true,
        audio: props.profile.preferredAudioLanguage,
        maxResolution: readMaxQuality(browserStorage()),
        browser: true,
        successor: props.episode ? true : undefined,
      })
      const next = (await response.json()) as Source
      await restore()
      remember()
      setSource(next)
    } catch (error) {
      if (error instanceof TorrentOnly)
        setFailure({
          mediaFailed,
          message:
            'Sem Real-Debrid na Casa, este título toca por torrent no app.',
          links: [appLink(playbackTarget(props))],
          torrents: error.torrents,
        })
      else if (error instanceof NoSource && mediaFailed && source)
        setFailure({
          mediaFailed,
          links: playbackLinks(playbackTarget(props), source.url),
        })
      else
        setFailure({
          mediaFailed,
          message:
            error instanceof PlaybackProblem
              ? error.message
              : error instanceof NoSource
                ? from
                  ? 'Nenhuma outra fonte disponível.'
                  : 'Nenhuma fonte disponível para este título.'
                : 'Não foi possível buscar a fonte. Tente novamente.',
        })
    }
    setPending(false)
  }
  return { source, pending, failure, play }
}

export function usePlayer(
  props: FilmPlayerProps,
  progress: (video: HTMLVideoElement) => void,
) {
  const { position, restore, save, rememberPosition, finished } =
    useCheckpoint(props)
  const [ended, setEnded] = useState(false)
  const current = useRef<HTMLVideoElement | null>(null)
  const selection = useRef<Selection>({})
  const resume = useRef(true)
  const { profile } = props
  const controls = useSource(props, restore, () => {
    const video = current.current
    if (video?.readyState && !video.error) {
      rememberPosition(video)
      resume.current = !video.paused
      rememberTracks(video, selection.current)
    }
  })
  const startEpisode = useEffectEvent(() => {
    if (props.episode) void controls.play(0)
  })
  useEffect(() => {
    startEpisode()
  }, [])
  function pause(video: HTMLVideoElement) {
    if (!video.readyState || video.error) return
    resume.current = !video.paused
    rememberPosition(video)
    save(video)
  }
  function track(video: HTMLVideoElement) {
    if (video.readyState) rememberPosition(video)
    if (watched(video)) save(video)
    if (!props.episode) progress(video)
  }
  const attach = useCallback(
    (video: HTMLVideoElement | null) => {
      current.current = video
      if (!video) return
      const detach = playbackTracks(video, profile, selection.current)
      const exit = () => save(video, true)
      const retry = () => save(video)
      window.addEventListener('beforeunload', exit)
      window.addEventListener('pagehide', exit)
      window.addEventListener('online', retry)
      return () => {
        window.removeEventListener('beforeunload', exit)
        window.removeEventListener('pagehide', exit)
        window.removeEventListener('online', retry)
        retry()
        current.current = null
        detach()
      }
    },
    [profile, save],
  )
  return {
    ...controls,
    video: () => current.current,
    finished,
    loaded(video: HTMLVideoElement) {
      video.currentTime = position.current
      if (resume.current) void video.play().catch(() => video.focus())
    },
    ended,
    end(video: HTMLVideoElement) {
      pause(video)
      setEnded(true)
      if (document.fullscreenElement === video) void document.exitFullscreen()
    },
    seeking: () => setEnded(false),
    started: () => {
      setEnded(false)
      resume.current = true
    },
    track,
    save: pause,
    attach,
  }
}

export function useViewing(props: FilmPlayerProps) {
  const reported = useRef(false)
  const [day, setDay] = useState<string>()
  const [index, setIndex] = useState(0)
  const viewers = props.shared?.viewers ?? [{ person: props.person, name: '' }]
  const [saving, setSaving] = useState(false)
  const [retry, setRetry] = useState(false)
  const [message, setMessage] = useState('')
  async function record(rating?: number) {
    setSaving(true)
    setRetry(false)
    try {
      const watched = await reportViewing(props, viewers, index, day, rating)
      if (props.episode) setMessage('Episódio visto.')
      else {
        if (rating) setIndex(index + 1)
        else setDay(watched)
        setMessage(rating ? 'Nota salva.' : 'Assistida registrada.')
      }
    } catch {
      setRetry(!rating)
      setMessage(
        rating
          ? 'Não foi possível salvar a nota.'
          : 'Não foi possível registrar a assistida.',
      )
    }
    setSaving(false)
  }
  function progress(video: HTMLVideoElement) {
    if (!reported.current && watched(video)) {
      reported.current = true
      void record()
    }
  }
  return {
    progress,
    message,
    retry,
    record,
    saving,
    viewer: day ? viewers[index] : undefined,
    skip: () => setIndex(index + 1),
  }
}

const COUNTDOWN = 10
export function useCountdown(
  next: NonNullable<Source['nextEpisode']>,
  autoplay: boolean,
  advance: (id: string) => void,
) {
  const [seconds, setSeconds] = useState(autoplay ? COUNTDOWN : 0)
  const consumed = useRef(false)
  const timer = useRef<number | undefined>(undefined)
  const cancel = useCallback(() => {
    window.clearInterval(timer.current)
    setSeconds(0)
  }, [])
  function start() {
    if (consumed.current) return
    consumed.current = true
    window.clearInterval(timer.current)
    advance(next.episode)
    document.getElementById(next.episode)?.scrollIntoView({ block: 'center' })
  }
  const expire = useEffectEvent(start)
  const running = seconds > 0
  useEffect(() => {
    if (!running) return
    let left = COUNTDOWN
    timer.current = window.setInterval(() => {
      if (--left === 0) expire()
      else setSeconds(left)
    }, 1000)
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') cancel()
    }
    window.addEventListener('keydown', escape)
    return () => {
      window.clearInterval(timer.current)
      window.removeEventListener('keydown', escape)
    }
  }, [running, cancel])
  return { seconds, cancel, start }
}

const languageNames: Record<string, string> = {
  'pt-BR': 'português',
  en: 'inglês',
  es: 'espanhol',
  fr: 'francês',
  de: 'alemão',
  it: 'italiano',
  ja: 'japonês',
  ko: 'coreano',
  zh: 'chinês',
  ru: 'russo',
  hi: 'hindi',
}
/** "1080p · áudio em português e inglês · 31 seeds". */
export function torrentLabel({ resolution, audio, seeds }: Torrent) {
  const names = audio.flatMap((a) => languageNames[a] ?? [])
  const last = names.pop()
  return [
    resolution === 2160 ? '4K' : resolution ? resolution + 'p' : undefined,
    last &&
      'áudio em ' + (names.length ? names.join(', ') + ' e ' + last : last),
    seeds !== undefined && seeds + (seeds === 1 ? ' seed' : ' seeds'),
  ]
    .filter(Boolean)
    .join(' · ')
}
