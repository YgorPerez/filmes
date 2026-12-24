// The subtitle sources after Stremio's OpenSubtitles v3 (map #1932, #1956),
// asked in this order when v3 has nothing in the profile's language; the
// first that has a subtitle answers. A source without its key gives none.
import { successful } from '../outside-failure'
import {
  downloadOpenSubtitles,
  openSubtitlesCom,
  type LoginReader,
} from './opensubtitles-com'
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
  download(
    source: string,
    signal: AbortSignal,
    login?: LoginReader,
  ): Promise<string | null>
  /** Its terms let a file be kept only for the Casa that downloaded it
   * (map #2650). */
  perCasa?: true
}

export const NEXT_SOURCES: readonly NextSource[] = [
  {
    name: 'opensubtitles.com',
    scheme: 'opensubtitles',
    find: openSubtitlesCom,
    download: downloadOpenSubtitles,
    perCasa: true,
  },
  { name: 'subdl', scheme: 'subdl', find: subdl, download: downloadSubdl },
  {
    name: 'subsource',
    scheme: 'subsource',
    find: subsource,
    download: downloadSubsource,
  },
]

/** Stremio's OpenSubtitles v3, asked before the next ones. */
export const V3 = 'v3'

const nextOf = (source: string) => {
  const scheme = /^([a-z]+):/.exec(source)?.[1] ?? ''
  return NEXT_SOURCES.find((s) => s.scheme === scheme)
}

/** The name of the source a file comes from. */
export const sourceName = (source: string) => nextOf(source)?.name ?? V3

/** Whether a file from `source` is kept only for the Casa that downloaded
 * it: OpenSubtitles.com's (map #2650). */
export const keptPerCasa = (source: string) => nextOf(source)?.perCasa === true

/** A source's file, whichever source it is: v3's are addresses. `login` is
 * the Casa's OpenSubtitles account, which pays an OpenSubtitles.com one. */
export async function downloadSource(
  source: string,
  signal: AbortSignal,
  login?: LoginReader,
): Promise<string | null> {
  const next = nextOf(source)
  if (next) return next.download(source, signal, login)
  return successful(await fetch(source, { signal })).text()
}
