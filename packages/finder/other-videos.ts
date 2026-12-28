// The videos of a title's page (#3838, #4520), in the words and the order its
// clients share: the trailer, which comes with the page, and the others, which
// are asked for near the section.
import { youtubeId } from './youtube.ts'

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
  /** With the trailer there, which comes with the page. */
  othersFailed: 'Não deu para carregar os outros vídeos.',
  close: 'Fechar o vídeo',
} as const

/** The TV's own player of them (#4521), which the site does not load. */
export const TV_VIDEO = {
  opening: 'Abrindo o vídeo',
  play: 'Continuar',
  pause: 'Pausar',
  again: 'Tentar de novo',
  back: 'Voltar',
} as const

export const videoType = ({ type }: OtherVideo) => TYPES[type]

/** A card of the section. */
export type PageVideo = OtherVideo & {
  /** The trailer: the first card, and the largest. */
  readonly leads?: true
}

/** The section's cards, in order. The page has the trailer's link and no name
 * of its own for it, so the card says the title's. */
export function titleVideos({
  title,
  trailer,
  others,
}: {
  title: string
  trailer: string | null | undefined
  others: readonly OtherVideo[]
}): readonly PageVideo[] {
  if (!trailer) return others
  return [
    {
      link: trailer,
      name: title,
      type: 'trailer',
      language: 'pt',
      leads: true,
    },
    ...others.filter(({ link }) => link !== trailer),
  ]
}

/** The section before its list is read: the card of the trailer, which the
 * page has already, and what a failure of the others says. */
export function videosAtOnce(page: {
  title: string
  trailer: string | null | undefined
}) {
  const { failed, othersFailed } = OTHER_VIDEOS
  return {
    known: titleVideos({ ...page, others: [] }),
    words: {
      title: OTHER_VIDEOS.title,
      failed: page.trailer ? othersFailed : failed,
    },
  }
}

/** What a screen reader hears of a card, and of its player. */
export const videoLabel = (video: OtherVideo) =>
  `${video.name}, ${videoType(video)}`

/** YouTube's still of a video, 480 by 360 with the picture in its middle
 * 16:9: the one size every video has. */
export function videoStill(link: string) {
  const id = youtubeId(link)
  return id && `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
}

/** For a video that is gone YouTube still answers with a picture, this wide:
 * three grey dots. */
export const NO_STILL_WIDTH = 120
