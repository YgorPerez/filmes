// The words of the Indicação (#506): the Link da Sessão's page where a
// Presente puts a film forward, its invitation, the Cartaz's sheet (#935)
// and the line on the film.

/** "Iara", "Iara e você", "Iara, Teo e você". */
const andNames = (names: readonly string[]) =>
  names.length <= 1
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

export const NOMINATE = {
  invite: 'Indicar um filme',
  /** The invitation asks; the page's one lead explains (#1298). */
  inviteLead: 'Tem um filme que você quer ver hoje?',
  /** Once hers is in (#1298): what another one does. */
  invitedLead: (title: string) =>
    `Você indicou ${title}. Outra indicação entra no lugar dela.`,
  inviteAgain: 'Trocar a indicação',
  title: 'Indicar um filme',
  /** The one lead of the Indicação, on the link's page and the Cartaz's
   * sheet (#1298), in one line (#1458): a film that would not enter says
   * why on its row, and the invitation says that a new one replaces hers. */
  lead: 'O filme entra na lista com o seu nome.',
  /** In her words, not the app's (#1357). */
  label: 'Título do filme',
  submit: 'Buscar',
  nominate: 'Indicar',
  /** The Indicar's words, and "Não entra" on a film the check refused
   * (#1425). */
  buttonLabel: (wontEnter: boolean) => (wontEnter ? 'Não entra' : 'Indicar'),
  /** The Indicar's name for the reader. */
  buttonName: (title: string, wontEnter: boolean) =>
    wontEnter ? `${title} não entra` : `Indicar ${title}`,
  none: 'Nenhum filme do Catálogo com esse título.',
  short: 'Digite pelo menos 2 letras.',
  unavailable: 'Não deu para buscar agora. Tente de novo daqui a pouco.',
  /** The engine's refusal, the same on every screen (#1077): "Não deu
   * para indicar Cais 3: Veto de Iara a terror." */
  refused: (reason: string) => `Não deu para indicar ${reason}.`,
  /** The film she nominated, in a search: its button, off (#1298, #1357). */
  yours: 'Indicado por você',
  failed: 'Não deu para indicar agora. Tente de novo daqui a pouco.',
  back: 'Voltar para a lista',
  year: (year: number | null) => (year === null ? '' : ` (${year})`),
  /** The film's line: "indicado por Iara", "indicado por você" (#935);
   * with the Climas the film is not, the Cartaz's "indicado por Iara, mas
   * não é leve" (#937). */
  by: (names: readonly string[], notMoods?: string) =>
    `indicado por ${andNames(names)}${notMoods ? `, mas não é ${notMoods}` : ''}`,
  /** After her Indicação went in (#935). */
  done: (title: string) => `Pronto: ${title} está na lista, indicado por você.`,
  searching: 'Buscando…',
  sending: 'Indicando…',
  close: 'Fechar',
}
