import type { ProgramAnswer, ProgramSaveRefusal } from '#/content/programs'

/** The Dono's own Programas (#635): saving one from a session form, and
 * Meu gosto's list. */
export const PROGRAMS = {
  /** The tag before an own Programa's summary, on the form's chips. */
  own: 'seu',
  save: {
    summary: 'Salvar como Programa',
    lead: 'Guarda com um nome os Climas e as Restrições marcados, para marcar tudo de novo com um toque.',
    name: 'Nome do Programa',
    nameHint: 'até 40 letras, diferente dos outros Programas',
    submit: 'Salvar Programa',
    saved:
      'Programa salvo. Ele aparece depois dos Programas que já vêm no app.',
  },
  list: {
    title: 'Programas',
    lead: 'Os seus, que aparecem depois dos que já vêm no app em Nova Sessão.',
    empty:
      'Nenhum Programa seu ainda. Em Nova Sessão, marque os Climas e as Restrições e toque em Salvar como Programa.',
    rename: 'Renomear',
    renameLabel: (name: string) => `Renomear ${name}`,
    newName: 'Novo nome',
    renameSubmit: 'Salvar nome',
    remove: 'Excluir',
    removeLabel: (name: string) => `Excluir o Programa ${name}`,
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
  renomeado: 'Programa renomeado.',
  tirado: 'Programa excluído.',
  ...PROGRAMS.refusals,
  'programa-sumiu':
    'Esse Programa não existe mais. Recarregue a página para ver os seus.',
  indisponivel:
    'Não deu para mexer nos Programas agora. Tente de novo daqui a pouco.',
  falha: 'Não deu para mexer nos Programas. O erro ficou registrado.',
} satisfies Record<ProgramAnswer, string>

/** The answers that are not refusals. */
export const PROGRAM_DONE: ReadonlySet<ProgramAnswer> = new Set<ProgramAnswer>([
  'renomeado',
  'tirado',
])
