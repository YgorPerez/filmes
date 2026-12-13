// The words of a film she watched, on its page (#1682, map #1676).

import { ratingText } from './ds/nota'
import { weekdayDate } from './dates'

export const WATCHED_PAGE = {
  /** The way back: her Perfil, where the film is in "Já viu". */
  back: (name: string) => `Perfil de ${name}`,
  /** The line under the title. */
  lead: (name: string, kind: 'film' | 'show') =>
    `${name} viu ${kind === 'show' ? 'esta série' : 'este filme'}.`,
  marks: 'O que marcou',
  rating: (n: number) => `Nota ${ratingText(n)}`,
  night: (day: string) => `Numa Sessão em ${weekdayDate(day)}`,
  /** Neither a Nota nor a Sessão: a Já visto alone. */
  seen: 'Viu, sem nota',
} as const
