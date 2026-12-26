// A title's videos besides its trailer (#3838), in the words the site and the
// phone share. The TV has the trailer alone.

/** The engine's types of video. */
const TYPES = {
  trailer: 'Trailer',
  teaser: 'Teaser',
  clip: 'Cena',
  featurette: 'Especial',
  behindTheScenes: 'Bastidores',
  bloopers: 'Erros de gravação',
  openingCredits: 'Abertura',
  recap: 'Recapitulação',
  other: 'Vídeo',
} as const

/** A video, as the engine's `otherVideos` gives it. */
export type OtherVideo = {
  /** On YouTube, as the trailer's. */
  readonly link: string
  readonly name: string
  readonly type: keyof typeof TYPES
  readonly language: 'pt' | 'en'
}

export const OTHER_VIDEOS = {
  title: 'Vídeos',
  failed: 'Não deu para carregar os vídeos.',
  close: 'Fechar o vídeo',
} as const

export const videoType = ({ type }: OtherVideo) => TYPES[type]
