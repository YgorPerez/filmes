// A Casa's page (#2988, map #2937, D35), one view model for the site, the
// phone and the TV (ADR 0017): who is in it, its Serviços, its Coleção and
// the Lista da Casa, and what is on in Ajustes técnicos, with the words the
// three clients say. No key, login or device code is ever in it.

import {
  HOUSEHOLDS,
  type DebridKey,
  type DebridService,
  type DeviceStatuses,
} from './administration'
import { shortDate } from './dates'

export type HouseholdMember = { person: string; name: string; owner: boolean }

/** A streaming service it has; `name` is null for one TMDB does not list
 * now. */
export type HouseholdService = {
  id: number
  name: string | null
  logo: string | null
}

export type HouseholdFilm = {
  film: string
  title: string
  year: number | null
  poster: string | null
}
export type OwnedFilm = HouseholdFilm & { format: 'disc' | 'file' }
export type WantedFilm = HouseholdFilm & {
  addedByName: string
  /** `YYYY-MM-DD`. */
  addedOn: string
}

/** What is on, never what is saved in it. */
export type TechnicalState = {
  access: boolean
  /** Null when the devices could not be read. */
  devices: number | null
  /** The first of the Casa's order (#3447), for an app of before
   * `debridKeys`. */
  debrid: DebridService | null
  /** Every one, in the Casa's order (#3449); absent from an older server. */
  debridKeys?: readonly Pick<DebridKey, 'service' | 'plays'>[]
  deepl: boolean
  openSubtitles: boolean
}

export type HouseholdHome = {
  household: string
  name: string
  members: HouseholdMember[]
  services: { chosen: HouseholdService[] }
  /** Null when it could not be read, as `wanted`. */
  collection: OwnedFilm[] | null
  wanted: WantedFilm[] | null
  technical: TechnicalState
}

/** The parts of Ajustes técnicos, by their address on the site. */
export type TechnicalPart =
  | 'acesso'
  | 'tvs'
  | 'debrid'
  | 'deepl'
  | 'opensubtitles'

export const HOUSEHOLD_PAGE = {
  technical: 'Ajustes técnicos',
  members: HOUSEHOLDS.page.members,
  services: 'Serviços',
  collection: 'Coleção',
  wanted: 'Queremos ver',
  access: 'Entrar na Casa',
  devices: 'Aparelhos',
  noServices: 'Nenhum streaming escolhido',
  unread: 'Não deu para conferir agora',
  /** A Serviço TMDB does not name now. */
  unknownService: (id: number) => `Serviço ${id}`,
  formats: { disc: 'disco', file: 'arquivo' },
} as const

/** "3 filmes", or that there is none. */
export const filmCount = (list: readonly unknown[] | null) => {
  if (list === null) return HOUSEHOLD_PAGE.unread
  if (list.length === 0) return 'Nenhum título'
  return list.length === 1 ? '1 título' : `${list.length} títulos`
}

/** Each part of the first page in a line. */
export const householdLines = ({
  members,
  services,
  collection,
  wanted,
}: HouseholdHome) => ({
  members: HOUSEHOLDS.members(members.map((m) => m.name)),
  services:
    HOUSEHOLDS.members(services.chosen.map(serviceName)) ||
    HOUSEHOLD_PAGE.noServices,
  collection: filmCount(collection),
  wanted: filmCount(wanted),
})

export const serviceName = ({
  id,
  name,
}: Pick<HouseholdService, 'id' | 'name'>) =>
  name ?? HOUSEHOLD_PAGE.unknownService(id)

const devices = (count: number | null) => {
  if (count === null) return HOUSEHOLD_PAGE.unread
  if (count === 0) return 'Nenhum aparelho'
  return count === 1 ? '1 aparelho' : `${count} aparelhos`
}

/** The services of Ajustes técnicos (#3204), in order. */
export const TECHNICAL_SERVICES = ['debrid', 'deepl', 'opensubtitles'] as const
export type TechnicalService = (typeof TECHNICAL_SERVICES)[number]

/** What each service is for: `purpose` on its row while it is off, `lead`
 * on its own page. */
export const SERVICE_WORDS: Record<
  TechnicalService,
  { title: string; purpose: string; lead: string }
> = {
  debrid: {
    title: HOUSEHOLDS.page.debridServices['real-debrid'],
    purpose: 'Filmes, séries e animes pela sua conta de debrid',
    lead: 'Os aparelhos da Casa tocam e baixam pela sua conta de debrid.',
  },
  deepl: {
    title: 'DeepL',
    purpose: 'Traduz legendas para o idioma do perfil',
    lead: 'Sem legenda no idioma do perfil, o Finder traduz a melhor em inglês.',
  },
  opensubtitles: {
    title: 'OpenSubtitles',
    purpose: 'Mais legendas, pela sua conta',
    lead: 'As legendas do OpenSubtitles.com entram pela sua conta, com a cota dela.',
  },
}

const debridNames = HOUSEHOLDS.page.debridServices

/** A service by its name: the debrid, by the ones the Casa has. */
export const serviceTitle = (
  service: TechnicalService,
  debrid: readonly DebridService[] = [],
) =>
  service === 'debrid' && debrid.length > 0
    ? HOUSEHOLDS.members(debrid.map((one) => debridNames[one]))
    : SERVICE_WORDS[service].title

/** Whether `title` is the debrid's, whichever services it names: they may
 * change while its part is open. */
export const isDebridTitle = (title: string) =>
  Object.values(debridNames).some((name) => title.startsWith(name))

/** "TorBox configurado em 12 nov 2026", of one of the Casa's keys. */
export const debridSaved = ({
  service,
  configuredOn,
}: Pick<DebridKey, 'service' | 'configuredOn'>) =>
  HOUSEHOLDS.page.debridConfigured(
    debridNames[service],
    shortDate(configuredOn),
  )

/** The debrid services saved that the Finder does not play through yet, when
 * no other one plays. */
export function debridWaiting(
  keys: readonly Pick<DebridKey, 'service' | 'plays'>[],
) {
  if (keys.length === 0 || keys.some(({ plays }) => plays)) return undefined
  return HOUSEHOLDS.page.debridWaiting(
    keys.map(({ service }) => debridNames[service]),
  )
}

type KeyAnswer = NonNullable<DeviceStatuses['debridKeys']>[number]

const needsFixing = ({ status, playRefused }: KeyAnswer) =>
  playRefused === true ||
  status.state === 'refused' ||
  (status.state === 'active' && status.detail.premiumUntil === null)

/** What a Dono reads of the Chave do Finder (#3451): that the Casa may use it,
 * and that it covers for the Casa's keys while every one that plays needs
 * fixing. A service that is down needs none. */
export function platformKeyLines(
  may: boolean | undefined,
  keys: readonly Pick<DebridKey, 'service' | 'plays'>[],
  answers: readonly KeyAnswer[] = [],
): { may?: string; covers?: string } {
  if (!may) return {}
  const playing = keys.filter(({ plays }) => plays)
  const covers =
    playing.length > 0 &&
    playing.every(({ service }) =>
      answers.some((one) => one.service === service && needsFixing(one)),
    )
  return {
    may: HOUSEHOLDS.page.platformKeyMay,
    covers: covers ? HOUSEHOLDS.page.platformKeyCovers : undefined,
  }
}

/** The debrid's row: on, how many keys, or that none of them plays yet. */
function debridDetail(keys: NonNullable<TechnicalState['debridKeys']>) {
  if (keys.length === 0) return SERVICE_WORDS.debrid.purpose
  return (
    debridWaiting(keys) ??
    (keys.length === 1 ? 'Ligado' : HOUSEHOLDS.page.debridCount(keys.length))
  )
}

/** Ajustes técnicos, part by part, in the order of the site (#3204): Entrar
 * na Casa, the services and the devices, each with whether it is on. */
export function technicalRows(state: TechnicalState): readonly {
  id: TechnicalPart
  title: string
  detail: string
  on: boolean
}[] {
  const { access, debrid, deepl, openSubtitles } = state
  const keys =
    state.debridKeys ?? (debrid ? [{ service: debrid, plays: true }] : [])
  const service = (id: TechnicalService, on: boolean) => ({
    id,
    title: serviceTitle(id),
    on,
    detail: on ? 'Ligado' : SERVICE_WORDS[id].purpose,
  })
  return [
    {
      id: 'acesso',
      title: HOUSEHOLD_PAGE.access,
      on: access,
      detail: access ? 'Ligado' : 'Desligado',
    },
    {
      id: 'debrid',
      title: serviceTitle(
        'debrid',
        keys.map((key) => key.service),
      ),
      on: keys.length > 0,
      detail: debridDetail(keys),
    },
    service('deepl', deepl),
    service('opensubtitles', openSubtitles),
    {
      id: 'tvs',
      title: HOUSEHOLD_PAGE.devices,
      on: !!state.devices,
      detail: devices(state.devices),
    },
  ]
}

/** The way to them, on the first page: what they are, in plain words, and
 * how many are on. */
export function technicalLine(state: TechnicalState) {
  const on = technicalRows(state).filter((row) => row.on).length
  return `Reprodução, legendas e aparelhos · ${
    on === 0 ? 'nada ligado' : on === 1 ? '1 ligado' : `${on} ligados`
  }`
}

/** The words of the Aparelhos (#3204). */
export const DEVICE_WORDS = {
  used: (day: string) => `Último uso em ${day}`,
  unknown: 'Sem uso registrado',
  paired: (day: string) => `Conectado em ${day}`,
  connect: 'Conectar',
  clean: 'Limpar',
  cleanLead: 'Sem uso há 30 dias ou mais. Para voltar, é só conectar de novo.',
  cleanSubmit: (count: number) =>
    count === 1 ? 'Desconectar 1 aparelho' : `Desconectar ${count} aparelhos`,
  disconnect: 'Desconectar',
  approve: 'Autorizar com código',
} as const

/** "Último uso em 3 mai 2026", of a `YYYY-MM-DD`. */
export const lastUse = ({ usedOn }: { usedOn?: string }) =>
  usedOn ? DEVICE_WORDS.used(shortDate(usedOn)) : DEVICE_WORDS.unknown

/** Each device by the name it says, with the last letters of its id only
 * when another has the same name. */
export function namedDevices<
  T extends { id: string; name?: string; target?: boolean },
>(devices: readonly T[]) {
  const nameOf = ({ name, target }: T) => name ?? (target ? 'TV' : 'Aparelho')
  return devices.map((device) => {
    const name = nameOf(device)
    const alone = devices.filter((other) => nameOf(other) === name).length === 1
    const label = alone
      ? name
      : `${name} · ${device.id.slice(-4).toUpperCase()}`
    return { ...device, label }
  })
}

/** Who may change the Casa: its Donos. `viewer` reads as "você", first. */
export function managersLine(
  members: readonly HouseholdMember[],
  viewer?: string,
) {
  const owners = members.filter((m) => m.owner)
  const you = owners.some((m) => m.person === viewer)
  const names = owners.filter((m) => m.person !== viewer).map((m) => m.name)
  return `Quem pode mudar: ${HOUSEHOLDS.members(you ? ['você', ...names] : names)}.`
}

/** Ajustes técnicos on the site: `slug`'s page, with its first query. `view`
 * is the page of one of its services or devices (#3204). */
export const householdTechnicalPath = (slug: string, view = 'tecnicos') =>
  `/casas/${encodeURIComponent(slug)}?ajustes=${view}`

export { HOUSEHOLD_LINK_PATH } from './app-links'

/** The Link da Casa as a device gets it: the address on its own site, and
 * "27 nov 2026", the day it stops. */
export type HouseholdLinkShown = { path: string; until: string }

/** The words of Entrar na Casa (#3205). */
export const ENTER_WORDS = {
  title: HOUSEHOLD_PAGE.access,
  none: 'Com um identificador e uma senha, qualquer pessoa entra na Casa sem uma Conta e escolhe o perfil.',
  identifier: 'Identificador',
  password: 'Senha',
  copy: 'Copiar',
  copied: 'Copiado',
  show: 'Mostrar',
  hide: 'Esconder',
  share: 'Compartilhar',
  change: 'Mudar',
  create: 'Criar identificador e senha',
  /** Saved before the password could be shown. */
  again:
    'Esta senha foi salva antes de o site poder mostrá-la. Salve de novo para ver; pode ser a mesma.',
  rules:
    'Identificador de 4 a 48 letras sem acentos, números ou hífens. Senha de pelo menos 4 caracteres.',
  ends: 'Salvar tira quem já entrou com a senha ou o link e cancela o link.',
  linkLead: (until: string) =>
    `Quem abrir entra na Casa sem digitar nada. Vale para quantas pessoas você quiser, até ${until}.`,
  linkOn: (until: string) => `Link ativo até ${until}`,
  linkImage: 'QR do link da Casa',
  shareTitle: 'Entrar na Casa',
  shareText: (name: string) => `Entre em “${name}” no Finder:`,
  copyBoth: 'Copiar identificador e senha',
  both: (identifier: string, password: string) =>
    `Identificador: ${identifier}\nSenha: ${password}`,
  /** On the TV (#3206): what the row opens, and who opens it. */
  shareOnTv: 'Mostra o QR do link nesta TV',
  confirm: (person: string) =>
    `Só quem é Dono mostra o link da Casa. Confirme no celular, na Conta de @${person}.`,
  cancel: 'Cancelar link',
  cancelled: 'Link cancelado. Quem já entrou continua até a senha mudar.',
  /** Beside taking a Dono out of the Casa. */
  goOn: 'A senha e o link da Casa continuam valendo. Para acabar com os dois, mude a senha em Ajustes técnicos.',
  failed: 'Não deu certo agora. Tente de novo.',
} as const

/** The words of the page the link opens. */
export const INVITE_WORDS = {
  title: (name: string) => `Entrar em “${name}”`,
  lead: 'Você escolhe um perfil e vê o que a Casa vê, sem criar uma Conta.',
  leaves: 'Você sai da Casa aberta neste navegador.',
  here: 'Este aparelho já está nesta Casa.',
  notNow: 'Agora não',
  /** On the site, in a phone that may have the app. */
  installed: 'Tem o Finder neste celular?',
  openApp: 'Abrir no Finder',
  install: 'Instalar o Finder',
  afterInstall: 'Depois de instalar, volte aqui e toque em Abrir no Finder.',
  enter: 'Entrar na Casa',
  signedIn:
    'Você já entrou com a sua Conta neste navegador, e ela continua. O link serve para um navegador sem Conta.',
  home: 'Ir para o início',
  closedTitle: 'Este link não abre a Casa',
  closed:
    'Abra o link de novo. Se não der, ele foi cancelado, passou do prazo ou veio cortado: peça outro.',
  busy: 'Muitas tentativas. Tente de novo em um minuto.',
  failed: 'Não deu para abrir agora. Confira a conexão e tente de novo.',
  retry: 'Tentar de novo',
  other: 'Entrar com identificador e senha',
  /** Once in, on the site and the phone (#4027). */
  tvTitle: 'Quer o Finder na sua TV?',
  tvLead: 'Você já está na Casa. O guia mostra o caminho para a sua TV.',
} as const

/** What only the app says of leaving the Casa (#3206), since it keeps
 * downloads: the site never loads these. */
export const APP_INVITE_WORDS = {
  leavesDevice: (television: boolean) =>
    television
      ? 'Esta TV sai da Casa em que está, e os downloads dela são apagados.'
      : 'Este celular sai da Casa em que está, e os downloads dele são apagados.',
  /** From the picker, where nobody's profile is open: it names no one. */
  leavesAnyone: {
    title: 'Sair da Casa em que está?',
    text: (television: boolean) =>
      `Uma mudança feita sem internet em algum perfil ${television ? 'desta TV' : 'deste celular'} e ainda não enviada pode se perder. Para enviar antes, abra o perfil com internet.`,
  },
} as const
