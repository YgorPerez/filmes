import type { ProgramAnswer, ProgramSaveRefusal } from '#/content/programs'

/** The Dono's Programas (#635): saving one from a session form, and Meu
 * gosto's list, with the ones the app comes with (#1154). */
export const PROGRAMS = {
  /** The tag before an own Programa's summary, on the form's chips. */
  own: 'seu',
  save: {
    summary: 'Salvar como Programa',
    lead: 'Guarda com um nome os Climas e as Restrições marcados, para marcar tudo de novo com um toque.',
    name: 'Nome do Programa',
    nameHint: 'até 40 letras, diferente dos seus outros Programas',
    submit: 'Salvar Programa',
    saved:
      'Programa salvo. Ele aparece depois dos Programas que já vêm no app.',
  },
  list: {
    title: 'Programas',
    lead: 'Os que já vêm no app e os seus, como aparecem em Nova Sessão. O que você muda ou exclui aqui vale só para você.',
    empty:
      'Nenhum Programa. Em Nova Sessão, marque os Climas e as Restrições e toque em Salvar como Programa.',
    /** Whose each one is, before what it marks. */
    fixed: 'do app',
    changed: 'do app, mudado por você',
    edit: 'Editar',
    editLabel: (name: string) => `Editar o Programa ${name}`,
    name: 'Nome',
    editSubmit: 'Salvar Programa',
    editSubmitting: 'Salvando…',
    remove: 'Excluir',
    removeLabel: (name: string) => `Excluir o Programa ${name}`,
    restoreLead:
      'Você mudou ou excluiu Programas do app. Restaurar traz todos de volta como vieram; os que você criou ficam.',
    restore: 'Restaurar padrões',
  },
  refusals: {
    'programa-nome': 'Dê ao Programa um nome de até 40 letras.',
    'programa-usado':
      'Já existe um Programa com esse nome. Escolha outro nome.',
    'programa-vazio':
      'Marque pelo menos um Clima ou uma Restrição para salvar o Programa.',
  } satisfies Record<ProgramSaveRefusal, string>,
}

/** What Meu gosto says after a post (`?programa=`). */
export const PROGRAM_ANSWERS = {
  salvo: 'Programa salvo.',
  tirado: 'Programa excluído.',
  restaurado: 'Programas do app restaurados.',
  ...PROGRAMS.refusals,
  'programa-campos':
    'Confira a duração (em minutos), os anos (de 1870 a 2100) e a idade da criança (até 17).',
  'programa-sumiu':
    'Esse Programa não existe mais. Recarregue a página para ver os seus.',
  indisponivel:
    'Não deu para mexer nos Programas agora. Tente de novo daqui a pouco.',
  falha: 'Não deu para mexer nos Programas. O erro ficou registrado.',
} satisfies Record<ProgramAnswer, string>

/** The answers that are not refusals. */
export const PROGRAM_DONE: ReadonlySet<ProgramAnswer> = new Set<ProgramAnswer>([
  'salvo',
  'tirado',
  'restaurado',
])
