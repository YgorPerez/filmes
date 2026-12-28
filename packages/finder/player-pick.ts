// A pick in Qualidade, Voz or Fonte that opens another file (#3914, spec
// #3911): what its button and the notice over the film say from the tap until
// it plays or fails, and which file may take the place of the one in play. The
// film goes on meanwhile. player-pick-golden.json holds the examples, which the
// Android port reads too.

import { languageInWords } from './language-flags.ts'
import { switchNotice } from './play-labels.ts'
import { qualityNotice, type qualityHas } from './quality-list.ts'
import {
  resolutionLabel,
  sourceNumber,
  type SourceDetail,
} from './source-details.ts'
import { languageBase, languageName, namesLanguage } from './subtitles.ts'

/** What she asked for or what plays: what is known of it. */
export type PickedFile = {
  /** The picture's height. Asked for, none is Automática. */
  quality?: number
  /** The voice's language. */
  language?: string
  /** The source's number. */
  source?: number
  /** The source whole, as the notice of a switch names it. */
  label?: string
}

export type PlayerPick = {
  /** Where she picked it. */
  kind: 'quality' | 'voice' | 'source'
  asked: PickedFile
  playing: PickedFile
}

/** `changed`: a file took over, of the quality asked for or a lower one.
 * `cancelled`: she tapped what plays. After `failed` or `cancelled` the film
 * goes on untouched. */
export type PickStage = 'asked' | 'changed' | 'failed' | 'cancelled'

/** The file that took over, in a pick of Qualidade: its height, and what
 * `qualityHas` says of the one she asked for. */
export type OpenedPick = {
  quality?: number
  has?: ReturnType<typeof qualityHas>
}

export type PickTold = {
  /** What the button of Qualidade says, or in a pick of Voz, that one's;
   * none when nobody knows the voice that plays. */
  button?: string
  /** The loading mark is on the button, and the notice stays. */
  changing: boolean
  notice: string
}

/** What the button of Qualidade says of a height. */
export const qualityButton = (height?: number) =>
  height === undefined ? 'Auto' : resolutionLabel(height)

const voiceInWords = (tag: string) => languageInWords(languageBase(tag))

const capital = (text: string) =>
  text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1)

/** What she asked for: by itself, and after "Mudando para". */
function askedFor({ kind, asked }: PlayerPick) {
  if (kind === 'source') {
    const name = sourceNumber(asked.source!)
    return { name, to: 'a ' + name }
  }
  if (kind === 'voice') {
    const to = voiceInWords(asked.language!)
    return { name: capital(to), to }
  }
  if (asked.quality !== undefined) {
    const name = resolutionLabel(asked.quality)
    return { name, to: name }
  }
  return { name: 'A qualidade automática', to: 'a qualidade automática' }
}

/** What plays goes on. */
function goesOn({ kind, playing }: PlayerPick) {
  const { quality, language, source } = playing
  if (kind === 'source' && source !== undefined)
    return `Continua na ${sourceNumber(source)}.`
  if (kind === 'voice' && language)
    return `Continua em ${voiceInWords(language)}.`
  if (kind === 'quality' && quality !== undefined)
    return `Continua em ${resolutionLabel(quality)}.`
  return 'O filme continua.'
}

function changedNotice(
  { kind, asked }: PlayerPick,
  { quality, has = 'hers' }: OpenedPick,
) {
  if (kind === 'source')
    return switchNotice({
      kind,
      label: asked.label ?? sourceNumber(asked.source!),
    })
  if (kind === 'voice')
    return switchNotice({
      kind: 'audio',
      label: languageName(languageBase(asked.language!)),
    })
  return (
    qualityNotice(asked.quality, quality, has) ??
    `Tocando em ${quality === undefined ? 'outra qualidade' : resolutionLabel(quality)}.`
  )
}

/** What the player says of `pick` now. */
export function pickTold(
  pick: PlayerPick,
  stage: PickStage,
  opened: OpenedPick = {},
): PickTold {
  const button = ({ quality, language }: PickedFile) =>
    pick.kind === 'voice'
      ? language && languageName(languageBase(language))
      : qualityButton(quality)
  switch (stage) {
    case 'asked':
      return {
        button: button(pick.asked),
        changing: true,
        notice: `Mudando para ${askedFor(pick).to}…`,
      }
    case 'changed':
      return {
        button: button(pick.kind === 'quality' ? opened : pick.asked),
        changing: false,
        notice: changedNotice(pick, opened),
      }
    case 'failed':
      return {
        button: button(pick.playing),
        changing: false,
        notice: `${askedFor(pick).name} não abriu. ${goesOn(pick)}`,
      }
    case 'cancelled':
      return {
        button: button(pick.playing),
        changing: false,
        notice: goesOn(pick),
      }
  }
}

/** The quality kept for the title once a pick is at `stage`: the one she
 * `asked` for, until a lower one `opened` in its place, or nothing of it opened
 * or she left it, which gives back the one `before` (#3916). A tap on the
 * quality that plays asks for that one. */
export const choiceAfter = <T>(
  stage: PickStage,
  asked: T,
  before: T,
  opened = asked,
): T => {
  if (stage === 'changed') return opened
  return stage === 'asked' ? asked : before
}

/** How long a pick has to open a file, whatever is waited for: the server's
 * answer, one file or several (#3916). Then the film goes on as `failed`. A
 * file that got ready by then still takes over, and is the last one tried. */
export const PICK_LIMIT_MS = 60_000
/** How long one file of them has, when others may come after it. */
export const PICK_FILE_LIMIT_MS = 20_000
/** How long one that gets ready beside the film with a decoder of its own may
 * show no picture, when another is left to try (#4808): the app's alone. Here
 * the time includes a converter's or a torrent's start, and a file that ran out
 * of it is not tried again. */
export const PICK_SILENT_LIMIT_MS = 10_000

// A rank can change on refresh. Without an ID only this listing's row
// is known to have been refused.
export class RestrictedFiles extends Set<string> {
  private rows = new WeakSet<SourceDetail>()

  refuse(file: SourceDetail) {
    if (file.fileId) this.add(file.fileId)
    else this.rows.add(file)
  }

  excludes(file: SourceDetail) {
    return file.fileId ? this.has(file.fileId) : this.rows.has(file)
  }

  override clear() {
    super.clear()
    this.rows = new WeakSet()
  }
}

/** Known matches first, then copies whose language needs confirmation.
 * Keep the resolver order inside a group and try each identity once. */
export function pickQueue(
  choices: SourceDetail[],
  blocked: RestrictedFiles,
  wanted?: string,
) {
  const seen = new Set<string | SourceDetail>()
  const matches: SourceDetail[] = []
  const unknown: SourceDetail[] = []
  for (const file of choices) {
    if (blocked.excludes(file)) continue
    if (!wanted || file.audio?.some((tag) => languageBase(tag) === wanted))
      matches.push(file)
    else if (!file.audio?.some(namesLanguage)) unknown.push(file)
  }
  return matches.concat(unknown).filter((file) => {
    const key = file.fileId || file
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function pictureHeight(
  videoWidth: number,
  videoHeight: number,
  label = 0,
) {
  // A release is named by the 16:9 frame around its picture, so a widescreen
  // one has fewer lines than its name: 1920x800 is 1080p. The frame may be
  // cropped, or narrow as a DVD's (704x304 in 480p), and the 2K of cinemas is
  // 7% wider. The closest qualities, 480p and 576p, are 96 lines apart.
  const lines = Math.max(videoHeight, Math.round(videoWidth * 0.5625))
  return lines > label - 88 && lines < label * 1.07 ? label : lines
}

export function matchesQuality(expected?: number, measured?: number) {
  return !expected || !measured || measured === expected
}

export function matchesPick(
  { next, fileId }: Pick<SourceDetail, 'next' | 'fileId'>,
  found: { next: number; fileId?: string; sourceDetails?: SourceDetail[] },
) {
  const listed = found.sourceDetails?.find((file) => file.next === found.next)
  return (
    (fileId ? found.fileId === fileId : found.next === next) &&
    (!listed?.fileId || !found.fileId || listed.fileId === found.fileId)
  )
}

/** Why one file did not open, when another one may. */
const NOT_THIS_FILE = ['no_source', 'file_stalled', 'voice_unavailable']

/** The time a pick has over a film (#3916), which stands still while the debrid says
 * that it downloads the file (#4669). A look that tells nothing counts. */
export function pickClock(ms: number, over: () => void) {
  let left = ms
  let began = Date.now()
  let ended = false
  const end = () => {
    clearTimeout(timer)
    timer = undefined
    ended = true
  }
  const ends = () => {
    end()
    over()
  }
  let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(ends, left)
  return {
    hold() {
      if (timer === undefined) return
      clearTimeout(timer)
      timer = undefined
      left -= Date.now() - began
    },
    go() {
      if (timer !== undefined || ended) return
      began = Date.now()
      // The time may be over already: a device that slept runs what was due in any
      // order.
      timer = setTimeout(ends, Math.max(0, left))
    },
    end,
  }
}

/** Keep the first preparing copy in reserve until the others have had
 * their turn. The enclosing pick owns the time (`pickClock`). */
export class PickRecovery {
  private preparing?: SourceDetail

  private readonly signal: AbortSignal
  private readonly blocked: RestrictedFiles

  constructor(signal: AbortSignal, blocked: RestrictedFiles) {
    this.signal = signal
    this.blocked = blocked
  }

  /** Whether the file is waited for before any other copy: the debrid downloads one
   * at a time (#4669). */
  holds(file: SourceDetail, reason?: string) {
    return reason === 'preparing' && file.toFetch === true
  }

  /** Only a file failure allows another copy. */
  refused(file: SourceDetail, reason?: string) {
    if (this.signal.aborted) return false
    if (reason === 'preparing') this.preparing ??= file
    else if (reason === 'file_restricted') this.blocked.refuse(file)
    else if (reason && !NOT_THIS_FILE.includes(reason)) return false
    return true
  }

  async recheck(waiting: (file: SourceDetail) => void) {
    const file = this.preparing
    if (!file || this.signal.aborted || this.blocked.excludes(file)) return
    this.preparing = undefined
    waiting(file)
    await this.wait()
    if (!this.signal.aborted) return file
  }

  /** A quality request has no single file until the resolver answers. */
  wait() {
    const signal = this.signal
    return new Promise<void>((done) => {
      if (signal.aborted) return done()
      const timer = setTimeout(finish, 10_000)
      function finish() {
        clearTimeout(timer)
        signal.removeEventListener('abort', finish)
        done()
      }
      signal.addEventListener('abort', finish)
    })
  }
}
