// The words of the Casa pages (#487): the list (`/casas`), the new-Casa
// form (`/casas/nova`) and a Casa's page.
import type {
  HouseholdNotice,
  HouseholdRefusal,
} from '#/content/household-form'

/** "Bruno, Iara e Teo". */
const names = (list: readonly string[]) =>
  list.length < 2
    ? list.join('')
    : `${list.slice(0, -1).join(', ')} e ${list.at(-1)}`

const people = (n: number) => (n === 1 ? '1 pessoa' : `${n} pessoas`)

export const HOUSEHOLDS = {
  back: 'Pessoas',
  title: 'Casas',
  lead: 'Os grupos que assistem juntos de sempre: a família, o pessoal do vôlei. Você só vê as Casas em que está.',
  empty: 'Você ainda não está em nenhuma Casa.',
  members: names,
  people,
  unavailable:
    'Não deu para abrir as Casas: o site está com um problema, e ele ficou registrado no log do servidor.',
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
      'Ainda não há outras Pessoas. Acrescente em Pessoas e ponha depois.',
    submit: 'Criar Casa',
    submitting: 'Criando…',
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
    removing: 'Tirando…',
    add: 'Pôr na Casa',
    addLabel: 'Pessoa',
    /** The select's first option: nobody is picked for her (#924). */
    choose: 'Escolha uma Pessoa',
    adding: 'Pondo…',
    everyone: 'Todas as Pessoas já estão nesta Casa.',
    rename: 'Renomear',
    renameField: 'Nome da Casa',
    renameSubmit: 'Gravar nome',
    renaming: 'Gravando…',
    delete: 'Excluir Casa',
    deleteLead:
      'A Casa sai para todos que estão nela. As Sessões feitas com ela ficam em Sessões, e o gosto de cada um fica como está.',
    deleteConfirm: (name: string) => `Excluir “${name}” de vez`,
    deleting: 'Excluindo…',
  },
  notices: {
    criada: 'Casa criada.',
    renomeada: 'Nome gravado.',
    posta: 'Pessoa posta na Casa.',
    tirada: 'Pessoa tirada da Casa.',
    servicos: 'Serviços gravados.',
  } satisfies Record<HouseholdNotice, string>,
  refusals: {
    nome: 'A Casa precisa de um nome.',
    'nome-longo': 'O nome da Casa vai até 60 letras.',
    pessoa: 'Essa Pessoa não existe mais: alguém a removeu.',
    quem: 'Escolha quem pôr na Casa.',
    fora: 'Essa Pessoa já não estava na Casa.',
    'ultimo-dono':
      'É o último Dono da Casa: ponha outro Dono antes de tirá-lo.',
    servico: 'Esse serviço não está na lista do Brasil.',
    'servicos-fora':
      'A lista de serviços do Brasil não abriu agora: dá para tirar um serviço, não pôr. Tente de novo daqui a pouco.',
    acao: 'O formulário veio incompleto. Tente de novo.',
    indisponivel: 'Não deu para gravar agora. Tente de novo daqui a pouco.',
    falha:
      'O site está com um problema, e ele ficou registrado no log do servidor. Tentar de novo não resolve.',
  } satisfies Record<HouseholdRefusal, string>,
} as const
