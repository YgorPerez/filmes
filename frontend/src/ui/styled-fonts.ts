// The fonts of an ASS inside the file. They may be more than ten seconds of a
// slow link, so the film goes first: they are read only while it holds enough
// ahead, and the lines are drawn without them until they come (#6057).

import { useEffect, useEffectEvent, useState } from 'react'
import { readGap, spares, type StyledSubtitle } from '@filmes/finder/web-player'
import { heldUntil } from '@filmes/finder/playback-recovery'
import { pause } from '@filmes/finder/local-reading'

type FilmFonts = NonNullable<NonNullable<StyledSubtitle['embedded']>['fonts']>

/** How often it looks at how much of the film is ahead. */
const LOOK_MS = 500
/** Seconds of film ahead under which a reading under way stops. It started
 * with more (`spares`): the film may use some of it while the fonts come. */
const SHORT_SECONDS = 10

/** Whether the film needs the network for itself. */
const needsNetwork = (video: HTMLVideoElement) =>
  !spares(video) &&
  (video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA ||
    heldUntil(video.buffered, video.currentTime) - video.currentTime <
      SHORT_SECONDS)

/** Why the fonts did not come, by its kind only. */
function failureOf(error: unknown) {
  const { name, message } = error as Error
  if (name === 'TimeoutError') return 'ass_font_timeout'
  const kind = /^ass_(count|index|size|range)$/.exec(message)?.[1]
  return 'ass_font_' + (kind ?? 'read')
}

/** The network failed, which says nothing of the fonts. */
const mayCome = (reason: string) => /_(?:timeout|range|read)$/.test(reason)

/** One reading, which ends without the fonts when the film needs the network. */
async function readWhileSpared(
  video: HTMLVideoElement,
  fonts: FilmFonts,
  signal: AbortSignal,
) {
  const film = new AbortController()
  const look = setInterval(() => {
    if (needsNetwork(video)) film.abort()
  }, LOOK_MS)
  try {
    return await fonts.read(AbortSignal.any([signal, film.signal]))
  } catch (error) {
    if (film.signal.aborted && !signal.aborted) return undefined
    throw error
  } finally {
    clearInterval(look)
  }
}

/** The fonts once they are all here and good, reading them again after a
 * failure of the network, each time after a longer wait. */
async function readFonts(
  video: HTMLVideoElement,
  fonts: FilmFonts,
  signal: AbortSignal,
  missed: (reason: string) => void,
) {
  let turn = 0
  while (!signal.aborted) {
    while (!signal.aborted && !spares(video)) await pause(LOOK_MS, signal)
    if (signal.aborted) return
    const { held } = fonts
    try {
      const all = await readWhileSpared(video, fonts, signal)
      if (all) return all
    } catch (error) {
      if (signal.aborted) return
      const reason = failureOf(error)
      if (!mayCome(reason)) throw new Error(reason, { cause: error })
      missed(reason)
      if (fonts.held > held) turn = 0
      await pause(readGap(turn++), signal)
    }
  }
  return
}

/** libass silently ignores a broken font and then guesses another face. This
 * validates locally, without installing a face or looking up fonts online. */
async function check(fonts: Uint8Array[]) {
  if (!fonts.length) throw new Error('ass_no_fonts')
  try {
    await Promise.all(
      fonts.map((font) => new FontFace('Finder', font.slice().buffer).load()),
    )
  } catch (error) {
    throw new Error('ass_font_invalid', { cause: error })
  }
  return fonts
}

/** The fonts of `subtitle` when they are ready, or in `fault` why it cannot be
 * drawn as its authors made it. Neither while they are still to come, nor for a
 * subtitle that is a file of its own. They start once `wanted`. `failed` hears
 * each fault, and the first failure of the network. */
export function useFonts(
  video: HTMLVideoElement,
  { embedded }: StyledSubtitle,
  wanted: boolean,
  failed: (reason: string) => void,
) {
  const [came, setCame] = useState<{ ready?: Uint8Array[]; fault?: string }>({})
  const tell = useEffectEvent(failed)
  const source = embedded?.fonts
  const lacks = Boolean(embedded) && !source
  useEffect(() => {
    if (!wanted) return
    if (lacks) return tell('ass_no_fonts')
    if (!source) return
    const stop = new AbortController()
    const { signal } = stop
    let told = false
    const missed = (reason: string) => {
      if (!told) tell(reason)
      told = true
    }
    void readFonts(video, source, signal, missed)
      .then((fonts) => fonts && check(fonts))
      .then(
        (ready) => {
          if (ready && !signal.aborted) setCame({ ready })
        },
        ({ message }: Error) => {
          if (signal.aborted) return
          setCame({ fault: message })
          tell(message)
        },
      )
    return () => stop.abort()
  }, [video, source, lacks, wanted])
  return lacks ? { fault: 'ass_no_fonts' } : came
}
