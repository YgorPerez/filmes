import type { HouseholdDefaultsRefusal } from '#/content/household-collection'
import { ratingText } from './ds/nota'
import type {
  HouseholdNotice,
  HouseholdRefusal,
} from '#/content/household-form'

export const HOUSEHOLD_DEFAULTS = {
  title: 'Padrões',
  lead: 'O que toda Sessão desta Casa já começa marcando. Na nova Sessão, dá para mudar tudo.',
  none: 'Sem padrões: a Sessão começa só com quem está na Casa.',
  edit: 'Mudar os padrões',
  moods: 'Clima',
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
    lead: 'Escolher uma Casa põe quem mora nela e marca os padrões dela.',
    chosen: (name: string) => `Começando da ${name}`,
    clear: 'Sem Casa',
  },
  sessionHouseholdDeleted: 'Casa excluída',
}

const percent = (value: number) => `${Math.round(value * 100)}%`

export const HISTORY = {
  title: 'Sessões da Casa',
  lead: 'As Sessões que saíram desta Casa, da mais nova para a mais antiga. A Satisfação de uma Sessão da Casa conta só estas.',
  /** None yet: a Session of the same people opened without the Casa is
   * not one of hers, which a first look does not guess (#973). */
  none: 'Nenhuma Sessão saiu desta Casa ainda. Uma Sessão com as mesmas pessoas só aparece aqui se você abrir pela Casa.',
  /** Nova Sessão filled from the Casa, as its chip fills it. */
  start: 'Abrir uma Sessão pela Casa',
  /** A member's Satisfação over the Casa's Sessions, as the line of the
   * Cartaz says it ("Teo: 22% nas últimas Sessões"). */
  satisfaction: (name: string, value: number, sessions: number) =>
    `${name}: ${percent(value)} ${sessions === 1 ? 'na última Sessão' : `nas últimas ${sessions} Sessões`} da Casa`,
  satisfactionLabel: 'Satisfação nas Sessões da Casa',
  /** Nobody reacted in one yet. */
  noSatisfaction: 'Ninguém disse ainda o que achou de uma Sessão da Casa.',
  unavailable:
    'Não deu para carregar as Sessões da Casa agora. Tente de novo daqui a pouco.',
  open: 'Sessão aberta',
  nothingChosen: 'Não viram nada',
  /** The chosen film the Catálogo does not have (#1034). */
  outsideCatalog: 'Um filme fora do Catálogo',
  rating: (name: string, rating: number) => `${name} deu ${ratingText(rating)}`,
  report: {
    liked: (name: string) => `${name} gostou`,
    neutral: (name: string) => `${name} achou neutro`,
    disliked: (name: string) => `${name} não gostou`,
  },
} as const

/** "Bruno, Iara e Teo". */
const names = (list: readonly string[]) =>
  list.length < 2
    ? list.join('')
    : `${list.slice(0, -1).join(', ')} e ${list.at(-1)}`

const people = (n: number) => (n === 1 ? '1 pessoa' : `${n} pessoas`)

export const HOUSEHOLDS = {
  title: 'Casas',
  lead: 'Quem sempre assiste junto, como a família ou o pessoal do vôlei. Você só vê as Casas em que está.',
  empty: 'Você ainda não está em nenhuma Casa.',
  members: names,
  people,
  unavailable:
    'Não deu para abrir as Casas agora. Tente de novo daqui a pouco.',
  deleted: 'Casa excluída. As Sessões dela continuam em Sessões.',
  gone: 'Essa Casa não existe mais, ou você não está mais nela.',
  create: 'Nova Casa',
  new: {
    back: 'Casas',
    title: 'Nova Casa',
    lead: 'Dê um nome e escolha quem está nela. Você entra na Casa.',
    name: 'Nome da Casa',
    nameHint: 'ex.: Casa da praia, Vôlei de domingo',
    who: 'Quem mais está na Casa',
    nobody:
      'Ainda não há outras Pessoas. Crie em Pessoas e ponha na Casa depois.',
    submit: 'Criar Casa',
    submitting: 'Salvando…',
  },
  page: {
    back: 'Casas',
    meta: (members: number, by: string, on: string) =>
      `${people(members)} · criada por ${by} em ${on}`,
    members: 'Quem está',
    you: 'você',
    lastOwner: 'último Dono',
    remove: 'Tirar',
    removeLabel: (name: string) => `Tirar ${name} da Casa`,
    removing: 'Salvando…',
    /** Herself (#1044): leaving, not removing, and asked first. */
    leave: 'Sair da Casa',
    leaveLead:
      'Você deixa de ver a Casa, as Sessões dela e a lista. Para voltar, outro Dono da Casa põe você de novo.',
    leaveConfirm: 'Sair',
    add: 'Pôr na Casa',
    addLabel: 'Pessoa',
    /** The select's first option: nobody is picked for her (#924). */
    choose: 'Escolha uma Pessoa',
    adding: 'Salvando…',
    everyone: 'Todas as Pessoas já estão nesta Casa.',
    /** The ⋯ of the head, for a screen reader (#1461). */
    menu: 'Renomear ou excluir a Casa',
    rename: 'Renomear',
    renameField: 'Nome da Casa',
    renameSubmit: 'Salvar nome',
    renaming: 'Salvando…',
    delete: 'Excluir Casa',
    deleteLead:
      'A Casa sai para todos que estão nela. As Sessões feitas com ela ficam em Sessões, e o gosto de cada um fica como está.',
    deleteConfirm: (name: string) => `Excluir “${name}” de vez`,
    deleting: 'Salvando…',
  },
  notices: {
    criada: 'Casa criada.',
    renomeada: 'Nome salvo.',
    posta: 'Pessoa posta na Casa.',
    tirada: 'Pessoa tirada da Casa.',
    servicos: 'Serviços salvos.',
  } satisfies Record<HouseholdNotice, string>,
  refusals: {
    nome: 'A Casa precisa de um nome.',
    'nome-longo': 'O nome da Casa vai até 60 letras.',
    pessoa: 'Essa Pessoa não existe mais.',
    quem: 'Escolha quem pôr na Casa.',
    fora: 'Essa Pessoa já não estava na Casa.',
    'ultimo-dono':
      'É o último Dono da Casa. Ponha outro Dono antes de tirar este.',
    servico: 'Esse serviço não está na lista do Brasil.',
    'servicos-fora':
      'A lista de serviços do Brasil não abriu agora. Dá para tirar um serviço, mas não pôr. Tente de novo daqui a pouco.',
    acao: 'O formulário veio incompleto. Tente de novo.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
  } satisfies Record<HouseholdRefusal, string>,
} as const
