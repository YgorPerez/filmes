// The subtitle sources after Stremio's OpenSubtitles v3 (map #1932, #1956),
// asked in this order when v3 has nothing in the profile's language; the
// first that has a subtitle answers. A source without its key gives none.
import { downloadOpenSubtitles, openSubtitlesCom } from './opensubtitles-com'
import type { Offer, SubtitleQuery } from './opensubtitles-v3'
import { downloadSubdl, subdl } from './subdl'
import { downloadSubsource, subsource } from './subsource'

export type NextSource = {
  name: string
  find(
    query: SubtitleQuery,
    language: string,
    signal: AbortSignal,
  ): Promise<Offer[]>
}

export const NEXT_SOURCES: readonly NextSource[] = [
  { name: 'opensubtitles.com', find: openSubtitlesCom },
  { name: 'subdl', find: subdl },
  { name: 'subsource', find: subsource },
]

const DOWNLOADS: Record<
  string,
  (source: string, signal: AbortSignal) => Promise<string | null>
> = {
  opensubtitles: downloadOpenSubtitles,
  subdl: downloadSubdl,
  subsource: downloadSubsource,
}

/** A source's file, whichever source it is: v3's are addresses. */
export async function downloadSource(
  source: string,
  signal: AbortSignal,
): Promise<string | null> {
  const scheme = /^([a-z]+):/.exec(source)?.[1] ?? ''
  const download = DOWNLOADS[scheme]
  if (download) return download(source, signal)
  const reply = await fetch(source, { signal })
  return reply.ok ? reply.text() : null
}
