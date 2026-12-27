import type { ConvertedFile } from '@filmes/finder/converted-file'
import type { Asking } from './site'
import { fileSources, type Found, type NoSource, type Sources } from './sources'

// The debrid's converted version of what this TV did not open (#4026), after
// the files it might open as they are. What joins the converter's pieces is
// `converted-film.ts`, loaded only when a file gets here.

type Body = {
  /** What to hear, and what else will do. */
  audio: string
  fallback: string
  capabilities: { nativeContainers?: string[] }
} & Record<string, unknown>
export type Listing = (ask: Asking, body: Body) => Sources

/** Files in a row the converter gives nothing of before it is left alone: it
 * refuses some, and in an outage every one. */
const MOST = 3

type ToFilm = typeof import('./converted-film').convertedFilm
/** Whether the file plays here as it is, before it is tried: `ask` goes to the
 * converted version where there is one. */
export type Judge = (
  found: Found,
  detail: Found['detail'],
) => 'plays' | 'ask' | 'convert'

/** `film`: what plays a converted file here; a test brings its own. `judge`:
 * for a device whose limits are known (#4029); a browser tries each file. */
export function titleSources(
  ask: Asking,
  { fallback, ...body }: Body,
  film: () => Promise<ToFilm> = async () =>
    (await import('./converted-film')).convertedFilm,
  judge: Judge = () => 'plays',
): Sources {
  const files = fileSources(ask, body)
  const opensMkv = body.capabilities.nativeContainers?.includes('mkv')
  /** The best first, as they came. */
  const kept: Found[] = []
  let converting = false
  let asked = 0
  let never = false
  let end: NoSource | undefined

  async function converted(file: Found): Promise<Found | undefined> {
    const { download, debridRef, resolution, original } = file.converts
    const answer = await ask('conversao', { ...body, download, debridRef })
    if (answer?.status !== 200) {
      console.warn('TV page: conversion', answer?.status ?? 'no answer')
      return undefined
    }
    const wanted = body.audio === 'original' ? original : [body.audio]
    try {
      const play = (await film())(answer.body as ConvertedFile, {
        languages: [...wanted, fallback],
        resolution,
      })
      return play && { ...file, film: play }
    } catch (error) {
      // The part did not load: the file does not open, as any other.
      console.warn('TV page: conversion', (error as Error).name)
      return undefined
    }
  }
  /** Why nothing is left, once the files say that they are over. */
  function why({ error, tried }: NoSource): NoSource {
    if (error !== 'no_source' || tried === 0) return { error, tried }
    if (asked > 0) return { error: 'conversion', tried }
    return { error: never ? 'no_conversion' : error, tried }
  }

  return {
    async next() {
      for (;;) {
        while (converting && kept.length > 0 && asked < MOST) {
          asked += 1
          const found = await converted(kept.shift()!)
          if (found) return found
        }
        if (end) return why(end)
        if (converting && asked >= MOST)
          return { error: 'conversion', tried: asked }
        const found = await files.next()
        if ('error' in found) {
          end = found
          converting = true
          continue
        }
        never ||= found.converts.never
        const said = judge(found, found.detail)
        if (said !== 'plays') {
          const { download } = found.converts
          if (download && asked < MOST) {
            asked += 1
            const film = await converted(found)
            if (film) return film
          } else if (said === 'ask' && !download) return found
          continue
        }
        if (found.converts.download) kept.push(found)
        // The server puts what a browser does not open after all the rest.
        if (!found.converts.packed || opensMkv) return found
        converting = true
      }
    },
  }
}
