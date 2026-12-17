/** What the subtitles need from the bytes of the file the browser plays
 * (#1945): the Motor on this computer reads its speech and its embedded
 * text track, and the player sends the server only those timings and that
 * text, never the video nor the audio. The server then aligns a subtitle no
 * text matches to the speech, and syncs to or translates from the track.
 * The Android app does the same from the audio it plays (SpeechSpans.kt,
 * EmbeddedText.kt). */

import { useEffect, useEffectEvent } from 'react'
import type { LocalService } from './local-service.ts'

/** What the server asks the player's local server to read. */
export type LocalNeed = 'speech' | 'embedded'

/** What the Motor read of a file, once `done`. */
export type Listened = {
  done: boolean
  speech?: [number, number][]
  track?: { language: string; vtt: string }
  noTrack?: boolean
}

/** The Motor's reading of the file at `src`: null where it reads none
 * (Stremio's service, a Motor without ffmpeg or older than #1945). */
export async function listenTo(
  service: LocalService,
  src: string,
  fetcher: typeof fetch = fetch,
): Promise<Listened | null> {
  if (service.kind !== 'motor') return null
  const query = new URLSearchParams({ src })
  try {
    const response = await fetcher(service.base + 'filmes/listen?' + query, {
      cache: 'no-store',
    })
    if (!response.ok) return null
    const read = (await response.json()) as Listened
    return {
      done: read.done === true,
      speech: Array.isArray(read.speech) ? read.speech : undefined,
      track: read.track?.vtt ? read.track : undefined,
      noTrack: read.noTrack === true,
    }
  } catch {
    return null
  }
}

/** What goes to the server of what the Motor read, for what it asked; null
 * when there is nothing to send. */
export function readingToSend(needs: readonly LocalNeed[], read: Listened) {
  const out: {
    speech?: [number, number][]
    embedded?: Listened['track'] | false
  } = {}
  if (needs.includes('speech') && read.speech?.length) out.speech = read.speech
  if (needs.includes('embedded')) {
    if (read.track) out.embedded = read.track
    else if (read.noTrack) out.embedded = false
  }
  return Object.keys(out).length ? out : null
}

/** How long the player waits before asking the Motor again: the speech
 * comes in seconds, the track once the whole file was read. */
const LISTEN_POLL = 15_000

/** Waits `ms`, or less when `signal` aborts. */
function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), {
      once: true,
    })
  })
}

/** Asks the Motor until it read the file, then hands `send` what the server
 * asked for. Nothing when the Motor reads nothing. */
export async function readLocally(
  service: LocalService,
  src: string,
  needs: readonly LocalNeed[],
  send: (reading: NonNullable<ReturnType<typeof readingToSend>>) => unknown,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
  poll = LISTEN_POLL,
) {
  for (;;) {
    const read = await listenTo(service, src, fetcher)
    if (signal.aborted || !read) return
    if (read.done) {
      const reading = readingToSend(needs, read)
      if (reading) await send(reading)
      return
    }
    await pause(poll, signal)
    if (signal.aborted) return
  }
}

/** Reads, once per file the player shows, what the server asked of it
 * (`needs`), through the Motor `motor` finds, and `send`s it. */
export function useLocalReading(
  file: string | undefined,
  src: string | undefined,
  needs: readonly LocalNeed[] | undefined,
  motor: () => Promise<LocalService | null>,
  send: (reading: NonNullable<ReturnType<typeof readingToSend>>) => unknown,
) {
  const deliver = useEffectEvent(send)
  const find = useEffectEvent(motor)
  const wanted = needs?.join(',') ?? ''
  useEffect(() => {
    if (!file || !src || !wanted) return
    const stop = new AbortController()
    const asked = wanted.split(',') as LocalNeed[]
    void find()
      .then((service) => {
        if (service && !stop.signal.aborted)
          return readLocally(service, src, asked, deliver, stop.signal)
      })
      .catch(() => undefined)
    return () => stop.abort()
  }, [file, src, wanted])
}
