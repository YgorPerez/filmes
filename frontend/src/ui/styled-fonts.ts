// The fonts of an ASS inside the file. They may be more than ten seconds of a
// slow link, so the film goes first: they are read only while it holds enough
// ahead, and the lines are drawn without them until they come (#6057).

import { useEffect, useEffectEvent, useState } from 'react'
import { readGap, type StyledSubtitle } from '@filmes/finder/web-player'
import { heldUntil } from '@filmes/finder/playback-recovery'
import { readingRests } from '@filmes/finder/media-reading'
import { pause } from '@filmes/finder/local-reading'

type FilmFonts = NonNullable<NonNullable<StyledSubtitle['embedded']>['fonts']>

/** How often it looks at how much of the film is ahead. */
const LOOK_MS = 500
/** Seconds of film ahead from which a reading starts, and under which it stops:
 * the film may use some of them while the fonts come. */
const SPARE_SECONDS = 20
const SHORT_SECONDS = 10
/** Under this a film is about to run dry, even one that can hold no more. It
 * is less than any browser's buffer takes of a film it can play: hls.js, cut
 * down to 9 s, says it rests from 3 s on. */
const LEAST_SECONDS = 3
/** Seconds a film with less than `SHORT_SECONDS` goes on before it counts as
 * fed by its link: with nothing coming it would have run out by then. */
const FED_SECONDS = 10

/** Seconds of film ahead: none when it stands, no limit when all is here.
 * Chrome works `buffered` out of a plain file from its bytes, as if each second
 * took the same: 10 MiB of fonts before the first picture count as 23 s of a
 * small film. `lead` is their share of the file. */
function ahead(video: HTMLVideoElement, lead: number) {
  const { buffered, currentTime, currentSrc, duration } = video
  if (video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return 0
  const plain = !currentSrc.startsWith('blob:')
  // The browser asks for nothing now, and what it tells is only a guess.
  if (plain && readingRests(video)) return Infinity
  const told = heldUntil(buffered, currentTime)
  const until = plain ? (told - lead * duration) / (1 - lead) : told
  return until >= duration - 1 ? Infinity : until - currentTime
}

/** Whether the film can lend its link to the fonts. A film the page feeds may
 * never hold 20 s, nor 10 s: the browser's buffer has a size in bytes. */
function lender(video: HTMLVideoElement, lead: number) {
  let since = performance.now()
  function look() {
    const held = ahead(video, lead)
    const now = performance.now()
    if (!held || held >= SHORT_SECONDS) since = now
    const full = held >= LEAST_SECONDS && readingRests(video)
    return { held, full, fed: now - since >= FED_SECONDS * 1000 }
  }
  return {
    spares() {
      const { held, full, fed } = look()
      return held >= SPARE_SECONDS || (full && (held >= SHORT_SECONDS || fed))
    },
    runsShort() {
      const { held, full } = look()
      return held < SHORT_SECONDS && !full
    },
  }
}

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
  runsShort: () => boolean,
  fonts: FilmFonts,
  signal: AbortSignal,
) {
  const film = new AbortController()
  const look = setInterval(() => {
    if (runsShort()) film.abort()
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

/** Waits until the film can lend its link, unless the fonts need none. */
async function spared(
  film: ReturnType<typeof lender>,
  fonts: FilmFonts,
  signal: AbortSignal,
) {
  while (!signal.aborted && !fonts.here && !film.spares())
    await pause(LOOK_MS, signal)
}

/** The fonts once they are all here and good, reading them again after a
 * failure of the network, each time after a longer wait. */
async function readFonts(
  video: HTMLVideoElement,
  fonts: FilmFonts,
  signal: AbortSignal,
  missed: (reason: string) => void,
) {
  const film = lender(video, fonts.lead)
  let turn = 0
  while (!signal.aborted) {
    await spared(film, fonts, signal)
    if (signal.aborted) return
    const { held } = fonts
    try {
      const all = await readWhileSpared(() => film.runsShort(), fonts, signal)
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
      .then((ready) => {
        if (ready && !signal.aborted) setCame({ ready })
      })
      .catch(({ message }: Error) => {
        if (signal.aborted) return
        setCame({ fault: message })
        tell(message)
      })
    return () => stop.abort()
  }, [video, source, lacks, wanted])
  return lacks ? { fault: 'ass_no_fonts' } : came
}
