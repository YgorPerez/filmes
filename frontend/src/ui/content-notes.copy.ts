// The words of a film's Notas de conteúdo (#639).
export const CONTENT_NOTES = {
  /** The section's fold, which loads them when it opens. */
  title: 'Notas de conteúdo',
  has: 'Contém',
  hasNot: 'Não tem',
  hasNotFold: (count: number) => `Não tem (${count})`,
  votes: (yes: number, no: number) => `${yes} sim, ${no} não`,
  loading: 'Carregando…',
  failed: 'Não deu para carregar as notas de conteúdo.',
  /** When Does the Dog Die has the film, but no clear theme. */
  nothingClear: 'Nenhum tema com votos que bastem no Does the Dog Die.',
} as const
