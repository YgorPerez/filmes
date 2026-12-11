// The saga's sheet (#1513): which films of the saga she saw, then a Nota
// for each, one at a time. She may not know the app.

const films = (count: number) => (count === 1 ? '1 filme' : `${count} filmes`)

export const SAGA_SHEET = {
  seenStep: (name = 'você') =>
    name === 'você' ? 'Quais você viu?' : `Quais ${name} viu?`,
  seenLead: (name = 'você') =>
    `Todos vêm marcados como vistos. Toque num filme que ${name} não viu para desmarcar.`,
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
  /** Back one film in step 2 (#1559). */
  previous: 'Voltar um filme',
  endStep: 'Pronto para gravar',
  /** What Gravar will record, on the step that ends the Notas. */
  ended: (marked: number, given: number) =>
    `${films(marked)} ${marked === 1 ? 'entra' : 'entram'} como ${marked === 1 ? 'visto' : 'vistos'}, ${
      given === 0
        ? 'sem nota'
        : given === marked
          ? marked === 1
            ? 'com nota'
            : 'todos com nota'
          : `${given} com nota`
    }.`,
  /** A film of the summary: its Nota, or none. */
  summaryRating: (rating: number | undefined) =>
    rating === undefined ? 'sem nota' : `nota ${rating}`,
  back: 'Voltar aos filmes',
  saveBare: 'Gravar sem notas',
  save: 'Gravar',
  sending: 'Gravando…',
  /** The page's toast once the saga is recorded. */
  saved: (count: number, saga: string) =>
    `${films(count)} de ${saga} ${count === 1 ? 'marcado' : 'marcados'} como ${count === 1 ? 'visto' : 'vistos'}.`,
  saveFailed: 'Não deu para gravar a saga. Tente de novo.',
} as const
