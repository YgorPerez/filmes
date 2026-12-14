// The words of what she watched outside the Diário (#1681, map #1676): the
// Feed's Sessão picks and the page of a film she watched.

import { ratingText } from './ds/nota'

export const WATCHED = {
  /** A Sessão's film on the Feed's timeline. */
  pick: {
    /** After "Ana viu": the night of the Sessão. */
    on: (date: string) => `numa Sessão em ${date}`,
    see: 'Curtir e comentar',
  },
  /** A film's facts under its poster: her Nota, or the year. */
  rating: ratingText,
  ratingLabel: (n: number) => `nota ${ratingText(n)}`,
  /** The badge of a mark someone reacted to. */
  reactions: (hearts: number, comments: number) =>
    [
      hearts > 0 && `${hearts} ${hearts === 1 ? 'curtida' : 'curtidas'}`,
      comments > 0 &&
        `${comments} ${comments === 1 ? 'comentário' : 'comentários'}`,
    ]
      .filter(Boolean)
      .join(' e '),
} as const
