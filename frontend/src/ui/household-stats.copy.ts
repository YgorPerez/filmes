// The words of a Casa's Estatísticas (#626, map #586).

export const HOUSEHOLD_STATS = {
  title: 'Estatísticas da Casa',
  lead: 'Todas as Sessões desta Casa: o que pediram, o que viram e quem puxou a escolha. A Satisfação conta só as Sessões da Casa.',
  /** The folded section's line (#938); empty, when they start (#1239). */
  count: (sessions: number) =>
    sessions === 0
      ? 'começam na primeira Sessão'
      : sessions === 1
        ? '1 Sessão'
        : `${sessions} Sessões`,
  none: 'Nenhuma Sessão saiu desta Casa ainda: as estatísticas começam na primeira.',
  unavailable:
    'Não deu para carregar as estatísticas da Casa agora. Tente de novo daqui a pouco.',
}
