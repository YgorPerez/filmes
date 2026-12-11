// The words of the request's list filters and the Grupo step's choices
// (#1157, #1531): what the summary and the bar say of them.

const number = (n: number) => n.toLocaleString('pt-BR')

export const ADJUST = {
  /** A value the filters take out. */
  excluded: (label: string) => `sem ${label}`,
  /** What the Grupo step holds that the bar's night does not say: how
   * many films, the Regra and the Série na ordem, off their defaults. */
  listOf: (n: number) => `lista de ${number(n)}`,
  rules: { media: 'pela média', de: 'pelo gosto de uma Pessoa' },
  seriesOrders: {
    todos: 'série: só com todos os anteriores vistos',
    'tanto-faz': 'série em qualquer ordem',
  },
  /** The people's group. */
  people: 'Com um diretor ou ator?',
  /** The services' group, under Só o que temos (#1645): not the step's
   * question again. */
  services: 'Só nestes serviços',
  /** Over groups whose chips only mark and unmark. */
  includeHint: 'Um toque marca, outro desmarca.',
} as const
