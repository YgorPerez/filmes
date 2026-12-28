import type { ThemePreference } from './viewer-theme'
import type { KeptAppearance } from './subtitle-appearance.ts'
import { EDIT_PROFILE } from './you-words.ts'

/** Shared scopes for the web, phone and TV. */
export const SETTINGS = {
  menu: 'Configurações',
  withoutPin:
    'Sem PIN, qualquer pessoa da Casa abre este perfil inteiro, vê o que é privado e grava nele.',
  withPin: 'Este perfil pede um PIN de quatro dígitos para abrir na Casa.',
  pinAccess: 'Para mudar o PIN, confirme a sua Conta.',
  /** In a profile someone else opened, where the PIN never changes. */
  pinOwner: 'O PIN só muda com o login do Google de quem é dono do perfil.',

  profile: {
    title: EDIT_PROFILE.label,
    lead: 'Avatar, áudio, legendas e reprodução acompanham este perfil em todos os aparelhos.',
  },
  /** Only a phone signs in as a person (#2102). */
  account: {
    title: 'Sua Conta',
    lead: 'Seu Perfil, Listas, Diário, Amigos e Estatísticas.',
  },
  device: {
    title: 'Este aparelho',
    lead: 'Qualidade máxima e armazenamento valem para todos os perfis só neste aparelho.',
  },
  /** Of the profile in use, on every device of hers (#2930). */
  reports: {
    title: 'Relatórios de falha',
    lead: 'Quando um título não abre ou algo quebra, o Finder manda um relatório ao nosso servidor, com o título, o arquivo, o aparelho e os últimos passos, para a gente repetir a falha e consertar. Só a administração lê, e ele é apagado em 30 dias.',
    switch: 'Mandar relatórios de falha sozinho',
    on: 'Ligado em todos os seus aparelhos.',
    off: 'Desligado em todos os seus aparelhos. O botão Relatar problema continua funcionando.',
    more: 'O que vai em um relatório',
    failed: 'Não deu para mudar agora. Confira a conexão e tente de novo.',
    /** The strip about the policy that announced them. */
    see: 'Ver ou desligar',
    seen: 'Entendi',
  },
  household: {
    title: 'Minha Casa',
    lead: 'Pessoas, serviços e permissões valem para toda a Casa. Só um Dono pode administrar.',
  },
} as const

/** A Pessoa's playback preferences, as the engine's `PlaybackProfile`. */
export type PlaybackPreferences = {
  theme?: ThemePreference
  animeAudio?: string
  animeVoices?: Readonly<Record<string, string>>
  preferredAudioLanguage: string
  fallbackAudioLanguage: string
  /** Her audio in order, `original` or a language (#3937); a profile kept by
   * an app or a page from before has only the pair above. */
  audioLanguages?: readonly string[]
  /** "Só estes" of each list: no other language starts by itself. */
  onlyAudioLanguages?: boolean
  onlySubtitleLanguages?: boolean
  subtitleLanguage: string
  subtitleFallbacks: readonly string[]
  autoplay: boolean
  autoSkip: boolean
  hideSpoilers?: boolean
  maxResolution: number
  subtitlesOnlyWhenAudioDiffers: boolean
  subtitleAutosync: boolean
} & KeptAppearance

type OldAudio = 'preferredAudioLanguage' | 'fallbackAudioLanguage'

/** What the app sends when she changes `profile`: all of it but the names an
 * app from before reads. The server draws them from the fields of today, and
 * one read before an earlier save of hers would undo it (#3936). With no list,
 * an older server's profile, the pair is all it has of her audio. */
export function playbackToSave({
  subtitleSize: _size,
  subtitleStyle: _style,
  preferredAudioLanguage,
  fallbackAudioLanguage,
  ...profile
}: PlaybackPreferences): Omit<PlaybackPreferences, OldAudio> &
  Partial<Pick<PlaybackPreferences, OldAudio>> {
  return profile.audioLanguages
    ? profile
    : { ...profile, preferredAudioLanguage, fallbackAudioLanguage }
}

/** Editar perfil on the site (#2961): her Avatar, her PIN and the theme, or
 * those of a Pessoa she keeps. Here, and not in the site's `paths.ts`,
 * which every page loads. */
export const MY_PROFILE_PATH = '/voce/perfil'
/** Where a profile someone else opened has the switches of its Perfil, which
 * its Conta's own page has otherwise (#3671). */
export const BORROWED_SWITCHES = `${MY_PROFILE_PATH}#perfil`
export const myProfilePathOf = (person?: string) =>
  MY_PROFILE_PATH + personQuery(person)

/** Reprodução on the site, hers or that of a Pessoa she keeps. */
export const audioProfilePathOf = (person?: string) =>
  '/reproducao' + personQuery(person)

const personQuery = (person?: string) =>
  person === undefined ? '' : `?pessoa=${encodeURIComponent(person)}`

type Options = readonly (readonly [string, string])[]

/** The engine's `AUDIO_LANGUAGES`, named in Portuguese. */
export const LANGUAGES: Options = [
  ['pt-BR', 'Português (Brasil)'],
  ['en', 'Inglês'],
  ['es', 'Espanhol'],
  ['fr', 'Francês'],
  ['de', 'Alemão'],
  ['it', 'Italiano'],
  ['ja', 'Japonês'],
  ['ko', 'Coreano'],
  ['zh', 'Chinês'],
  ['ru', 'Russo'],
  ['hi', 'Hindi'],
  ['ar', 'Árabe'],
]

export const ANIME_AUDIO: Options = [
  ['default', 'Seguir a preferência geral'],
  ['dubbed', 'Dublado no idioma das legendas'],
  ['subtitled', 'Legendado com áudio original'],
]

export const PREFERRED_AUDIO: Options = [
  ['original', 'Áudio original'],
  ...LANGUAGES,
]

/** Nomes de título (#4187): the words of the choice of the names a profile
 * reads, on the site, the phone and the TV. */
export const TITLE_NAMES = {
  title: 'Nomes dos títulos',
  lead: 'Valem para filmes e séries, em todos os aparelhos deste perfil. Quando falta o nome escolhido, aparece o original. No automático, o segundo nome é o romaji em animes e o original nos demais títulos. Se o principal for original ou romaji, o segundo será o brasileiro.',
  main: 'Nome principal',
  second: 'Segundo nome',
} as const

export const MAIN_NAME_OPTIONS: Options = [
  ['brazilian', 'Brasileiro'],
  ['english', 'Inglês'],
  ['original', 'Original'],
  ['romaji', 'Romaji'],
]

export const SECOND_NAME_OPTIONS: Options = [
  ['automatic', 'Automático'],
  ...MAIN_NAME_OPTIONS,
  ['none', 'Nenhum'],
]

export const THEME_OPTIONS: Options = [
  ['system', 'Seguir o aparelho'],
  ['light', 'Claro'],
  ['dark', 'Escuro'],
]

/** The words of each preference, on the site, the phone and the TV. */
export const PLAYBACK_LABELS = {
  theme: 'Tema no celular e na web',
  animeAudio: 'Áudio de animes',
  audioLanguages: 'Idiomas do áudio, em ordem',
  addAudioLanguage: 'Adicionar idioma de áudio',
  onlyAudioLanguages: 'Só estes: nenhum outro áudio começa sozinho',
  subtitleLanguages: 'Idiomas das legendas, em ordem',
  addSubtitleLanguage: 'Adicionar idioma de legenda',
  onlySubtitleLanguages: 'Só estes: nenhuma outra legenda começa sozinha',
  subtitlesOnlyWhenAudioDiffers:
    'Só mostrar legendas quando o áudio não estiver no meu idioma',
  subtitleAutosync:
    'Sincronizar automaticamente as legendas feitas para outra versão do vídeo',
  autoplay: 'Reproduzir o próximo episódio automaticamente',
  hideSpoilers: 'Ocultar spoilers de episódios que ainda não vi',
  autoSkip: 'Pular aberturas e resumos automaticamente',
} as const

export const PLAYBACK_SWITCHES = [
  ['onlyAudioLanguages', PLAYBACK_LABELS.onlyAudioLanguages],
  ['onlySubtitleLanguages', PLAYBACK_LABELS.onlySubtitleLanguages],
  ['autoplay', PLAYBACK_LABELS.autoplay],
  [
    'subtitlesOnlyWhenAudioDiffers',
    PLAYBACK_LABELS.subtitlesOnlyWhenAudioDiffers,
  ],
] as const

/** Her languages in order, as one line. */
export const languagesLine = (list: readonly string[]) =>
  list.map((code) => optionLabel(PREFERRED_AUDIO, code)).join(', ')

/** The label of a value, or the value itself when it is not listed. */
export const optionLabel = (options: Options, value: string) =>
  options.find(([v]) => v === value)?.[1] ?? value

/** Auto follows the device. A profile or the current film can lower its limit. */
export const PLAYBACK_QUALITIES = [
  { value: '0', label: 'Auto' },
  { value: '2160', label: 'Até 4K' },
  { value: '1080', label: 'Até 1080p' },
  { value: '720', label: 'Até 720p' },
] as const

/** The highest resolution this device asks for. Each device keeps its own:
 * Android in its preferences, the web in the browser. */
export const MAX_QUALITIES = [
  [2160, '4K (2160p)'],
  [1080, 'Full HD (1080p)'],
  [720, 'HD (720p)'],
  [480, 'SD (480p)'],
] as const
export const DEFAULT_MAX_QUALITY = 2160

const QUALITY_KEY = 'finder-max-quality'

/** The browser's storage, or nothing where there is none or reading it
 * throws (a private window, blocked site data, the server). */
export function browserStorage() {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>

/** This browser's maximum quality; a stored value that is not offered, or a
 * storage that throws, reads as the default. */
export function readMaxQuality(storage: Storage | undefined) {
  try {
    const stored = Number(storage?.getItem(QUALITY_KEY))
    return MAX_QUALITIES.some(([v]) => v === stored)
      ? stored
      : DEFAULT_MAX_QUALITY
  } catch {
    return DEFAULT_MAX_QUALITY
  }
}

export function saveMaxQuality(storage: Storage | undefined, value: number) {
  if (!MAX_QUALITIES.some(([v]) => v === value)) return false
  try {
    storage?.setItem(QUALITY_KEY, String(value))
    return storage?.getItem(QUALITY_KEY) === String(value)
  } catch {
    return false
  }
}
