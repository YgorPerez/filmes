// The words of the filter sheet (#986).

const number = (n: number) => n.toLocaleString('pt-BR')

export const FILTER_SHEET = {
  title: 'Filtros',
  clearAll: 'Limpar tudo',
  clearGroup: 'Limpar',
  hint: 'Toque uma vez para incluir. Outra vez para excluir.',
  included: 'Incluído',
  excluded: 'Excluído',
  counting: 'Contando…',
  showAll: (n: number) => `Ver todos os ${number(n)}`,
  showFewer: 'Ver menos',
  /** The footer's button: what a tap shows. */
  apply: (n: number, noun: { one: string; many: string; none?: string }) =>
    n === 0
      ? `${noun.none ?? `Nenhum ${noun.one}`} com esses filtros`
      : `Ver ${number(n)} ${n === 1 ? noun.one : noun.many}`,
  /** The group's count of values on, beside its title. */
  groupCount: (n: number) =>
    n === 1 ? '1 escolhido' : `${number(n)} escolhidos`,
}

/** The filters as a plain form, before the script runs (#989). */
export const FILTER_FIELDS = {
  hint: 'Marque o que incluir e o que excluir.',
  include: 'incluir',
  exclude: 'excluir',
  /** The checkbox's name for the screen reader: "Incluir Drama". */
  includeOf: (label: string) => `Incluir ${label}`,
  excludeOf: (label: string) => `Excluir ${label}`,
}
