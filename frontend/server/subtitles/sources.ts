// The subtitle sources after Stremio's OpenSubtitles v3 (map #1932, #1956),
// asked in this order when v3 has nothing in the profile's language; the
// first that has a subtitle answers. A source without its key gives none.
import { downloadOpenSubtitles, openSubtitlesCom } from './opensubtitles-com'
import type { Offer, SubtitleQuery } from './opensubtitles-v3'
import { downloadSubdl, subdl } from './subdl'
import { downloadSubsource, subsource } from './subsource'

export type NextSource = {
  name: string
  /** The prefix of its offers' `source` (`subdl:<id>`), whose file
   * `download` fetches. */
  scheme: string
  find(
    query: SubtitleQuery,
    language: string,
    signal: AbortSignal,
  ): Promise<Offer[]>
  download(source: string, signal: AbortSignal): Promise<string | null>
}

export const NEXT_SOURCES: readonly NextSource[] = [
  {
    name: 'opensubtitles.com',
    scheme: 'opensubtitles',
    find: openSubtitlesCom,
    download: downloadOpenSubtitles,
  },
  { name: 'subdl', scheme: 'subdl', find: subdl, download: downloadSubdl },
  {
    name: 'subsource',
    scheme: 'subsource',
    find: subsource,
    download: downloadSubsource,
  },
]

/** A source's file, whichever source it is: v3's are addresses. */
export async function downloadSource(
  source: string,
  signal: AbortSignal,
): Promise<string | null> {
  const scheme = /^([a-z]+):/.exec(source)?.[1] ?? ''
  const next = NEXT_SOURCES.find((s) => s.scheme === scheme)
  if (next) return next.download(source, signal)
  const reply = await fetch(source, { signal })
  return reply.ok ? reply.text() : null
}
