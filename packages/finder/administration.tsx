import type { ReactNode } from 'react'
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
    administracao: 'Administração autorizada. Volte ao aparelho.',
    desconectada: 'TV desconectada.',
    acesso: 'Acesso compartilhado salvo.',
    renomeada: 'Nome salvo.',
    posta: 'Pessoa posta na Casa.',
    tirada: 'Pessoa tirada da Casa.',
    servicos: 'Serviços salvos.',
    debrid: 'Serviço de debrid salvo.',
    'debrid-removido': 'Chave do serviço removida.',
  },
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
  },
} as const

export type Member = { person: string; name: string; owner: boolean }
export type AdminPage = {
  name: string
  members: Member[]
  others: Member[]
  devices: string[]
  chosen: number[]
  offered: { id: number; name: string }[]
  service?: string
  saved: boolean
}

export function CasaAdministration({
  members,
  login,
  devices,
  defaults,
  services,
  debrid,
}: {
  members: ReactNode
  login: ReactNode
  devices: ReactNode
  defaults?: ReactNode
  services: ReactNode
  debrid: ReactNode
}) {
  return (
    <>
      {members}
      {login}
      {devices}
      {defaults}
      {services}
      {debrid}
    </>
  )
}

export function MemberList<T extends Member>({
  members,
  row,
}: {
  members: readonly T[]
  row: (member: T, lastOwner: boolean) => ReactNode
}) {
  const owners = members.filter((m) => m.owner).length
  return (
    <>{members.map((member) => row(member, member.owner && owners === 1))}</>
  )
}

export function AccountAdministration(
  props:
    | {
        personalLink: (label: string, url: string) => ReactNode
      }
    | {
        identity: ReactNode
        profile: ReactNode
        notifications: ReactNode
        keepers: ReactNode
        blocked: ReactNode
        remove: ReactNode
      },
) {
  if ('personalLink' in props) {
    const link = (label: string, path: string) =>
      props.personalLink(label, '/entrar?voltar=' + encodeURIComponent(path))
    return (
      <>
        {link('Minha Conta', '/meu-gosto/conta')}
        {link('PIN do perfil', '/meu-gosto/audio#pin')}
      </>
    )
  }
  const { identity, profile, notifications, keepers, blocked, remove } = props
  return (
    <>
      {identity}
      {profile}
      {notifications}
      {keepers}
      {blocked}
      {remove}
    </>
  )
}

// TMDB lists some services under two ids (#938): Apple TV+ and Apple's store are one Apple TV. The engine names each
// service once, under its most common id, with the others as `aliases`; a form that toggles TMDB's list shows the
// service under the id the Casa or the Session already holds, so saving keeps the id it stored.

type Listed = { id: number; aliases?: readonly number[] }

/** The list, each service under the id `held` has of it. */
export const asHeld = <T extends Listed>(
  services: readonly T[],
  held: ReadonlySet<number>,
): T[] =>
  services.map((service) => {
    if (held.has(service.id)) return service
    const id = service.aliases?.find((alias) => held.has(alias))
    return id === undefined ? service : { ...service, id }
  })

/** How many of the list are toggles; the rest are found by name. */
const COMMON_SERVICES = 12

export function serviceGroups<
  T extends Listed,
  C extends { id: number },
>(services: { offered: T[] | null; chosen: C[] }) {
  // A service TMDB lists under another id shows under the Casa's (#938).
  const held = new Set(services.chosen.map((s) => s.id))
  const offered =
    services.offered === null ? null : asHeld(services.offered, held)
  const common = offered?.slice(0, COMMON_SERVICES) ?? []
  const rest = offered?.slice(COMMON_SERVICES) ?? []
  // The Casa's that the list does not give (or all, without it).
  const listed = new Set(offered?.map((s) => s.id))
  const unlisted = services.chosen.filter((s) => !listed.has(s.id))
  return { offered, common, rest, unlisted }
}
