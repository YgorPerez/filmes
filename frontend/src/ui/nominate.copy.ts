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
  inviteLead:
    'Tem um filme que você quer ver hoje? Indique: se passar nos Vetos e no pedido, ele entra na lista.',
  title: 'Indicar um filme',
  lead: 'Busque pelo título. Uma indicação sua por Sessão: a nova substitui a anterior.',
  label: 'Título ou IMDb',
  submit: 'Buscar',
  nominate: 'Indicar',
  nominateFilm: (title: string) => `Indicar ${title}`,
  none: 'Nenhum filme do Catálogo com esse título.',
  short: 'Digite pelo menos 2 letras.',
  unavailable: 'Não deu para buscar agora. Tente de novo daqui a pouco.',
  /** The engine's refusal, the same on every screen (#1077): "Não deu
   * para indicar Cais 3: Veto de Iara a terror." */
  refused: (reason: string) => `Não deu para indicar ${reason}.`,
  /** A film of the search the check refused (#1077). */
  wontEnter: (why: string) => `Não entra: ${why}`,
  failed: 'Não deu para indicar agora. Tente de novo daqui a pouco.',
  back: 'Voltar para a lista',
  year: (year: number | null) => (year === null ? '' : ` (${year})`),
  /** The film's line: "indicado por Iara", "indicado por você" (#935). */
  by: (names: readonly string[]) => `indicado por ${andNames(names)}`,
  /** After her Indicação went in (#935). */
  done: (title: string) => `Pronto: ${title} está na lista, indicado por você.`,
  /** The Cartaz's sheet (#935). */
  sheetLead:
    'Busque pelo título. Se passar nos Vetos e no pedido, o filme entra na lista com o seu nome.',
  searching: 'Buscando…',
  sending: 'Salvando…',
  close: 'Fechar',
}
