// The saga's sheet (#1513): which films of the saga she saw, then a Nota
// for each, one at a time. She may not know the app.

const films = (count: number) => (count === 1 ? '1 filme' : `${count} filmes`)

export const SAGA_SHEET = {
  seenStep: (name = 'você') =>
    name === 'você' ? 'Quais você viu?' : `Quais ${name} viu?`,
  seenLead: (name = 'você') =>
    `Todos vêm marcados. Toque num filme que ${name} não viu para desmarcar.`,
  marked: (marked: number, total: number) =>
    `${marked} de ${total} ${total === 1 ? 'marcado' : 'marcados'}`,
  all: 'Marcar todos',
  none: 'Nenhum',
  already: 'já visto',
  next: 'Próximo',
  nothing: 'Marque pelo menos um filme que ainda não está no gosto.',
  rateStep: 'Quer dar nota?',
  rateLead: 'É opcional: dê uma nota ou pule.',
  position: (at: number, total: number) => `${at} de ${total}`,
  rating: (film: string) => `Nota de ${film}`,
  skip: 'Pular',
  ended: (given: number) =>
    given === 0
      ? 'Nenhuma nota dada. Os filmes entram como vistos.'
      : `${given === 1 ? '1 nota dada' : `${given} notas dadas`}. Pronto para gravar.`,
  back: 'Voltar aos filmes',
  saveBare: 'Gravar sem notas',
  save: 'Gravar',
  sending: 'Gravando…',
  /** The page's toast once the saga is recorded. */
  saved: (count: number, saga: string) =>
    `${films(count)} da ${saga} ${count === 1 ? 'marcado' : 'marcados'}`,
  saveFailed: 'Não deu para gravar a saga. Tente de novo.',
} as const
