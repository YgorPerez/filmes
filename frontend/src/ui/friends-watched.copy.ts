// The words of "Amigos que viram" on the film page (#600).
import { ratingText } from './ds/nota'
export const FRIENDS_WATCHED = {
  title: 'Amigos que viram',
  /** "esta série" on a Série de TV's page (#1043). */
  empty: (kind: 'film' | 'show' = 'film') =>
    `Ninguém que você segue registrou ${kind === 'show' ? 'esta série' : 'este filme'}.`,
  average: (n: number) => `Média dos amigos: ${ratingText(n)}`,
} as const
