// A Casa's page (#2988, map #2937, D35), one view model for the site, the
// phone and the TV (ADR 0017): who is in it, its Serviços, its Coleção and
// the Lista da Casa, and what is on in Ajustes técnicos, with the words the
// three clients say. No key, login or device code is ever in it.

import {
  HOUSEHOLDS,
  OPEN_SUBTITLES,
  type DebridService,
} from './administration'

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
  debrid: DebridService | null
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
  access: 'Acesso compartilhado',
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

/** Ajustes técnicos, part by part: what each is and whether it is on. */
export function technicalRows(state: TechnicalState): readonly {
  id: TechnicalPart
  title: string
  detail: string
  on: boolean
}[] {
  const { page } = HOUSEHOLDS
  const row = (
    id: TechnicalPart,
    title: string,
    on: boolean,
    detail: string,
  ) => ({
    id,
    title,
    on,
    detail,
  })
  const { access, debrid, deepl, openSubtitles } = state
  const off = 'Desligado'
  return [
    row('acesso', HOUSEHOLD_PAGE.access, access, access ? 'Ligado' : off),
    row('tvs', HOUSEHOLD_PAGE.devices, !!state.devices, devices(state.devices)),
    row(
      'debrid',
      page.debrid,
      debrid !== null,
      debrid === null ? off : `${page.debridServices[debrid]} ligado`,
    ),
    row('deepl', page.deepl, deepl, deepl ? 'DeepL ligado' : off),
    row(
      'opensubtitles',
      OPEN_SUBTITLES.title,
      openSubtitles,
      openSubtitles ? 'Conta ligada' : off,
    ),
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
