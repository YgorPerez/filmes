// The words of a Casa's Estatísticas (#626, map #586).

export const HOUSEHOLD_STATS = {
  title: 'Estatísticas da Casa',
  lead: 'Todas as Sessões desta Casa: o que pediram, o que viram e quem puxou a escolha. A Satisfação conta só as Sessões da Casa.',
  /** The folded section's line (#938); with no Session there is no
   * section (#1461). */
  count: (sessions: number) =>
    sessions === 1 ? '1 Sessão' : `${sessions} Sessões`,
  unavailable:
    'Não deu para carregar as estatísticas da Casa agora. Tente de novo daqui a pouco.',
}
