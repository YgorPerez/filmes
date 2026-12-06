// The words of the Indicação (#506): the Link da Sessão's page where a
// Presente puts a film forward, and its invitation.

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
  unavailable:
    'A busca não está disponível agora. Tente de novo daqui a pouco.',
  refused: (reason: string) => `Não deu para indicar: ${reason}.`,
  failed: 'Não deu para indicar agora. Tente de novo.',
  back: 'Voltar para a lista',
  year: (year: number | null) => (year === null ? '' : ` (${year})`),
}
