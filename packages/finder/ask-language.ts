// "Só estes" is on and nothing of the title in her audio plays (#3940): the
// question before any other language does. The server alone asks it, in its
// answer (`accepted-audio.ts`): the site, the app and the page of a TV show it.

import { voiceLanguage } from './language-lines.ts'
import {
  audioOrder,
  languageBase,
  namesLanguage,
  spokenAudio,
} from './language-lists.ts'
import {
  inSentence,
  noun,
  OTHER_LANGUAGE,
  short,
  sources,
} from './playback-recovery.ts'

type File = {
  audio?: readonly string[]
  /** `audio` is only a guess. */
  assumedAudio?: boolean
}
type Asking = {
  /** Her audio, in order. */
  list: readonly string[]
  /** What the title was made in, when somebody knows. */
  original?: readonly string[]
  episode?: boolean
  /** How many files in her languages did not open. */
  tried?: number
  /** At least one file was blocked before the player could open it. */
  restricted?: boolean
  /** What the check found, only where this device uses the converter. */
  converter?: 'up' | 'down' | 'unknown' | 'late'
}

/** One answer to the question. With no `code`, any language plays. */
export type OfferedLanguage = { code?: string; label: string }
export type AskedLanguage = { message: string; languages: OfferedLanguage[] }

const basesOf = (tags: readonly string[]) =>
  tags.filter(namesLanguage).map(languageBase)

/** The languages of `files` that are not hers, the original first, and any
 * language where a file does not say its own. */
function offered(
  files: readonly File[],
  { list, original = [] }: Asking,
): OfferedLanguage[] {
  const made = basesOf(original)
  const hers = basesOf(audioOrder(list, original))
  const spoken = files.map((file) => basesOf(spokenAudio(file, original) ?? []))
  const found = new Set(spoken.flat().filter((code) => !hers.includes(code)))
  const codes = new Set([...made.filter((code) => found.has(code)), ...found])
  return [
    ...[...codes].map((code) => ({
      code,
      label: voiceLanguage(code, original),
    })),
    ...(spoken.some((said) => !said.length) ? [{ label: OTHER_LANGUAGE }] : []),
  ]
}

/** "em alemão, italiano ou inglês". */
function wanted({ list, original = [] }: Asking) {
  const names = audioOrder(list, original).map((code) =>
    short(inSentence(code)),
  )
  const [first, ...others] = new Set(names)
  const parts = first ? ['em ' + first, ...others] : []
  // Nobody knows which one it is.
  if (list.includes('original') && !original.some(namesLanguage))
    parts.push('no idioma original')
  const last = parts.pop()
  return parts.length ? `${parts.join(', ')} ou ${last}` : last
}

/** Her language is not what is missing (#5131). */
export const converterNote = {
  up: '',
  unknown:
    ' Não conseguimos verificar o conversor do Real-Debrid. Tente de novo em instantes.',
  late: ' Ainda estamos verificando o conversor do Real-Debrid. Tente de novo em instantes.',
  down: ' O conversor do Real-Debrid está fora do ar: tente de novo em alguns minutos.',
}

/** The question about `files`, the best first; none when they have nothing
 * to offer. */
export function askLanguage(
  files: readonly File[],
  asking: Asking,
): AskedLanguage | undefined {
  const languages = offered(files, asking)
  if (!languages.length) return undefined
  const { episode, tried = 0, converter } = asking
  const title = noun(episode)
  const audio = wanted(asking)
  const why = asking.restricted
    ? `O serviço de debrid bloqueou pelo menos um arquivo. Nenhuma das fontes disponíveis nos seus idiomas abriu.`
    : tried
      ? `Tentamos ${sources(tried)} deste ${title} com áudio ${audio} e nenhuma abriu.${converter ? converterNote[converter] : ''}`
      : `Não achamos este ${title}${audio ? ` com áudio ${audio}` : ' nos seus idiomas'}.`
  return {
    message: `${why} Quer assistir em outro idioma, só neste ${title}?`,
    languages,
  }
}
