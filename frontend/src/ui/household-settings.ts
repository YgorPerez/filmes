import type {
  HouseholdDefaultsRefusal,
  HouseholdNotice,
  HouseholdRefusal,
  HouseholdListNotice,
} from '#/content/session-request'
import { ratingText } from './ds/nota'
import type { ReportLevel, PanelSlider } from '@filmes/engine'
import { personColors } from '@filmes/engine/person-colors'
import type { GroupStatsPage } from '#/platform/stats'
import { createContext } from 'react'
import type { WantedList } from '#/platform/session-link'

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

export const percent = (value: number) => `${Math.round(value * 100)}%`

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
    debrid: 'Serviço de debrid',
    debridLead:
      'A chave fica criptografada nesta Casa e não aparece depois de salva. Só um Dono da Casa pode trocar ou remover.',
    debridService: 'Serviço',
    debridKey: 'Chave do serviço',
    debridKeyHint: 'A chave não será mostrada depois de salvar.',
    debridSave: 'Salvar serviço e chave',
    debridSaving: 'Salvando…',
    debridRemove: 'Remover chave',
    debridRemoving: 'Removendo…',
    debridConfigured: (service: string, date: string) =>
      `${service} configurado em ${date}`,
    debridServices: {
      'real-debrid': 'Real-Debrid',
      torbox: 'TorBox',
      alldebrid: 'AllDebrid',
      premiumize: 'Premiumize',
    },
  },
  notices: {
    criada: 'Casa criada.',
    tv: 'TV conectada.',
    celular: 'Celular conectado. Volte ao app Finder.',
    desconectada: 'TV desconectada.',
    acesso: 'Acesso compartilhado salvo.',
    renomeada: 'Nome salvo.',
    posta: 'Pessoa posta na Casa.',
    tirada: 'Pessoa tirada da Casa.',
    servicos: 'Serviços salvos.',
    debrid: 'Serviço de debrid salvo.',
    'debrid-removido': 'Chave do serviço removida.',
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
    'chave-debrid': 'Digite a chave do serviço.',
    acesso:
      'Não foi possível salvar o acesso. Confira a senha ou tente outro identificador.',
    acao: 'O formulário veio incompleto. Tente de novo.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
  } satisfies Record<HouseholdRefusal, string>,
} as const

const count = (n: number) => n.toLocaleString('pt-BR')

/** "Bruno", "Bruno e Iara", "Bruno, Iara e Teo". */
const together = (names: readonly string[]) =>
  names.length <= 1
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

/** A share of 0 to 1 as a whole percent: "75%". */

/** The Dono who looks, first among the names (#1096). */
export const YOU = 'você'

/** A name at the start of a label: "Você", not "você". */
export const capitalized = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1)

export const GROUP_STATS = {
  /** "Estatísticas de Iara e Teo"; with the Dono who looks, "Suas
   * estatísticas com Iara" (#1096). */
  title: (names: readonly string[]) =>
    names[0] !== YOU
      ? `Estatísticas de ${together(names)}`
      : names.length === 1
        ? 'Suas estatísticas'
        : `Suas estatísticas com ${together(names.slice(1))}`,
  lead: (names: readonly string[]) =>
    names.length === 1
      ? `As Sessões em que ${names[0]} esteve, de todos os tempos: o que pediu, o que viu e quem puxou a escolha.`
      : `As Sessões que ${together(names)} dividiram, de todos os tempos: o que pediram, o que viram e quem puxou a escolha.`,
  unavailable:
    'Não deu para ler as estatísticas agora. Tente de novo daqui a pouco.',
  empty: (names: readonly string[]) =>
    names.length === 1
      ? `${capitalized(names[0] ?? '')} ainda não esteve em nenhuma Sessão.`
      : `${capitalized(together(names))} ainda não dividiram uma Sessão.`,
  newSession: 'Pedir filme',
  tiles: {
    sessions: (n: number) => (n === 1 ? 'Sessão' : 'Sessões'),
    told: (n: number) => (n === 1 ? 'contada' : 'contadas'),
    chosen: (n: number) => (n === 1 ? 'filme escolhido' : 'filmes escolhidos'),
    /** The lists per Sessão as the redos after the first, in whole
     * numbers (#1428): "4,3 listas por Sessão" was the app's word. */
    redos: (versionsPerSession: number) => {
      const n = Math.max(0, Math.round(versionsPerSession - 1))
      return n === 0
        ? 'Em média, cada Sessão ficou com a primeira lista.'
        : `Cada Sessão precisou, em média, de ${count(n)} ${n === 1 ? 'refazer' : 'refazeres'}.`
    },
  },
  chosen: {
    title: 'Filmes escolhidos',
    lead: 'O filme de cada Sessão contada, a mais recente primeiro.',
    none: 'Nenhuma Sessão contada ainda. Conte como foi, e o filme escolhido aparece aqui.',
    caption: 'Filmes escolhidos, com a reação de cada um',
    untitled: 'Filme sem título',
    pickedBy: (names: readonly string[]) => `puxou: ${together(names)}`,
    reaction: (rating: number | null, reaction: ReportLevel | null) =>
      rating !== null
        ? ratingText(rating)
        : reaction === null
          ? 'sem reação'
          : { liked: 'gostou', neutral: 'neutro', disliked: 'não gostou' }[
              reaction
            ],
  },
  pickedBy: {
    title: 'Puxou a escolha',
    lead: 'Quem pôs o filme escolhido em primeiro na Ordem, ou, sem Ordem, quem mais gostava dele. No empate, conta para cada um.',
    caption: 'Filmes escolhidos que cada um puxou',
  },
  swapped: {
    title: 'Mais trocados',
    lead: 'Os filmes trocados em mais Sessões.',
    caption: 'Filmes trocados, em quantas Sessões',
    by: (names: readonly string[]) => `trocado por ${together(names)}`,
  },
  moods: {
    title: 'Climas pedidos',
    caption: 'Climas, em quantas Sessões',
  },
  constraints: {
    title: 'Restrições pedidas',
    caption: 'Restrições, em quantas Sessões',
  },
  satisfaction: {
    title: 'Satisfação',
    lead: 'Depois de cada Sessão contada, quanto cada um gostou das últimas Sessões em grupo, de 0 a 100%. Quem fica atrás pesa mais na próxima escolha.',
    caption: 'Satisfação de cada um depois de cada Sessão contada',
    head: 'Sessão',
  },
  bets: {
    title: 'Apostas',
    lead: 'De cada Aposta mostrada que teve resultado: quantas acertaram.',
    rate: (successes: number, failures: number, rate: number) =>
      `${percent(rate)} · ${count(successes)} ${successes === 1 ? 'acerto' : 'acertos'}, ${count(failures)} ${failures === 1 ? 'fracasso' : 'fracassos'}`,
    none: 'sem Aposta com resultado',
  },
  compatibility: {
    title: 'Compatibilidade',
    lead: 'Quanto as Notas de cada par concordam, nos filmes a que os dois deram Nota.',
    caption: 'Compatibilidade de cada par',
    corner: 'Pessoa',
    cell: (agreement: number, shared: number) =>
      `${percent(agreement)} · ${count(shared)} ${shared === 1 ? 'filme' : 'filmes'}`,
    few: 'poucos filmes',
  },
}

export const PUBLIC_STATS = {
  back: (name: string) => name,
  /** Nothing she may show. */
  empty: (name: string) => `${name} ainda não tem nenhum filme visto.`,
  /** The Perfil's way to them. */
  link: 'Estatísticas',
} as const

// The Pessoas of a group's Estatísticas and Retrospectiva (#623, #625): each keeps one colour, by her slug (#1224),
// and her initial. The Dono who looks is "você" (#1233).

export interface Member {
  readonly slug: string
  readonly name: string
  readonly color: number
  readonly initial: string
}

export const membersOf = (
  people: GroupStatsPage['people'],
  viewer?: string,
): Member[] => {
  const colors = personColors(people.map((p) => p.slug))
  return people.map((p) => ({
    ...p,
    name: p.slug === viewer ? YOU : p.name,
    color: colors.get(p.slug) ?? 1,
    initial: p.name.charAt(0).toUpperCase(),
  }))
}

/** Who a slug is: a member's name, else the name the page knows (a
 * Presente of a shared Session outside the group), never the slug. */
export const nameIn =
  (members: readonly Member[], names: Readonly<Record<string, string>> = {}) =>
  (slug: string) =>
    members.find((m) => m.slug === slug)?.name ?? names[slug] ?? SOMEONE

/** A Pessoa the page has no name for. */
const SOMEONE = 'outra Pessoa'

/** "A", "A e B", "A, B e C". */
const joined = (items: readonly string[]) =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1) ?? ''}`

const year = (y: number | null) => (y === null ? '' : ` (${y})`)

export const WANTED_COPY = {
  title: 'Queremos ver',
  lead: 'Os filmes que a Casa quer ver. Qualquer um da Casa põe e tira. Nas Sessões da Casa, eles sobem na lista.',
  empty: 'Ninguém pôs filme ainda. Busque abaixo, ou ponha pelo Cartaz.',
  year,
  added: (name: string, on: string) => `${name} pôs em ${on}`,
  remove: 'Tirar',
  removeLabel: (title: string) => `Tirar ${title} da lista`,
  removing: 'Salvando…',
  /** The search's field: the Casa's page has two (#924). */
  film: 'Filme para Queremos ver',
  addForm: 'Pôr um filme em Queremos ver',
  add: 'Pôr na lista',
  adding: 'Salvando…',
  failedList: 'Não deu para abrir a lista agora. Tente de novo daqui a pouco.',
  notices: {
    posto: 'Filme posto na lista.',
    tirado: 'Filme tirado da lista.',
    filme: 'Escolha um filme da busca.',
    falha: 'Não deu para mudar a lista agora. Tente de novo daqui a pouco.',
  } satisfies Record<HouseholdListNotice, string>,
  /** Beside a film of the search members saw (#1104): everyone, or the
   * names, null for the Dono looking. */
  seen: (who: 'all' | readonly (string | null)[], on: string) => {
    if (who === 'all') return `vocês viram em ${on}`
    const names = who.map((name) => name ?? 'você')
    const you = who.includes(null)
    const ordered = you ? ['você', ...names.filter((n) => n !== 'você')] : names
    return `${joined(ordered)} ${ordered.length === 1 ? 'viu' : 'viram'} em ${on}`
  },
  /** The toggle of a card or the film sheet. */
  toggle: (name: string, one: boolean) =>
    one ? 'Queremos ver' : `Queremos ver · ${name}`,
  toggleLabel: (name: string, on: boolean) =>
    on ? `Tirar da lista de ${name}` : `Pôr na lista de ${name}`,
} as const

// What a page gives the "Queremos ver" pills (#502, `household-list-toggle.tsx`): the Cartaz's lists for its cards,
// and the Link da Sessão's list for its film sheet.

/** The link's fields a Presente's post carries. */
export type ListLink = {
  readonly session: string
  readonly token: string
  readonly person: string
}

/** The lists the Cartaz's cards toggle, and the Cartaz's page to come back
 * to: the app gives it to the Dono's Cartaz; the MCP Apps view has none. */
export const CardWanted = createContext<{
  readonly lists: readonly WantedList[]
  readonly back: string
} | null>(null)

/** The list the Link da Sessão's film sheet toggles, for the Presente of
 * the Session's Casa who looks: the votar page gives it. */
export const SheetWanted = createContext<{
  readonly list: WantedList
  readonly link: ListLink
  readonly back: string
} | null>(null)

/** The Cartaz is a form: its cards' pills post by the forms after it. */
export const InReplyForm = createContext(false)

// The Painel's words (#493). The sliders' names and steps come from the engine (`panelSliders`, `config/panel.toml`),
// never from here, but for the discovery's, said in films of the list (#1424).

export const DJ_PANEL = {
  title: 'Painel',
  lead: 'Empurra a ordem, nunca tira um filme.',
  /** The button by the Clima chips that opens the Painel (#933). */
  adjust: 'Ajustar o Painel',
  /** The mark under the default step. */
  defaultStep: 'padrão',
  /** Beside "Ajustar o Painel", and on the Cartaz's line, when everything
   * is at its default. */
  allDefault: 'tudo no padrão',
  /** What the summary line does, for the screen reader. */
  open: (summary: string) => `Painel: ${summary}. Abrir o Painel`,
  /** The line itself: "Painel: Até 1979" (#966). */
  summary: (summary: string) => `Painel: ${summary}`,
  done: 'Pronto',
  /** A step of Conhecido do gosto ↔ Descoberta in the list's films
   * (#1424): "Arriscar: 2 de 5 filmes". */
  risk: (bets: number, size: number) =>
    `Arriscar: ${bets} de ${size} ${size === 1 ? 'filme' : 'filmes'}`,
} as const

/** The step whose label is the Clima `mood`, if a slider has one. */
export const stepOfMood = (sliders: readonly PanelSlider[], mood: string) => {
  for (const slider of sliders) {
    const at = slider.steps.find((s) => s.label === mood)
    if (at) return { slider: slider.name, step: at.step }
  }
  return null
}

/** The Climas the chips show: every one but those a slider has as a
 * step. */
export const chipMoods = (
  sliders: readonly PanelSlider[],
  moods: readonly string[],
) => moods.filter((mood) => stepOfMood(sliders, mood) === null)
