// A pick in Qualidade, Voz or Fonte that opens another file (#3914, spec
// #3911): what its button and the notice over the film say from the tap until
// it plays or fails, and which file may take the place of the one in play. The
// film goes on meanwhile. player-pick-golden.json holds the examples, which the
// Android port reads too.

import { languageInWords } from './language-flags.ts'
import { switchNotice } from './play-labels.ts'
import { qualityNotice, type qualityHas } from './quality-list.ts'
import { resolutionLabel, sourceNumber } from './source-details.ts'
import { languageBase, languageName } from './subtitles.ts'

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

/** Whether a file of the height `opened` may take the place of the one in
 * play once she asked for `asked`: the qualities are tried downwards from it
 * (`fallbackTiers`), and stop at the one in play. */
export function takesOver(asked?: number, opened?: number, playing?: number) {
  if (asked === undefined || opened === asked) return true
  const down = (height = 0) => (height > asked ? Infinity : asked - height)
  return down(opened) < down(playing)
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
