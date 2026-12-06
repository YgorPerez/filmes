// The words of a Casa's Sessões (#492).

const percent = (value: number) => `${Math.round(value * 100)}%`

export const HISTORY = {
  title: 'Sessões da Casa',
  lead: 'As Sessões que saíram desta Casa, da mais nova para a mais antiga. A Satisfação de uma Sessão da Casa conta só estas.',
  none: 'Nenhuma Sessão saiu desta Casa ainda. Comece uma pela Nova Sessão, com o botão da Casa.',
  /** A member's Satisfação over the Casa's Sessions, as the line of the
   * Cartaz says it ("Teo: 22% nas últimas Sessões"). */
  satisfaction: (name: string, value: number, sessions: number) =>
    `${name}: ${percent(value)} ${sessions === 1 ? 'na última Sessão' : `nas últimas ${sessions} Sessões`} da Casa`,
  satisfactionLabel: 'Satisfação nas Sessões da Casa',
  /** Nobody reacted in one yet. */
  noSatisfaction: 'Ninguém disse ainda o que achou de uma Sessão da Casa.',
  unavailable:
    'As Sessões da Casa não abriram agora. Tente de novo daqui a pouco.',
  open: 'Sessão aberta',
  nothingChosen: 'Não viram nada',
  rating: (name: string, rating: number) => `${name} deu ${rating} de 10`,
  report: {
    liked: (name: string) => `${name} gostou`,
    neutral: (name: string) => `${name} achou neutro`,
    disliked: (name: string) => `${name} não gostou`,
  },
} as const
