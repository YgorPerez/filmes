// Her two language lists (#3937): which audio and which subtitles start by
// themselves, and in what order. "Só estes" (`only…`) leaves no other language
// to start. The Android app has the same rule (LanguageLists.kt), and both
// tests read language-lists-golden.json. It imports nothing: the settings page
// reads it without the player.

export function languageBase(tag: string) {
  const code = tag.trim().toLowerCase().split(/[-_]/)[0]
  if (!code || code === 'und') return ''
  return /^[a-z]{3}$/.test(code) ? Intl.getCanonicalLocales(code)[0] : code
}

/** Whether the file says which language the track speaks. */
export const namesLanguage = (code?: string) =>
  !['', 'mul', 'zxx'].includes(languageBase(code ?? ''))

/** What the audio list is read from; a profile an older server or page kept
 * has only the pair. */
export type AudioLists = {
  audioLanguages?: readonly string[]
  onlyAudioLanguages?: boolean
  preferredAudioLanguage: string
  fallbackAudioLanguage: string
}

export type SubtitleLists = {
  subtitleLanguage: string
  subtitleFallbacks: readonly string[]
  onlySubtitleLanguages?: boolean
}

/** The languages a file is taken to speak. English that the server only guessed
 * is none on a title made in another language. */
export const spokenAudio = (
  file: { audio?: readonly string[]; assumedAudio?: boolean },
  original?: readonly string[],
) =>
  file.assumedAudio && !original?.some((tag) => sameLanguage(tag, 'en'))
    ? undefined
    : file.audio

const sameLanguage = (a: string, b: string) =>
  languageBase(a) === languageBase(b)

/** Her audio, in order, as Reprodução shows it: `original` is an item. */
export const audioList = (profile: AudioLists): readonly string[] =>
  profile.audioLanguages ?? [
    ...new Set([profile.preferredAudioLanguage, profile.fallbackAudioLanguage]),
  ]

/** Her subtitle languages, in order. */
export const subtitleList = (profile: SubtitleLists): readonly string[] => [
  profile.subtitleLanguage,
  ...profile.subtitleFallbacks,
]

/** What a play tells the server while only hers may start; undefined with "Só
 * estes" off. */
export const onlyAudio = (profile: AudioLists) =>
  profile.onlyAudioLanguages ? audioList(profile) : undefined

export const onlyOriginal = (accepted?: readonly string[]) =>
  accepted?.length === 1 && accepted[0] === 'original'

/** `profile` with `code` ahead of the others: what she picked for one viewing. */
export const withAudioFirst = <P extends AudioLists>(
  profile: P,
  code: string,
): P => ({
  ...profile,
  preferredAudioLanguage: code,
  audioLanguages: [
    code,
    ...audioList(profile).filter((other) => !sameLanguage(other, code)),
  ],
})

/** Her audio languages for one title, in order: `original` gives its place to
 * the languages the title was made in, none when nobody knows them. */
export function audioOrder(
  list: readonly string[],
  original: readonly string[] = [],
) {
  // The Cast receiver still runs on Chromium 68, before Array.flatMap.
  const codes: string[] = []
  for (const code of list) {
    if (code === 'original') codes.push(...original.filter(namesLanguage))
    else codes.push(code)
  }
  return codes.filter(
    (code, index) =>
      codes.findIndex((other) => sameLanguage(other, code)) === index,
  )
}

/** Whether audio in one of these languages may start by itself. Without a
 * language it does only with "Só estes" off. */
export const acceptsAudio = (
  profile: AudioLists,
  audio: readonly string[] | undefined,
  original?: readonly string[],
) =>
  !profile.onlyAudioLanguages ||
  audioOrder(audioList(profile), original).some((code) =>
    audio?.some((tag) => namesLanguage(tag) && sameLanguage(tag, code)),
  )

/** Which file of another height plays for want of the quality she has: one in
 * the language `asked`, of the profile or of a voice she picked, or in one of
 * the `known` originals. A profile that asks for the original takes no dub. The
 * Android player's `mayFallBack` is the same (#5978, #5985). */
export const mayFallBack = (
  audio: readonly string[] | undefined,
  asked: string | undefined,
  known: readonly string[] = [],
) =>
  known
    .concat(asked && asked !== 'original' ? [asked] : [])
    .some(
      (code) =>
        namesLanguage(code) &&
        audio?.some((tag) => namesLanguage(tag) && sameLanguage(tag, code)),
    )

/** `acceptsAudio` for a subtitle, a forced one too. */
export const acceptsSubtitle = (profile: SubtitleLists, language: string) =>
  !profile.onlySubtitleLanguages ||
  subtitleList(profile).some((code) => sameLanguage(language, code))
