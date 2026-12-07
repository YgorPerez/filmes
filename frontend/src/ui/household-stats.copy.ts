// The words of a Casa's Estatísticas (#626, map #586).

export const HOUSEHOLD_STATS = {
  title: 'Estatísticas da Casa',
  lead: 'As Sessões que saíram desta Casa, de todos os tempos: o que pediram, o que viram e quem puxou a escolha. A Satisfação conta só as Sessões da Casa.',
  /** The folded section's line (#938). */
  count: (sessions: number) =>
    sessions === 0
      ? 'nenhuma Sessão ainda'
      : sessions === 1
        ? '1 Sessão'
        : `${sessions} Sessões`,
  none: 'Sem Sessão da Casa ainda: as estatísticas começam na primeira.',
  unavailable:
    'Não deu para ler as estatísticas da Casa agora. Tente de novo daqui a pouco.',
}
