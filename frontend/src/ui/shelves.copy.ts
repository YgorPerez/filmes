export const SHELVES = {
  loading: 'Separando os filmes…',
  /** Why the home has no shelf yet (#1042): her Notas, toward the one
   * goal of `[rating_percentile] min_ratings` (#923). */
  fewTitle: 'Suas Prateleiras',
  few: (ratings: number | null, needed: number | null) =>
    needed === null
      ? 'As Prateleiras com filmes para você aparecem quando você der mais Notas.'
      : ratings === null || ratings >= needed
        ? `As Prateleiras com filmes para você aparecem com ${needed} Notas suas.`
        : `As Prateleiras com filmes para você aparecem com ${needed} Notas suas. Faltam ${needed - ratings}.`,
  rate: 'Dar notas',
  /** No shelf came, though she has Notas enough: the engine could not
   * rank them now (the log says why). */
  none: 'As Prateleiras não vieram agora. Tente de novo daqui a pouco.',
}
