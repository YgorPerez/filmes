// The index of the file a page plays (#5464), by whoever gives the page its
// bytes: the engine on this computer, the Motor's relay, which every installed
// one has, the Extensão, or the file's own host when it takes ranges and lets a
// page read them.
import { neutralLink, readsLink } from './extension.ts'
import {
  fileReferences,
  type FileReferences,
  type ReadFile,
} from './file-lines.ts'
import { openLocal, type LocalService } from './local-service.ts'

/** What of the source that plays says where its bytes are (`Source`). */
type Playing = {
  url: string
  file?: string
  local?: boolean
  /** A debrid's link, whose host lets no page read it. */
  converted?: unknown
}

type Reach = {
  motor: () => Promise<LocalService | null>
  signal: AbortSignal
  fetcher?: typeof fetch
}

const RANGE_MS = 15_000

/** Ranges of the file at `url`, after what the player asks for. */
const rangesOf =
  (url: string, { signal, fetcher = fetch }: Reach): ReadFile =>
  async (from, to) => {
    const stop = new AbortController()
    const reply = await fetcher(url, {
      headers: { range: `bytes=${from}-${to - 1}` },
      priority: 'low',
      signal: AbortSignal.any([
        signal,
        stop.signal,
        AbortSignal.timeout(RANGE_MS),
      ]),
    })
    if (reply.status !== 206) {
      // The body may be the whole film.
      stop.abort()
      throw new Error(`no range ${reply.status}`)
    }
    return new Uint8Array(await reply.arrayBuffer())
  }

async function* addresses(
  source: Playing,
  { motor }: Reach,
): AsyncGenerator<string, void, void> {
  const url = source.file ?? source.url
  if (source.local && !source.file) {
    yield url
    return
  }
  if (!url.startsWith('https:') && !url.startsWith('http:')) return
  const service = await motor().catch(() => null)
  if (service?.kind === 'motor' && url.startsWith('https:'))
    yield await openLocal(service, { url })
  if (!source.converted) yield url
  else if (readsLink(url)) yield neutralLink(url)
}

/** The file's own times to lay a subtitle on; `unreadable` when nobody gives
 * the page its bytes. It never throws. */
export async function referencesOf(
  source: Playing,
  reach: Reach,
): Promise<Omit<FileReferences, 'why'> & { why?: string }> {
  for await (const url of addresses(source, reach)) {
    try {
      return await fileReferences(rangesOf(url, reach))
    } catch {
      // No CORS, no ranges or no answer in time: the next address may do. When
      // none does, `unreadable` is what the caller logs.
      if (reach.signal.aborted) break
    }
  }
  return { references: [], why: 'unreadable' }
}
