import { starsLabel } from './stars.ts'

// Contar como foi (#2958, map #2937 D30): what the phone and the TV read and
// send of it, and the words the site says too. The films are posters; one is
// tapped, then each Presente's stars.

/** A film of the screen: its poster, or its title in the poster's place. */
export type TellFilm = {
  id: string
  title: string
  year?: number
  poster?: string
}

export type TellLevel = 'liked' | 'neutral' | 'disliked'

/** What one Presente thought: a Nota, 1 to 10 as stored, or a Relato. */
export type TellAnswer = { person: string; rating?: number; level?: TellLevel }

/** An episode of a show, as the choice of the last one says it. */
export type TellEpisode = { episode: string; label: string }

export type TellForm = {
  /** It was told before: sending it corrects it. */
  told?: true
  kind?: 'show'
  /** The Cartaz's films, then the ones that left it in a redo. */
  films: TellFilm[]
  earlier: TellFilm[]
  /** What starts chosen: the film told, or tonight's; null is "não vimos
   * nada", absent is nothing yet. */
  film?: TellFilm | null
  people: (TellAnswer & {
    name: string
    /** She holds this phone. */
    you?: true
    /** She gave it herself on Como foi, about `film`: said as hers. */
    own?: true
  })[]
  /** Of each show, the episodes and the one the night starts at. */
  shows?: Record<string, { start?: string; episodes: TellEpisode[] }>
  upTo?: string
  /** The Como foi link of each other Presente. */
  links?: { person: string; name: string; url: string }[]
}

/** What the screen sends. */
export type Told = {
  film: string | null
  answers: TellAnswer[]
  upTo?: string
  correct?: true
}

export const TELL = {
  title: 'Contar como foi',
  correct: 'Corrigir o que contei',
  film: (alone: boolean) => (alone ? 'O que você viu?' : 'O que vocês viram?'),
  /** Over the film chosen: it goes back to the posters. */
  change: 'Trocar',
  other: (show: boolean) => (show ? 'Outra série' : 'Outro filme'),
  search: 'Título ou ID do IMDb',
  earlier: (n: number) => `Também passaram pela lista (${n})`,
  nothing: (alone: boolean) => (alone ? 'Não vi nada' : 'Não vimos nada'),
  reactions: (alone: boolean) =>
    alone ? 'O que você achou?' : 'O que cada um achou?',
  you: 'Você',
  ratingUnknown: 'Não sei a nota',
  levels: {
    liked: 'Gostou',
    neutral: 'Neutro',
    disliked: 'Não gostou',
  } satisfies Record<TellLevel, string>,
  /** Her own Nota from Como foi, kept as hers (#1074). */
  theirOwn: (name: string, rating: number) =>
    `${name} deu ${starsLabel(rating)} pelo Como foi.`,
  /** Another film over a Nota Como foi wrote (#1452): hers goes. `film` is
   * the one she rated, `chosen` what is recorded. */
  dropsTheirOwn: (
    name: string,
    rating: number,
    film: string | null,
    chosen: string,
  ) =>
    `${name} deu ${starsLabel(rating)}${film ? ` a ${film}` : ''} pelo Como foi; gravar com ${chosen} apaga essa nota.`,
  episode: 'Último episódio visto',
  submit: 'Gravar e fechar a Sessão',
  correctSubmit: 'Gravar a correção',
  submitting: 'Salvando…',
  /** Over each Presente's Como foi link. */
  links: 'Cada um dá a nota',
} as const
