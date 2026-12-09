// The words of "Ajustar" (#1157): Nova Sessão's and Editar o pedido's one
// sheet for the Painel, the filters, the Parecido, who made the film and
// the Restrições.

const number = (n: number) => n.toLocaleString('pt-BR')

export const ADJUST = {
  title: 'Ajustar',
  /** Beside the button, with nothing off its default. */
  allDefault: 'tudo no padrão',
  /** A value the filters take out, as its chip says it. */
  excluded: (label: string) => `sem ${label}`,
  /** What "Mais opções" held that the bar's night does not say: how many
   * films, the Regra and the Série na ordem, off their defaults. */
  listOf: (n: number) => `lista de ${number(n)}`,
  rules: { media: 'pela média', de: 'pelo gosto de uma Pessoa' },
  seriesOrders: {
    todos: 'série: só com todos os anteriores vistos',
    'tanto-faz': 'série em qualquer ordem',
  },
  filters: 'Filtros',
  /** The jump row at the sheet's top: one word a section. */
  jumpsLabel: 'Seções de Ajustar',
  jumps: {
    panel: 'Painel',
    filters: 'Filtros',
    similar: 'Parecido com',
    people: 'Diretor ou ator',
    constraints: 'Restrições',
  },
  /** The people's group, a section of its own. */
  people: 'Com um diretor ou ator?',
  counting: 'Contando…',
  /** Over Pronto: how many Candidatos the filters leave; `upTo`, a
   * streaming service is on, checked film by film only later. */
  count: (
    n: number,
    noun: { one: string; many: string; none?: string },
    upTo: boolean,
  ) =>
    n === 0
      ? `${noun.none ?? `Nenhum ${noun.one}`} com esses filtros`
      : `${upTo ? 'até ' : ''}${number(n)} ${n === 1 ? noun.one : noun.many} com esses filtros`,
  done: 'Pronto',
} as const
