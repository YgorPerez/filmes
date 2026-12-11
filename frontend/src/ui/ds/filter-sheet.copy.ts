// The words of the filter sheet (#986).

const number = (n: number) => n.toLocaleString('pt-BR')

export const FILTER_SHEET = {
  title: 'Filtros',
  clearAll: 'Limpar tudo',
  clearGroup: 'Limpar',
  hint: 'Um toque inclui, outro exclui, três voltam ao normal.',
  included: 'Incluído',
  excluded: 'Excluído',
  counting: 'Contando…',
  showAll: (n: number) => `Ver todos os ${number(n)}`,
  showFewer: 'Ver menos',
  /** The footer's button: what a tap does, and how many it leaves. `use`,
   * the sheet fills a form (Nova Sessão), nothing is shown yet; `upTo`, a
   * filter the count leaves out is on (a streaming service), so the
   * number is the most it can be. */
  apply: (
    n: number,
    noun: { one: string; many: string; none?: string },
    { use = false, upTo = false }: { use?: boolean; upTo?: boolean } = {},
  ) =>
    n === 0
      ? `${noun.none ?? `Nenhum ${noun.one}`} com esses filtros`
      : `${use ? 'Usar filtros · ' : 'Ver '}${upTo ? 'até ' : ''}${number(n)} ${n === 1 ? noun.one : noun.many}`,
  /** The group's count of values on, beside its title: the included
   * "escolhidos", the excluded "excluídos" (#1227), never an exclusion
   * called a choice. */
  groupCount: (included: number, excluded: number) =>
    [
      included > 0 &&
        (included === 1 ? '1 escolhido' : `${number(included)} escolhidos`),
      excluded > 0 &&
        (excluded === 1 ? '1 excluído' : `${number(excluded)} excluídos`),
    ]
      .filter(Boolean)
      .join(' · '),
}

/** The filters as a plain form, before the script runs (#989). */
export const FILTER_FIELDS = {
  hint: 'O visto inclui, o círculo cortado exclui. Toque no nome para voltar a tanto faz.',
  /** Each way's name for the screen reader: "Incluir Drama". */
  includeOf: (label: string) => `Incluir ${label}`,
  excludeOf: (label: string) => `Excluir ${label}`,
  anyOf: (label: string) => `Tanto faz ${label}`,
  /** Beside a folded group's title: how many values, and how many on. */
  folded: (n: number, on: number) =>
    on === 0
      ? `${number(n)} opções`
      : `${number(n)} opções · ${on === 1 ? '1 marcada' : `${number(on)} marcadas`}`,
}
