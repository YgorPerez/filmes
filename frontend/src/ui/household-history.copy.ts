// The words of a Casa's Sessões (#492).
import { ratingText } from './ds/nota'

const percent = (value: number) => `${Math.round(value * 100)}%`

export const HISTORY = {
  title: 'Sessões da Casa',
  lead: 'As Sessões que saíram desta Casa, da mais nova para a mais antiga. A Satisfação de uma Sessão da Casa conta só estas.',
  /** None yet: a Session of the same people opened without the Casa is
   * not one of hers, which a first look does not guess (#973). */
  none: 'Nenhuma Sessão saiu desta Casa ainda. Uma Sessão com as mesmas pessoas só aparece aqui se você abrir pela Casa.',
  /** Nova Sessão filled from the Casa, as its chip fills it. */
  start: 'Abrir uma Sessão pela Casa',
  /** A member's Satisfação over the Casa's Sessions, as the line of the
   * Cartaz says it ("Teo: 22% nas últimas Sessões"). */
  satisfaction: (name: string, value: number, sessions: number) =>
    `${name}: ${percent(value)} ${sessions === 1 ? 'na última Sessão' : `nas últimas ${sessions} Sessões`} da Casa`,
  satisfactionLabel: 'Satisfação nas Sessões da Casa',
  /** Nobody reacted in one yet. */
  noSatisfaction: 'Ninguém disse ainda o que achou de uma Sessão da Casa.',
  unavailable:
    'Não deu para carregar as Sessões da Casa agora. Tente de novo daqui a pouco.',
  open: 'Sessão aberta',
  nothingChosen: 'Não viram nada',
  /** The chosen film the Catálogo does not have (#1034). */
  outsideCatalog: 'Um filme fora do Catálogo',
  rating: (name: string, rating: number) => `${name} deu ${ratingText(rating)}`,
  report: {
    liked: (name: string) => `${name} gostou`,
    neutral: (name: string) => `${name} achou neutro`,
    disliked: (name: string) => `${name} não gostou`,
  },
} as const
