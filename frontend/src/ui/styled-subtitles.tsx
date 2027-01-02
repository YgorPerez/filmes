import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type JASSUB from 'jassub'
import fallbackFont from 'jassub/dist/default.woff2?url'
import {
  assUnread,
  plainAlternative,
  readGap,
  type usePlayer,
  type StyledSubtitle,
} from '@filmes/finder/web-player'
import type { SubtitleAppearance } from '@filmes/finder/subtitle-appearance'
import { pause } from '@filmes/finder/local-reading'
import { CueArea, CueLine, SubtitleCues, type CueRoom } from './subtitle-cue'
import { followDrawn } from './drawn-picture/drawn-cues'
import { useFonts } from './styled-fonts'

type Props = {
  video: HTMLVideoElement
  subtitle: StyledSubtitle
  delay: number
  appearance: SubtitleAppearance
  room: CueRoom
  failed: PlayerControls['styledFailed']
}

function seconds(time: string) {
  return time.split(':').reduce((total, n) => total * 60 + Number(n), 0)
}

type PlayerControls = ReturnType<typeof usePlayer>
type Line = { start: number; end: number; text: string; dialogue: boolean }

/** Keep the original ASS of signs, songs, drawings and typeset lines. Ordinary
 * speech leaves it for the same cues as a plain subtitle, in her look, Padrão
 * too (#3944). The text also serves when libass is unavailable. */
function split(script: string) {
  const lines: Line[] = []
  const styled = script
    .split(/\r?\n/)
    .filter((row) => {
      const event =
        /^Dialogue:\s*[^,]*,([^,]+),([^,]+),([^,]*),(?:[^,]*,){5}(.*)$/i.exec(
          row,
        )
      if (!event) return true
      const [, from, to, style, body] = event
      const dialogue =
        /^(?:default|main|dialog(?:ue)?|normal|fala)(?:$|[\s_-])/i.test(
          style!,
        ) && !/\\(?:pos|move|org|[Kk]|an|p\d|t\(|clip|fad|[1-4]?c&)/.test(body!)
      const text = body!
        .replace(/\{[^}]*\}/g, '')
        .replace(/\\[Nn]/g, '\n')
        .replaceAll('\\h', ' ')
      if (text && !/\\p[1-9]/.test(body!))
        lines.push({ start: seconds(from!), end: seconds(to!), text, dialogue })
      return !dialogue
    })
    .join('\n')
  return { lines, styled }
}

function useClock(video: HTMLVideoElement, delay: number) {
  const [time, setTime] = useState(() => video.currentTime)
  useEffect(() => {
    const tick = () => setTime(video.currentTime)
    video.addEventListener('timeupdate', tick)
    video.addEventListener('seeking', tick)
    video.addEventListener('seeked', tick)
    return () => {
      video.removeEventListener('timeupdate', tick)
      video.removeEventListener('seeking', tick)
      video.removeEventListener('seeked', tick)
    }
  }, [video])
  return time - delay / 1000
}

type Script = { script: string }

const readFailureOf = ({ message }: Error) =>
  /^ass_(?:index|size|range|cluster|script)$/.test(message)
    ? message
    : 'ass_read'

async function load(
  subtitle: StyledSubtitle,
  at: number,
  signal: AbortSignal,
): Promise<Script> {
  if (subtitle.embedded) return subtitle.embedded.read(at, signal)
  const response = await fetch(subtitle.url, { signal })
  if (!response.ok) throw new Error('ass_script')
  return { script: await response.text() }
}

const loadRenderer = () => import('jassub')

/** What draws, and the fonts it was given. */
type Drawing = { renderer: JASSUB; fonts?: Uint8Array[] }

/** Draws the script over `video` until what it returns is called. */
function draw({
  video,
  drawing,
  mount,
  current,
  fail,
}: {
  video: HTMLVideoElement
  /** Holds the one that draws, for a change of script, fonts or delay. */
  drawing: { current: Drawing | undefined }
  mount: HTMLElement
  current: () => { script: string; delay: number; fonts?: Uint8Array[] }
  fail: (reason: string) => void
}) {
  const stop = new AbortController()
  const { signal } = stop
  const canvas = document.createElement('canvas')
  canvas.className = 'absolute inset-0 size-full object-contain'
  mount.append(canvas)
  const error = () => {
    if (!signal.aborted) fail('ass_renderer')
  }
  const attach = async () => {
    const { default: Renderer } = await loadRenderer()
    if (signal.aborted) return
    const { script, fonts } = current()
    const r = new Renderer({
      canvas,
      fonts,
      subContent: script,
      queryFonts: false,
      // Without a name here, JASSUB reads this font by itself, as a draw lacks
      // one, and draws nothing again when it comes (#6114).
      defaultFont: 'liberation sans',
    })
    drawing.current = { renderer: r, fonts }
    r._worker.addEventListener('error', error, { signal })
    const timer = window.setTimeout(error, 15000)
    signal.addEventListener('abort', () => window.clearTimeout(timer))
    await r.ready
    window.clearTimeout(timer)
    if (signal.aborted) return
    r.timeOffset = -current().delay / 1000
    const drawAgain = followDrawn(r, video, canvas, signal, error)
    await r.renderer.addFonts([fallbackFont])
    drawAgain()
  }
  void attach().catch(error)
  return () => {
    stop.abort()
    canvas.remove()
    // A worker which failed during startup has already been reported.
    void drawing.current?.renderer.destroy().catch(() => undefined)
    drawing.current = undefined
  }
}

function Canvas({
  video,
  script,
  fonts,
  delay,
  failed,
  film,
}: {
  film?: CueRoom['film']
  video: HTMLVideoElement
  script: string
  fonts?: Uint8Array[]
  delay: number
  failed: (reason: string) => void
}) {
  const mount = useRef<HTMLDivElement>(null)
  const drawing = useRef<Drawing>(undefined)
  const fail = useEffectEvent(failed)
  const current = useEffectEvent(() => ({ script, delay, fonts }))
  useEffect(
    () =>
      draw({
        video,
        drawing,
        mount: mount.current!,
        current: () => current(),
        fail: (reason) => fail(reason),
      }),
    [video],
  )
  useEffect(() => {
    const now = drawing.current
    if (!now) return
    const r = now.renderer
    const stop = new AbortController()
    const update = async () => {
      await r.ready
      if (stop.signal.aborted) return
      r.timeOffset = -delay / 1000
      // The lines were drawn in the font libass has until theirs came.
      if (fonts && now.fonts !== fonts) {
        now.fonts = fonts
        await r.renderer.addFonts(fonts)
      }
      if (stop.signal.aborted) return
      await r.renderer.setTrack(script)
      if (!stop.signal.aborted) await r.resize(true)
    }
    void update().catch(() => {
      if (!stop.signal.aborted) fail('ass_renderer')
    })
    return () => stop.abort()
  }, [script, delay, fonts])
  return (
    <div
      ref={mount}
      aria-hidden="true"
      style={
        film && {
          top: film.top,
          bottom: film.bottom,
          left: film.left,
          right: film.right,
        }
      }
      className="pointer-events-none absolute inset-0 z-[1]"
    />
  )
}

/** Reads the script and says each fault as it happens: a read that failed, each
 * time, but those of the network once until one works; and nothing of the reads
 * that come after the drawing failed. */
function useFaults(
  subtitle: StyledSubtitle,
  failed: Props['failed'],
  setBroken: (reason: string) => void,
) {
  // A read may end after the player drew again: it tells the latest one.
  const latest = useRef(failed)
  useEffect(() => {
    latest.current = failed
  }, [failed])
  const told = useRef<{ drawing?: boolean; read?: true }>({})
  /** The tries the network failed since the last that worked, and when the
   * next may go. They outlast a read: each 15 s of film starts another. */
  const missed = useRef({ turns: 0, until: 0 })
  const [unread, setUnread] = useState<string>()
  const say = (reason: string) =>
    latest.current(reason, subtitle, !told.current.read)
  return {
    /** Why the last read failed, when the network did it: it goes on trying. */
    unread,
    read: async (at: number, signal: AbortSignal) => {
      const left = missed.current.until - performance.now()
      if (left > 0) await pause(left, signal)
      signal.throwIfAborted()
      let script: Script
      try {
        script = await load(subtitle, at, signal)
      } catch (error) {
        if (signal.aborted) throw error
        const reason = readFailureOf(error as Error)
        const turn = missed.current.turns
        if (assUnread(reason)) {
          const until = performance.now() + readGap(turn)
          missed.current = { turns: turn + 1, until }
          setUnread(reason)
        }
        if (!told.current.drawing && !(assUnread(reason) && turn)) say(reason)
        throw error
      }
      missed.current = { turns: 0, until: 0 }
      setUnread(undefined)
      told.current.read = true
      return script
    },
    /** Fonts that did not come, or do not serve. */
    fontsFailed: (reason: string) => {
      if (!told.current.drawing) say(reason)
    },
    drawingFailed: (reason: string) => {
      told.current.drawing = true
      setBroken(reason)
      say(reason)
    },
  }
}

export default function StyledSubtitles({
  video,
  subtitle,
  delay,
  appearance,
  room,
  failed,
}: Props) {
  const now = useClock(video, delay)
  // A read covers thirty seconds, fifteen more than the next refresh.
  const at = subtitle.embedded ? Math.max(0, Math.floor(now / 15) * 15) : 0
  const [broken, setBroken] = useState<string>()
  const { read, unread, fontsFailed, drawingFailed } = useFaults(
    subtitle,
    failed,
    setBroken,
  )
  const { data, error } = useQuery({
    queryKey: ['subtitle-script', subtitle.url, at],
    queryFn: ({ signal }) => read(at, signal),
    gcTime: 0,
    staleTime: Infinity,
    // `read` waits before it tries again.
    retry: (_, error) => assUnread(readFailureOf(error)),
    retryDelay: 0,
    placeholderData: keepPreviousData,
    structuralSharing: false,
  })
  // The lines come first: they are a few KB.
  const fonts = useFonts(video, subtitle, Boolean(data), fontsFailed)
  // The controls lift only the dialogue. The canvas stays anchored to the
  // picture even with a panel beside it.
  const { lines, styled } = useMemo(() => split(data?.script ?? ''), [data])
  const readFailure = unread ?? (error && readFailureOf(error))
  const fault = broken ?? readFailure ?? fonts.fault
  // Read the fallback's cues without selecting it in the browser. A native
  // selection would make the player reconsider its automatic styled choice.
  const findTrack = useMemo(
    () => (element: HTMLVideoElement) => plainAlternative(element, subtitle),
    [subtitle],
  )
  useEffect(() => {
    if (!readFailure) return
    const tracks = video.textTracks
    const activated = new Set<TextTrack>()
    function loadPlain() {
      const track = findTrack(video)
      if (track?.mode === 'disabled') {
        activated.add(track)
        track.mode = 'hidden'
      }
    }
    loadPlain()
    tracks.addEventListener('addtrack', loadPlain)
    return () => {
      tracks.removeEventListener('addtrack', loadPlain)
      for (const track of activated)
        if (track.mode === 'hidden') track.mode = 'disabled'
    }
  }, [readFailure, findTrack, video])
  if (readFailure)
    return (
      <SubtitleCues
        findTrack={findTrack}
        video={video}
        appearance={appearance}
        room={room}
        sample={false}
      />
    )
  const plain = lines.filter(
    (line) => (fault || line.dialogue) && line.start <= now && now < line.end,
  )
  return (
    <>
      {data && !fault && (
        <Canvas
          video={video}
          film={room.film}
          script={styled}
          fonts={fonts.ready}
          delay={delay}
          failed={drawingFailed}
        />
      )}
      {plain.length > 0 && (
        <CueArea appearance={appearance} room={room}>
          {plain.map((line) => (
            <CueLine key={line.start + '-' + line.text} appearance={appearance}>
              {line.text}
            </CueLine>
          ))}
        </CueArea>
      )}
    </>
  )
}
