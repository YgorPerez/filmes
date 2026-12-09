// The Escolha de grupo's words (#415): the Presente's screen on the Link da
// Sessão, before the Perguntas par a par, and her line in the Dono's
// section on the Session's page.
export const GROUP_PICK = {
  title: 'Qual destes grupos tem mais a sua cara?',
  /** A Dona decides for herself: no one else to name (#1214). */
  lead: (owner: string | null, max: number, dona = false) =>
    dona
      ? `Escolha de 1 a ${max} grupos pelos filmes, ou Nenhum. Depois vêm as perguntas de um filme contra outro.`
      : `Escolha de 1 a ${max} grupos pelos filmes, ou Nenhum. ${owner ?? 'Quem abriu a Sessão'} vê a resposta e decide se vira gosto. Depois vêm as perguntas de um filme contra outro.`,
  legend: 'Grupos de filmes',
  /** On the bar at the foot (#1099): short, the screen reader hears
   * `pickedSr` after it. */
  picked: (n: number, max: number) => `${n} de ${max}`,
  pickedSr: ' grupos escolhidos',
  send: 'Pronto',
  none: 'Nenhum',
  failed: (max: number) =>
    `Não deu para guardar. Escolha de 1 a ${max} grupos ou toque em “Nenhum”.`,
  /** The pairs' page, right after Pronto (#1099). */
  kept: 'Grupos guardados.',
  back: 'Voltar aos filmes',
  /** The Dono's section: the group and its films. */
  chose: (group: string, films: string) =>
    `Escolheu o grupo ${group}: ${films}`,
} as const
