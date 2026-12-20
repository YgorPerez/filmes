import type { LocalService } from './local-service.ts'

type Track = { language: string; vtt: string }
type Reading = {
  done: boolean
  track?: Track
  noTrack?: boolean
  speech?: number[][]
  audio?: string
  streams?: number
  videoFps?: number
}

export async function listenTo(
  service: LocalService,
  src: string,
  signal: AbortSignal,
  scene?: { language: string; scene: string },
  fetcher: typeof fetch = fetch,
): Promise<Reading | null> {
  if (service.kind !== 'motor') return null
  const query = new URLSearchParams({ src, ...scene })
  // A separate path keeps old Motors from silently decoding the first audio stream.
  const path = scene ? 'filmes/listen?' : 'filmes/embedded?'
  const response = await fetcher(service.base + path + query, {
    cache: 'no-store',
    signal,
  })
  return response.ok ? (response.json() as Promise<Reading>) : null
}

/** Waits `ms`, or less when `signal` aborts. */
export function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), {
      once: true,
    })
  })
}

/** Only embedded text is shared by file. Ignore legacy first-stream speech. */
export async function readLocally(
  service: LocalService,
  src: string,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
  poll = 15000,
) {
  while (!signal.aborted) {
    const read = await listenTo(service, src, signal, undefined, fetcher)
    if (typeof read?.done !== 'boolean' || signal.aborted) return
    if (read.done)
      return read.track?.vtt ? read.track : read.noTrack ? false : undefined
    await pause(poll, signal)
  }
}
