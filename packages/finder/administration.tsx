import { SAVE_REFUSALS } from './words'
import { VisibilitySwitch } from './visibility'
import { shortDate } from './dates'
import type { ReactNode } from 'react'
import type { OwnedFilm, WantedFilm } from './household-page'
import type { PlaybackPreferences } from './settings'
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
    editMembers: 'Pôr ou tirar pessoas',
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
    debridUp: 'Subir',
    debridDown: 'Descer',
    debridConfigured: (service: string, date: string) =>
      `${service} configurado em ${date}`,
    /** The Casa's keys, one per debrid service (#3447). */
    debridKeys: 'Chaves da Casa',
    debridCount: (count: number) => `${count} chaves, nesta ordem`,
    debridOrder:
      'O Finder usa as chaves nesta ordem. Uma chave nova entra no fim.',
    debridChange: 'Adicionar serviço ou trocar chave',
    debridChangeLead:
      'Salvar uma chave do mesmo serviço troca a que está guardada.',
    debridWaiting: (services: readonly string[]) =>
      `${names(services)} ainda não ${services.length === 1 ? 'toca' : 'tocam'} no Finder.`,
    debridRefusedBy: (services: readonly string[]) =>
      `${names(services)} ${services.length === 1 ? 'recusou' : 'recusaram'} a chave salva.`,
    /** The Chave do Finder an admin lets the Casa use (#3451). */
    platformKeyMay:
      'Esta Casa pode usar a Chave do Finder. Ela entra quando a Casa não tem chave ou quando a chave da Casa falha.',
    platformKeyCovers:
      'A chave da Casa precisa de conserto. Por enquanto, os filmes tocam pela Chave do Finder.',
    /** The Pedido da Chave do Finder (#4022). */
    keyRequestLead:
      'Sem chave própria? Peça a Chave do Finder, uma chave de debrid que o Finder empresta. Um admin responde ao pedido.',
    keyRequest: 'Pedir a Chave do Finder',
    keyRequesting: 'Pedindo…',
    keyRequested: (date: string) =>
      `Chave do Finder pedida em ${date}. Falta um admin responder.`,
    deepl: 'Tradução de legendas',
    deeplLead:
      'Sem legenda no idioma do perfil, o filmes traduz a melhor em inglês com o DeepL Free desta Casa. Só o texto vai ao DeepL; a tradução fica guardada para todos e aparece como “traduzida · DeepL”.',
    deeplKey: 'Chave do DeepL (API Free)',
    deeplSave: 'Salvar chave do DeepL',
    deeplRemove: 'Remover chave do DeepL',
    deeplConfigured: (date: string) => `Chave do DeepL salva em ${date}`,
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
    celular: 'Celular conectado.',
    administracao: 'Administração autorizada. Volte ao aparelho.',
    desconectada: 'Aparelho desconectado.',
    limpos: 'Aparelhos sem uso desconectados.',
    acesso: 'Identificador e senha salvos.',
    renomeada: 'Nome salvo.',
    posta: 'Pessoa posta na Casa.',
    tirada: 'Pessoa tirada da Casa.',
    servicos: 'Serviços salvos.',
    debrid: 'Serviço de debrid salvo.',
    'debrid-ordem': 'Ordem salva.',
    'debrid-removido': 'Chave do serviço removida.',
    'debrid-pedido': 'Pedido enviado.',
    deepl: 'Chave do DeepL salva.',
    'deepl-removido': 'Chave do DeepL removida.',
    opensubtitles: 'Conta do OpenSubtitles ligada.',
    'opensubtitles-removido': 'Conta do OpenSubtitles desligada.',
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
    'debrid-recusado':
      'O serviço de debrid recusou essa chave. Confira a chave e o serviço escolhido e tente de novo.',
    'debrid-fora':
      'O serviço de debrid não respondeu agora. Tente de novo daqui a pouco.',
    'chave-deepl': 'Cole a chave da API do DeepL, sem espaços.',
    'login-opensubtitles': 'Digite o usuário e a senha do OpenSubtitles.',
    'opensubtitles-recusado':
      'O OpenSubtitles recusou esse usuário e senha. Confira e tente de novo.',
    'opensubtitles-fora':
      'O OpenSubtitles não respondeu agora. Tente de novo daqui a pouco.',
    'deepl-recusado':
      'O DeepL recusou essa chave. Confira se é uma chave da API Free e tente de novo.',
    'deepl-fora': 'O DeepL não respondeu agora. Tente de novo daqui a pouco.',
    'chave-dispensada':
      'Esta Casa já tem uma chave. Não precisa pedir a Chave do Finder.',
    acesso:
      'Não foi possível salvar o acesso. Confira a senha ou tente outro identificador.',
    acao: 'O formulário veio incompleto. Tente de novo.',
    ...SAVE_REFUSALS,
  },
} as const

/** The Casa's OpenSubtitles.com account (#1956), on the web Casa page and
 * in the app's administration. */
export const OPEN_SUBTITLES = {
  title: 'Legendas do OpenSubtitles',
  lead: 'O OpenSubtitles v3 funciona sem chave. As outras fontes precisam de uma chave do app. Sem conta da Casa, os downloads do OpenSubtitles.com usam uma cota limitada, compartilhada entre as Casas.',
  linked: (username: string, date?: string) =>
    date ? `Conta ${username} ligada em ${date}.` : `Conta ${username} ligada.`,
  username: 'Usuário do OpenSubtitles',
  password: 'Senha',
  passwordHint: 'A senha não será mostrada depois de salvar.',
  link: 'Ligar conta',
  linking: 'Conferindo…',
  unlink: 'Desligar conta',
  unlinking: 'Desligando…',
  active: ({ username, remaining, allowed }: OpenSubtitlesAccount) =>
    `Conta ${username} ativa: ${remaining} de ${allowed} downloads restantes hoje.`,
  refused:
    'O OpenSubtitles recusou o login salvo. Ligue a conta de novo com o usuário e a senha de agora.',
}

/** A service a Casa configured, as it answers now (map #2129): active with
 * what matters for it, refused (the login or key no longer works), or
 * unavailable (it did not answer in time). */
export type ServiceStatus<Detail> =
  | { state: 'active'; detail: Detail }
  | { state: 'refused' }
  | { state: 'unavailable' }

/** The Casa's OpenSubtitles account, as OpenSubtitles reports it (#2132). */
export type OpenSubtitlesAccount = {
  username: string
  level: string
  remaining: number
  allowed: number
}

/** The Casa's debrid account, as its service reports it (#2134): the
 * account's name (or e-mail, or number, as the service knows it) and the
 * day its premium ends, null when it has none now. */
export type DebridAccount = {
  service: DebridService
  account: string
  premiumUntil: string | null
}

/** The badge of the Casa's debrid key (#2134). */
export const DEBRID_STATUS = {
  active: ({ service, account, premiumUntil }: DebridAccount) => {
    const name = HOUSEHOLDS.page.debridServices[service]
    if (premiumUntil === null)
      return `${name} ativo: conta ${account}, sem premium agora.`
    return `${name} ativo: conta ${account}, premium até ${shortDate(premiumUntil)}.`
  },
  refused:
    'O serviço de debrid recusou a chave salva. Cole a chave de agora e salve de novo.',
}

/** The month's characters of the Casa's DeepL key (#2133). */
export type DeeplUsage = { used: number; limit: number }

/** What each service's active status carries. */
export type ServiceDetails = {
  opensubtitles: OpenSubtitlesAccount
  deepl: DeeplUsage
  debrid: DebridAccount
}

/** A count with the dot between thousands, as in pt-BR. */
const thousands = (count: number) =>
  String(count).replace(/\B(?=(\d{3})+(?!\d))/g, '.')

/** The badge of the Casa's DeepL key (#2133). */
export const DEEPL_STATUS = {
  active: ({ used, limit }: DeeplUsage) =>
    `Chave ativa: ${thousands(used)} de ${thousands(limit)} caracteres usados neste mês.`,
  refused:
    'O DeepL recusou a chave salva. Cole uma chave nova da API Free do DeepL.',
}

type ProviderSearch = 'unknown' | 'answered' | 'failed' | 'missing'
export type SubtitleProviders = {
  v3: ProviderSearch
  openSubtitles: ProviderSearch
  anonymousSpent: boolean
  subdl: ProviderSearch
  subsource: ProviderSearch
}

/** A linked account and an app search are independent. Never infer that a
 * provider answered just because its key was installed. */
export function providerLines(providers?: SubtitleProviders) {
  if (!providers) return []
  const search = (name: string, state: ProviderSearch, requiresKey = true) => {
    if (state === 'missing') return name + ' sem chave do app'
    if (state === 'failed') return name + ' falhou na última busca'
    if (state === 'answered') return name + ' respondeu à última busca'
    return (
      name +
      (!requiresKey
        ? ' sem busca recente'
        : ' com chave do app, sem busca recente')
    )
  }
  return [
    search('OpenSubtitles v3', providers.v3, false),
    search('OpenSubtitles.com', providers.openSubtitles),
    ...(providers.anonymousSpent && providers.openSubtitles !== 'missing'
      ? ['Cota sem conta esgotada. A conta da Casa tem cota própria.']
      : []),
    search('SubDL', providers.subdl),
    search('SubSource', providers.subsource),
  ]
}

/** The status of each service the Casa configured; one it did not is
 * left out. The debrid ones are a key each, in the Casa's order (#3447). */
export type ServiceStatuses = {
  [Service in Exclude<keyof ServiceDetails, 'debrid'>]?: ServiceStatus<
    ServiceDetails[Service]
  >
} & {
  subtitleProviders?: SubtitleProviders
  debrid?: readonly {
    service: DebridService
    status: ServiceStatus<DebridAccount>
    /** A play had the key refused, or found no premium, a few minutes ago,
     * whatever its account answers (#3451). */
    playRefused?: true
  }[]
}

/** A debrid key of the Casa, as its screens show it: never the key. */
export type DebridKey = {
  service: DebridService
  /** `YYYY-MM-DD`. */
  configuredOn: string
  /** Whether the Finder plays through this service yet. */
  plays: boolean
}

/** What a paired screen shows of a service. */
type DeviceStatus<Service extends keyof ServiceDetails> = ServiceStatus<
  Omit<ServiceDetails[Service], 'username' | 'account'>
>

/** A paired screen needs quotas and expiry, never the service login. */
export type DeviceStatuses = {
  /** Of the debrid, the first key, for an app of before `debridKeys`. */
  [Service in keyof ServiceDetails]?: DeviceStatus<Service>
} & {
  subtitleProviders?: SubtitleProviders
  debridKeys?: readonly {
    service: DebridService
    status: DeviceStatus<'debrid'>
    playRefused?: true
  }[]
}

/** The copy a status shares across services. */
export const SERVICE_STATUS = {
  unavailable: 'Não deu para conferir agora: o serviço não respondeu.',
}

/** The line a service's badge says. */
export function statusLine<Detail>(
  status: ServiceStatus<Detail>,
  copy: { active: (detail: Detail) => string; refused: string },
) {
  if (status.state === 'active') return copy.active(status.detail)
  return status.state === 'refused' ? copy.refused : SERVICE_STATUS.unavailable
}

/** The Acesso compartilhado as a Dono member sees it, the date already
 * written for the page. */
export type AccessStatus = {
  identifier?: string
  configuredOn?: string
  /** The password can be shown (#3205): to her on her own Conta only. */
  password?: true
  /** The last day its Link da Casa works; absent without one. */
  linkUntil?: string
}

/** A device of Aparelhos; `usedOn` is `YYYY-MM-DD`. */
export type PairedDevice = {
  id: string
  name?: string
  target?: boolean
  usedOn?: string
}

export type Member = { person: string; name: string; owner: boolean }
export type AdminPage = {
  name: string
  members: Member[]
  others: Member[]
  devices: string[]
  /** The same ones, by name and last use (#3206); absent from an older
   * server. */
  tvs?: PairedDevice[]
  chosen: number[]
  offered: { id: number; name: string }[]
  /** Its Coleção and Lista da Casa (#2988); null for one that did not
   * open. */
  collection: OwnedFilm[] | null
  wanted: WantedFilm[] | null
  /** The first of its debrid services, for an app of before `debridKeys`. */
  service?: string
  /** Its debrid services, in its order (#3449); absent from an older
   * server. */
  debridKeys?: readonly DebridKey[]
  /** The Casa may use a Chave do Finder (#3451); absent from an older
   * server. */
  platformKey?: boolean
  /** Its request for the Chave do Finder (#4022), and the day it was made
   * (`YYYY-MM-DD`); null with nothing to ask, absent from an older server. */
  keyRequest?: { requestedOn: string | null } | null
  /** The Casa has a DeepL key (#1944); the key never comes back. */
  deepl?: boolean
  openSubtitles: boolean
  /** The Acesso compartilhado (#2135); null without one. */
  access?: AccessStatus | null
  /** The live status of the services it configured (#2132). */
  status?: DeviceStatuses
  saved: boolean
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

export type AccountPage =
  | {
      keeper: string
      person: string
      name: string
      pin: boolean
      saved: boolean
    }
  | {
      /** The PIN and the files wait for her Conta. */
      confirmPin?: boolean
      person: string
      name: string
      /** Null for a profile without a Conta, which has no Perfil. */
      public: boolean | null
      showHistory: boolean
      titleNames?: { main: string; second: string }
      /** Her playback preferences and whether a PIN guards her profile (#1952). */
      playback: PlaybackPreferences
      pin: boolean
      /** Her Avatar's id (#1951); absent while she keeps her initial. */
      avatar?: string
      saved: boolean
    }

export type VisibilityChange = {
  action: 'public' | 'history'
  person: string
  value: boolean
}

type Controls = {
  web?: {
    className: string
    busy: Record<VisibilityChange['action'], boolean>
    form: (command: VisibilityChange, button: ReactNode) => ReactNode
  }
  save?: (command: VisibilityChange) => void
}
export type SwitchProps = Controls & {
  person: string
  action: VisibilityChange['action']
  title: string
  on: boolean
  description: string
}

export function AccountAdministration({
  open,
  showHistory,
  ...controls
}: Controls & { person: string; open: boolean; showHistory: boolean }) {
  return (
    <>
      <VisibilitySwitch
        {...controls}
        action="public"
        title="Perfil público"
        on={open}
        description="Qualquer pessoa com o link pode ver seu Perfil público."
      />
      <VisibilitySwitch
        {...controls}
        action="history"
        title="Mostrar meu Diário no Perfil"
        on={showHistory}
        description="Quem abre o seu Perfil ou segue você vê os filmes que você viu e as suas notas, também os importados. O que está como “só eu” não aparece."
      />
    </>
  )
}

export function DebridFields({
  select,
  secret,
  submit,
}: {
  select: (title: string, options: [string, string][]) => ReactNode
  secret: (label: string, limit: number, hint: string) => ReactNode
  submit: (title: string) => ReactNode
}) {
  const page = HOUSEHOLDS.page
  return (
    <>
      {select(page.debridService, Object.entries(page.debridServices))}
      {secret(page.debridKey, 8192, page.debridKeyHint)}
      {submit(page.debridSave)}
    </>
  )
}

export type DebridService = keyof typeof HOUSEHOLDS.page.debridServices

const DEBRID_KEY_PAGES: Record<DebridService, string> = {
  'real-debrid': 'https://real-debrid.com/apitoken',
  torbox: 'https://torbox.app/settings?section=account',
  alldebrid: 'https://alldebrid.com/apikeys',
  premiumize: 'https://www.premiumize.me/account',
}

/** Where each third-party service of the Casa page lives (#2131): where to
 * sign up and where to find the key, the same links on the web and the TV. */
export const SERVICE_SITES = {
  openSubtitles: {
    label: 'Criar conta no OpenSubtitles.com',
    url: 'https://www.opensubtitles.com/en/users/sign_up',
  },
  deepl: {
    signUp: {
      label: 'Criar conta no DeepL API Free',
      url: 'https://www.deepl.com/en/signup?cta=checkout&is_api=true&productId=api-developer',
    },
    key: {
      label: 'Ver sua chave no DeepL',
      url: 'https://www.deepl.com/en/your-account/keys',
    },
  },
  debrid: (service: DebridService) => ({
    label: `Pegar a chave no ${HOUSEHOLDS.page.debridServices[service]}`,
    url: DEBRID_KEY_PAGES[service],
  }),
}
