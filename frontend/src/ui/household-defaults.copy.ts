// The words of a Casa's Padrões (#489), on the Casa page, and of the Casa
// chips on Nova Sessão.
import type { HouseholdDefaultsRefusal } from '#/content/household-defaults'

export const HOUSEHOLD_DEFAULTS = {
  title: 'Padrões',
  lead: 'O que toda Sessão desta Casa já começa marcando. Na nova Sessão, dá para mudar tudo.',
  none: 'Sem padrões: a Sessão começa só com quem está na Casa.',
  edit: 'Mudar os padrões',
  moods: 'Clima',
  noMoods: 'Nada de',
  panel: 'Painel',
  submit: 'Salvar padrões',
  submitting: 'Salvando…',
  saved: 'Padrões salvos.',
  unavailable:
    'Não deu para carregar os Climas agora. Tente de novo daqui a pouco.',
  refusals: {
    duracao: 'A duração precisa ser um número de minutos.',
    anos: 'Os anos precisam estar entre 1870 e 2100, o primeiro antes do segundo.',
    crianca: 'A idade da criança vai até 17 anos.',
    pedido: 'Algum padrão não vale: confira os Climas e as Restrições.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
  } satisfies Record<HouseholdDefaultsRefusal, string>,
  chips: {
    title: 'Casa',
    lead: 'Põe quem está na Casa e marca os padrões dela. Dá para mudar tudo depois.',
    chosen: (name: string) => `Começando da ${name}`,
    clear: 'Sem Casa',
  },
  sessionHouseholdDeleted: 'Casa excluída',
}
