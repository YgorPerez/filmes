import { eligibleChallenger, speaks } from '@filmes/finder/playback-lifecycle'
import {
  ConversionFailures,
  convertedQuality,
  type ConvertedFile,
} from '@filmes/finder/converted-file'
import { languageBase } from '@filmes/finder/subtitles'
import { CONVERTED_TYPE } from '../mp4-fragments'
import { JoinedFilm } from './joined-film'
import { type Found, voiceName } from './sources'
import type { Troubles } from './trouble'

// A converted file as the page of a TV plays it (#4026), with its languages.
// The page loads this, and what it brings, only for a file that needs it.

/** The converter's old codes, which Chromium 68 does not turn into the ones
 * the rest goes by. */
const OLD: Record<string, string> = {
  chi: 'zh',
  cze: 'cs',
  dut: 'nl',
  fre: 'fr',
  ger: 'de',
  gre: 'el',
  per: 'fa',
  rum: 'ro',
  slo: 'sk',
}
const baseOf = (code: string) =>
  languageBase(OLD[code.trim().toLowerCase()] ?? code)

const plays = () =>
  typeof MediaSource !== 'undefined' &&
  MediaSource.isTypeSupported(CONVERTED_TYPE)

/** Undefined where the page cannot feed it to a `<video>`. `languages`: what
 * to hear, the first one it has. */
export function convertedFilm(
  about: ConvertedFile,
  {
    failures = new ConversionFailures(),
    languages,
    resolution,
    trouble,
    patience,
    works,
    yielded,
  }: {
    failures?: ConversionFailures
    languages: string[]
    resolution?: number
    trouble: Troubles
    /** How long the converter has for its first film; none says the usual. */
    patience?: () => number | undefined
    /** It gave film. */
    works?: () => void
    /** It is about to be lost, only for another copy to have its turn. */
    yielded?: () => void
  },
): Found['film'] {
  const spoken = about.audio.map(({ language }) => baseOf(language))
  if (!plays() || spoken.length === 0) return undefined
  const file = { ...about, quality: convertedQuality(resolution) }
  const wanted = languages
    .map((language) => spoken.indexOf(baseOf(language)))
    .find((index) => index >= 0)
  let at = wanted ?? 0
  /** The language it was heard in, until the other one gives film. */
  let before: number | undefined
  let reply: ((ok: boolean) => void) | undefined
  const selected = () => (reply ? (before ?? at) : at)
  function confirm(ok: boolean) {
    const applied = reply
    reply = undefined
    before = undefined
    applied?.(ok)
  }
  let joined: JoinedFilm | undefined
  const track = (index: number) => file.audio[index]!.track
  function turn(to: number) {
    at = to
    joined?.hear(track(to))
  }
  return {
    start(video, from, lost) {
      joined = new JoinedFilm(
        video,
        file,
        { track: track(at), at: from / 1000 },
        {
          works: () => {
            confirm(true)
            works?.()
          },
          lost: (gaveTurn) => {
            if (before === undefined) {
              if (gaveTurn) yielded?.()
              return lost()
            }
            const back = before
            turn(back)
            confirm(false)
          },
          failures,
          trouble,
          patience,
        },
      )
    },
    standby(candidate, cap, ms) {
      if (canConvert(candidate, cap, spoken[selected()]!)) joined?.standby(ms)
    },
    stop: () => joined?.stop(),
    voices: {
      names: spoken.map(voiceName),
      languages: spoken,
      on: selected,
      language: () => spoken[selected()]!,
      hear(to, applied) {
        if (to === at || !file.audio[to]) return
        reply = applied
        before ??= at
        turn(to)
      },
    },
  }
}

/** Only a viable alternative may shorten the current wait. */
function canConvert(
  { converts, detail }: Found,
  cap: number | undefined,
  language: string,
) {
  const { audio, assumedAudio, ambiguousAudio } = detail
  return (
    converts.packed &&
    converts.download &&
    !converts.never &&
    eligibleChallenger(detail, cap) &&
    !assumedAudio &&
    !ambiguousAudio &&
    speaks(audio, language)
  )
}
