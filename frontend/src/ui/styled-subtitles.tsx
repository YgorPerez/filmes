import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type JASSUB from 'jassub'
import {
  plainAlternative,
  type StyledSubtitle,
} from '@filmes/finder/web-player'
import {
  presetOf,
  type SubtitleAppearance,
} from '@filmes/finder/subtitle-appearance'
import { CueArea, CueLine, SubtitleCues, type CueRoom } from './subtitle-cue'
import { followDrawn } from './drawn-picture/drawn-cues'

type Props = {
  video: HTMLVideoElement
  subtitle: StyledSubtitle
  delay: number
  appearance: SubtitleAppearance
  room: CueRoom
  failed: (reason: string, language: string) => void
}

function seconds(time: string) {
  return time.split(':').reduce((total, n) => total * 60 + Number(n), 0)
}

type Line = { start: number; end: number; text: string; dialogue: boolean }

/** Keep the original ASS of signs, songs, drawings and typeset lines.
 * A custom appearance replaces only ordinary speech with the same cues
 * as a plain subtitle. The text also serves when libass is unavailable. */
function split(script: string, custom: boolean) {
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
      const text = body!.replace(/\{[^}]*\}/g, '').replace(/\\[Nnh]/g, ' ')
      if (text && !/\\p[1-9]/.test(body!))
        lines.push({ start: seconds(from!), end: seconds(to!), text, dialogue })
      return !custom || !dialogue
    })
    .join('\n')
  return { lines, styled }
}

function useClock(video: HTMLVideoElement, delay: number) {
  const [time, setTime] = useState(() => video.currentTime)
  useEffect(() => {
    const tick = () => setTime(video.currentTime)
    const stop = new AbortController()
    for (const event of ['timeupdate', 'seeking', 'seeked'])
      video.addEventListener(event, tick, stop)
    return () => stop.abort()
  }, [video])
  return time - delay / 1000
}

async function load(subtitle: StyledSubtitle, at: number, signal: AbortSignal) {
  if (subtitle.embedded) return subtitle.embedded.read(at, signal)
  const response = await fetch(subtitle.url, { signal })
  if (!response.ok) throw new Error('ass_script')
  return {
    script: await response.text(),
    fonts: undefined,
    fontFailure: undefined,
  }
}

async function checkFonts(fonts: Uint8Array[]) {
  // libass silently ignores a broken font and then guesses another face.
  // Validate locally, without installing a face or looking up fonts online.
  for (const font of fonts)
    await new FontFace('Finder', font.slice().buffer).load()
}

const loadRenderer = () => import('jassub')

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
  const renderer = useRef<JASSUB>(undefined)
  const fail = useEffectEvent(failed)
  const current = useEffectEvent(() => ({ script, delay }))
  useEffect(() => {
    const stop = new AbortController()
    const { signal } = stop
    const canvas = document.createElement('canvas')
    canvas.className = 'absolute inset-0 size-full object-contain'
    mount.current!.append(canvas)
    const error = () => {
      if (!signal.aborted) fail('ass_renderer')
    }
    const attach = async () => {
      if (fonts) {
        try {
          await checkFonts(fonts)
        } catch {
          if (!signal.aborted) fail('ass_font_invalid')
          return
        }
      }
      const { default: Renderer } = await loadRenderer()
      if (signal.aborted) return
      const r = new Renderer({
        canvas,
        fonts,
        subContent: current().script,
        queryFonts: false,
      })
      renderer.current = r
      r._worker.addEventListener('error', error, { signal })
      const timer = window.setTimeout(error, 15000)
      signal.addEventListener('abort', () => window.clearTimeout(timer))
      await r.ready
      window.clearTimeout(timer)
      if (signal.aborted) return
      r.timeOffset = -current().delay / 1000
      followDrawn(r, video, canvas, signal, error)
    }
    void attach().catch(error)
    return () => {
      stop.abort()
      canvas.remove()
      // A worker which failed during startup has already been reported.
      void renderer.current?.destroy().catch(() => undefined)
      renderer.current = undefined
    }
  }, [video, fonts])
  useEffect(() => {
    const r = renderer.current
    if (!r) return
    const stop = new AbortController()
    const update = async () => {
      await r.ready
      if (stop.signal.aborted) return
      r.timeOffset = -delay / 1000
      await r.renderer.setTrack(script)
      if (!stop.signal.aborted) await r.resize(true)
    }
    void update().catch(() => {
      if (!stop.signal.aborted) fail('ass_renderer')
    })
    return () => stop.abort()
  }, [script, delay])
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
  const { data, error } = useQuery({
    queryKey: ['subtitle-script', subtitle.url, at],
    queryFn: ({ signal }) => load(subtitle, at, signal),
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    placeholderData: keepPreviousData,
    structuralSharing: false,
  })
  // Lift only dialogue while the controls would cover it. The canvas
  // stays anchored to the picture even with a panel beside it.
  const custom = room.bottom > 0 || presetOf(appearance)?.id !== 'padrao'
  const { lines, styled } = useMemo(
    () => split(data?.script ?? '', custom),
    [data, custom],
  )
  const [broken, setBroken] = useState<string>()
  const readFailure =
    error &&
    (/^ass_(?:index|size|range|cluster|script)$/.test(error.message)
      ? error.message
      : 'ass_read')
  const fault =
    broken ??
    readFailure ??
    data?.fontFailure ??
    (data?.fonts?.length === 0 ? 'ass_no_fonts' : undefined)
  const report = useEffectEvent((reason: string) =>
    failed(reason, subtitle.language),
  )
  useEffect(() => {
    if (fault) report(fault)
  }, [fault])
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
    (line) =>
      (fault || (custom && line.dialogue)) &&
      line.start <= now &&
      now < line.end,
  )
  return (
    <>
      {data && !fault && (
        <Canvas
          video={video}
          film={room.film}
          script={styled}
          fonts={data.fonts}
          delay={delay}
          failed={setBroken}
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
