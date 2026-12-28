import { SERVICE_NAMES, type ServiceId } from '@filmes/engine/service-ids'
import { listed, plural } from './words.ts'

// The connected services of a Pessoa (#4196), as the site shows them and as the app and the TV will (#4231): what is true of each
// one, and the words for it. A service of its own only adds an entry to `CONSENTS`; what it lists, sends and may undo comes
// from the server.

/** How a service and the Finder keep each other up to date: `both` reads and
 * sends, `write` only sends, and `file` has no connection, only the file she
 * brings. */
export type ServiceWay = 'both' | 'write' | 'file'

/** A title, or some of its Episódios, with no place in the Finder. */
export interface WaitingView {
  readonly key: string
  readonly kind: 'film' | 'show'
  /** Null when it may be adult: its name is not kept. */
  readonly name: string | null
  readonly year: number | null
  readonly number: string
  /** Its page on the service. */
  readonly page: string | null
  readonly reason: string
  /** The Título, when that much is known: only its Episódios wait. */
  readonly title: string | null
  readonly episodes: number
}

export interface ServiceView {
  readonly service: ServiceId
  readonly way: ServiceWay
  readonly connected: boolean
  /** She disconnected, or the service ended it, and what came stays here. */
  readonly remains: boolean
  /** Titles of the connection in her data. */
  readonly titles: number
  /** Notas of the service that gave way to hers in the Finder. */
  readonly own: number
  readonly waiting: readonly WaitingView[]
  /** Episódios she took out here that the service can only go on counting. */
  readonly counted: number
  readonly syncing: boolean
  /** The last whole sync, in milliseconds; null before the first one. */
  readonly syncedAt: number | null
  readonly failed: boolean
  /** Nothing is asked of the service until then: it takes no more of her
   * requests, or its reading did not end in time (`slow`). */
  readonly waitUntil: number | null
  readonly slow: boolean
  /** When she has to connect again, where the access cannot be renewed. */
  readonly endsAt: number | null
  /** Little of it is left: she may connect again now, over the one she has. */
  readonly endsSoon: boolean
  /** Too much of her list there is gone at once: it waits for her. */
  readonly stopped: {
    readonly id: string
    readonly titles: number
    readonly of: number
  } | null
  /** What the Finder sent there and she may still take back. */
  readonly undo: {
    readonly until: number
    readonly changes: number
    /** Whether it sees what she changed there since. */
    readonly checks: boolean
    readonly running: boolean
    /** How many changes the last undo left there. */
    readonly stayed: number
  } | null
  /** Of a service that is only written to, entry by entry (#4199). */
  readonly sends?: SendsView | null
}

/** A title her last file did not have, which she may have added there since. */
export interface AskedView {
  /** Its entry there: a show in several parts has one for each. */
  readonly id: number
  readonly name: string
  readonly year: number | null
}

export interface SendsView {
  /** Nothing goes until she brings a file of her list. */
  readonly needsFile: boolean
  /** How many titles wait for the next sends. */
  readonly left: number
  readonly asks: readonly AskedView[]
}

/** A service as the app has it (#4231): besides the site's view, how she
 * connects it there. `page`: on the service's own page, which the site opens;
 * `password`: she types her password of it in the app. */
export interface AppServiceView extends ServiceView {
  readonly login: 'page' | 'password'
}

export interface AppServices {
  readonly child: boolean
  readonly services: readonly AppServiceView[]
}

/** What she does on the phone's screen. `entrar` connects a service that
 * takes her password; the others go through the site. */
export type ServiceAct =
  | { readonly action: 'sincronizar' | 'desfazer' | 'desconectar' }
  | {
      readonly action: 'responder'
      readonly stop: string
      readonly answer: 'tirar' | 'devolver'
    }
  | { readonly action: 'dispensar'; readonly key: string }
  /** Her word on `asks`: the ones she saw, by their `id`. */
  | {
      readonly action: 'criar'
      readonly answer: 'criar' | 'deixar'
      readonly ids: readonly number[]
    }
  | {
      readonly action: 'entrar'
      readonly consent: true
      readonly username: string
      readonly password: string
    }

/** What came of it, with the screen as it is now. */
export interface ServiceActDone {
  readonly notice: ServiceNotice | null
  readonly page: AppServices
}

/** A service on the TV: only what a room may see. `code`: she may connect it
 * there, with a code she types on another device. */
export interface TvServiceView {
  readonly service: ServiceId
  readonly way: ServiceWay
  readonly connected: boolean
  readonly syncing: boolean
  readonly code: boolean
  /** When her access ends, if that is soon: she connects again. */
  readonly endsAt?: number | null
}

export interface TvServices {
  readonly child: boolean
  readonly services: readonly TvServiceView[]
}

/** The code the TV shows: `page` is where she types it, `every` how long to
 * wait between two questions and `left` how long it lasts, in milliseconds. */
export interface TvServiceCode {
  readonly code: string
  readonly page: string
  readonly link: string
  readonly every: number
  readonly left: number
}

export type TvCodeState = 'waiting' | 'connected' | 'over'

/** What came of one question. The yes brings the list as it is then: the
 * approval of the TV may be over by that time. */
export type TvCodeAnswer = { readonly every: number } & (
  | { readonly state: Exclude<TvCodeState, 'connected'> }
  | { readonly state: 'connected'; readonly page: TvServices }
)

/** How the wait for a code ended. `ended`: the site takes no more questions
 * by this approval; `lost`: the answers stopped coming; `locked`: her profile
 * closed on this TV, and the code still has `left` ms. */
export type TvCodeEnd =
  | { readonly end: 'connected'; readonly page: TvServices }
  | { readonly end: 'over' | 'lost' | 'ended' }
  | { readonly end: 'locked'; readonly left: number }

/** The site answered, and said no: on the TV, her approval is over or never
 * came. */
export const isRefused = (error: unknown) => hasCode(error, 'refused')
/** Her profile closed on this TV: the proof of its PIN ran out. Her approval
 * stands. */
export const isLocked = (error: unknown) => hasCode(error, 'locked')
const hasCode = (error: unknown, code: string) =>
  error instanceof Object && 'code' in error && error.code === code

/** The services this version of the app can show. The site may offer one that
 * came after it: it has no name and no words here, or the way she connects it
 * is unknown, and the screen asks for an update instead. */
export function shownServices<
  V extends { service: ServiceId; way: ServiceWay; connected: boolean },
>(services: readonly V[]): { shown: V[]; newer: boolean } {
  const shown = services.filter(
    ({ service, way, connected }) =>
      Object.hasOwn(SERVICE_NAMES, service) &&
      (way === 'file' || connected || isConnectable(service)),
  )
  return { shown, newer: shown.length < services.length }
}

/** Why a step of the app did not go through, by what the device gives of the
 * answer: the site's own reasons, and the ones a page of the site never has. */
export type AppServiceError =
  | ServiceError
  | 'offline'
  /** Too many steps in a minute. */
  | 'devagar'
  /** Her Conta left this phone. */
  | 'conta'
  /** The site is older than the app. */
  | 'antigo'
export function serviceErrorOf(error: unknown): AppServiceError {
  const { code, message } =
    error instanceof Object
      ? (error as { code?: unknown; message?: unknown })
      : {}
  if (code === 'pair') return 'conta'
  if (code === 'missing') return 'antigo'
  if (code !== 'refused') return 'offline'
  if (message === 'busy') return 'devagar'
  return isServiceError(message) ? message : 'falha'
}

/** Asks until she says yes to the code, or it ends; null once she left the
 * page. A question lost on the way is no answer, and the next one may bring
 * it. */
export async function followCode(
  ask: () => Promise<TvCodeAnswer>,
  { every, left }: Pick<TvServiceCode, 'every' | 'left'>,
  {
    wait,
    here,
    now = Date.now,
  }: {
    wait: (ms: number) => Promise<void>
    here: () => boolean
    now?: () => number
  },
): Promise<TvCodeEnd | null> {
  const until = now() + left
  let pause = every
  let lost = 0
  for (;;) {
    await wait(pause)
    if (!here()) return null
    if (now() >= until) return { end: 'over' }
    try {
      const answer = await ask()
      lost = 0
      pause = answer.every
      if (!here()) return null
      if (answer.state === 'connected')
        return { end: 'connected', page: answer.page }
      if (answer.state === 'over') return { end: 'over' }
    } catch (error) {
      // The device reports a request that failed; here it only counts.
      if (!here()) return null
      if (isRefused(error)) return { end: 'ended' }
      if (isLocked(error)) return { end: 'locked', left: until - now() }
      if (++lost === LOST) return { end: 'lost' }
    }
  }
}
/** Questions in a row with no answer before the page gives up. */
const LOST = 5

/** What a form of the screen did, as it says when she comes back. */
export const SERVICE_NOTICES = [
  'confirmada',
  'mantida',
  'desfeito',
  'dispensado',
  'respondido',
] as const
export type ServiceNotice = (typeof SERVICE_NOTICES)[number]
export const isServiceNotice = (value: unknown): value is ServiceNotice =>
  (SERVICE_NOTICES as readonly unknown[]).includes(value)

/** Why a form of the screen did nothing. `servico`: the service did not end
 * the connection; `apagar`: she disconnected, and what came is still here;
 * `mudou`: the question she answered is another by now. */
export const SERVICE_ERRORS = [
  'servico',
  'consentimento',
  // Of a login with a password: none came, the service did not take it, too
  // many tries of hers or of everybody's, or no answer.
  'dados',
  'senha',
  'tentativas',
  'fila',
  'indisponivel',
  'apagar',
  'mudou',
  'falha',
] as const
export type ServiceError = (typeof SERVICE_ERRORS)[number]
export const isServiceError = (value: unknown): value is ServiceError =>
  (SERVICE_ERRORS as readonly unknown[]).includes(value)

/** Whether something of it goes on now, and the screen looks again. */
export const isBusy = ({ connected, syncing, undo, waitUntil }: ServiceView) =>
  connected && (syncing || (undo?.running === true && waitUntil === null))

/** Where MyAnimeList gives her the file of her list (#5146), signed in there. */
export const MAL_EXPORT = 'https://myanimelist.net/panel.php?go=export'

const WHEN =
  'ao conectar, quando você abre o Finder ou uma Sessão (no máximo a cada 15 minutos), quando algo seu muda no Finder e quando você pedir aqui'
const GRANT = (name: string) =>
  `a autorização que o ${name} dá, cifrada. A sua senha nunca passa por aqui`

export interface Consent {
  /** She types her password of the service here: it has no page to ask her. */
  readonly password?: true
  /** What is read, kept on the server and sent, before she says yes. */
  readonly does: readonly {
    readonly title: string
    readonly items: readonly string[]
  }[]
  /** What disconnecting takes and leaves. */
  readonly leaving: string
  /** Where the two cannot say the same, for who is connected. */
  readonly differs?: string
}

/** The services she can connect, each with what her yes is to. */
export const CONSENTS = {
  trakt: {
    does: [
      {
        title: 'O Finder lê do seu Trakt',
        items: [
          'o histórico, as notas e a lista para ver, de filmes e séries, e as séries que você largou',
          'uma série que você só escondeu do progresso no Trakt pode entrar aqui como Larguei',
          WHEN,
        ],
      },
      {
        title: 'O Finder guarda no servidor dele',
        items: [
          'essa lista, com o nome, os números e as datas de cada título. Ela continua no seu gosto depois de desconectar, até você tirar em Importar',
          GRANT('Trakt'),
        ],
      },
      {
        title: 'O Finder envia ao seu Trakt',
        items: [
          'ao conectar, o histórico, as notas, a lista para ver e as séries largadas que já estão aqui, inclusive o que veio de outros serviços',
          'depois, o que mudar nos filmes e episódios vistos, nas notas, na lista para ver e nas séries largadas, inclusive o que você tirar',
          'as séries pausadas ficam só no Finder: o Trakt não tem lugar para elas',
          'o que o Trakt já tem não vai de novo. Um título que você viu mais de uma vez lá, o Finder não tira de lá',
        ],
      },
    ],
    leaving:
      'Ao desconectar, o Finder para de ler e de enviar e apaga a autorização. O que já entrou no seu gosto fica, e o seu histórico no Trakt continua como está, com o que o Finder enviou.',
  },
  simkl: {
    does: [
      {
        title: 'O Finder lê do seu Simkl',
        items: [
          'o que você viu, as notas, os estados e a lista para ver, de filmes, séries e animes',
          WHEN,
        ],
      },
      {
        title: 'O Finder guarda no servidor dele',
        items: [
          'essa lista, com o nome, os números e as datas de cada título, enquanto você estiver conectado',
          GRANT('Simkl'),
          'nada de título adulto, nem o nome',
        ],
      },
      {
        title: 'O Finder envia ao seu Simkl',
        items: [
          'ao conectar, o histórico que já está aqui, inclusive o que veio de outros serviços',
          'depois, o que mudar nos filmes e episódios vistos, nas notas, nos estados e na lista para ver, inclusive o que você tirar',
        ],
      },
    ],
    leaving:
      'Ao desconectar, o Finder apaga a autorização e o que veio só do Simkl. O que você marcou aqui ou trouxe de outro lugar fica, e a sua lista no Simkl continua como está, com o que o Finder enviou.',
  },
  anilist: {
    differs:
      'O AniList só guarda até que episódio você foi. Um episódio que você desmarca aqui no meio continua contado lá, e um marcado depois de um que falta espera você marcar os do meio.',
    does: [
      {
        title: 'O Finder lê do seu AniList',
        items: [
          'os animes da sua lista: até que episódio você viu, a nota, o estado (vendo, para ver, pausado, largado ou terminado), se está revendo e os dias em que começou e terminou',
          'o AniList não diz em que dia você viu cada episódio: os do meio entram sem data',
          'antes de mudar um anime lá, se ele tem anotações ou listas suas, só para não apagar nada disso. O texto não é guardado',
          'mangás, favoritos, atividades e mensagens ficam de fora',
          WHEN,
        ],
      },
      {
        title: 'O Finder guarda no servidor dele',
        items: [
          'essa lista, com o nome, os números e as datas de cada anime, enquanto você estiver conectado',
          'como estava cada anime que ele mudar lá, por 30 dias, para poder desfazer',
          `${GRANT('AniList')}. Ela vale por um ano, e o Finder avisa aqui 30 dias antes do fim`,
          'nada de título adulto, nem o nome',
        ],
      },
      {
        title: 'O Finder envia ao seu AniList',
        items: [
          'ao conectar, os animes que já estão aqui: episódios vistos, notas, estados e lista para ver, inclusive o que veio de outros serviços. Filmes e séries que não são anime não vão',
          'depois, o que mudar neles, inclusive o que você tirar',
          'o AniList só guarda até que episódio você foi: um episódio marcado depois de um que falta espera aqui até você marcar os do meio',
          'se você desmarcar aqui os últimos episódios vistos, o progresso de lá volta junto. Um episódio desmarcado no meio continua contado lá',
          'as suas anotações, as suas listas e o que você está revendo ficam como estão',
          'a nota vai na escala que você usa lá. Uma nota sua mais exata, como 87 de 100, só muda se você der outra aqui',
        ],
      },
    ],
    leaving:
      'Ao desconectar, o Finder apaga a autorização e o que veio só do AniList. O que você marcou aqui ou trouxe de outro lugar fica, e a sua lista no AniList continua como está, com o que o Finder enviou. O AniList não deixa o Finder cancelar a autorização de lá: se quiser, remova o Finder em Settings, Apps, no site dele.',
  },
  kitsu: {
    password: true,
    does: [
      {
        title: 'O Finder lê do seu Kitsu',
        items: [
          'os animes da sua lista, com os episódios vistos, a nota, o estado e as datas',
          'das suas anotações, só se existem, para não apagar um anime que tem uma. Os mangás e os títulos adultos ficam de fora',
          WHEN,
        ],
      },
      {
        title: 'O Finder guarda no servidor dele',
        items: [
          'essa lista, com o nome, os números e as datas de cada anime, enquanto você estiver conectado',
          'a autorização que o Kitsu dá em troca da sua senha, cifrada. A senha não é guardada',
        ],
      },
      {
        title: 'O Finder envia ao seu Kitsu',
        items: [
          'ao conectar, os animes que já estão aqui, inclusive o que veio de outros serviços. Uma lista grande vai aos poucos, em mais de uma sincronização',
          'depois, o que mudar nos episódios vistos, nas notas e nos estados. Um anime que você tirar daqui só sai de lá se não tiver anotações nem reprises',
          'o Kitsu guarda só quantos episódios você viu. O que você desmarcar aqui sai dessa conta se forem os últimos e se o número de lá não tiver mudado. Um episódio do meio continua contado lá',
        ],
      },
    ],
    leaving:
      'Ao desconectar, o Finder apaga a autorização e o que veio só do Kitsu. O que você marcou aqui ou trouxe de outro lugar fica, e a sua lista no Kitsu continua como está, com o que o Finder enviou.',
  },
  myanimelist: {
    does: [
      {
        title: 'O Finder lê só o arquivo que você importa',
        items: [
          'a sua lista de lá não é lida pela conexão. O que você mudar no MyAnimeList só chega ao Finder com um arquivo novo',
          'um episódio já visto no Finder continua visto. Se você baixar o progresso lá e importar o arquivo, o próximo envio o sobe de novo',
          'uma nota que você deu no Finder também continua. Se você a tirar lá e importar o arquivo, o próximo envio a manda de novo',
          'nada é enviado antes do primeiro arquivo: é ele que diz o que já está na sua lista',
        ],
      },
      {
        title: 'O Finder guarda no servidor dele',
        items: [
          'o que o seu último arquivo dizia de cada anime e o que o Finder enviou depois, para não passar por cima do que é seu e para você poder desfazer o envio por 30 dias',
          GRANT('MyAnimeList'),
        ],
      },
      {
        title: 'O Finder envia ao seu MyAnimeList',
        items: [
          'até que episódio você viu, a nota e o estado dos animes do arquivo, como aparecem no Finder, inclusive o que chegou aqui por outro serviço ou por outro arquivo',
          'um anime que o arquivo não tem só é criado lá depois que você confirmar, um por um ou todos de uma vez',
          'a nota de uma série que o Finder calcula pelas notas dos episódios ou das partes não é enviada: só vai a que você ou outro serviço deu',
          'se você tirar a sua nota aqui, vai a que sobrar de outro serviço ou arquivo. Sem nenhuma, a nota de lá é apagada',
          'se você apagar do Finder o arquivo de outro serviço, o que só ele tinha e o Finder enviou sai de lá também. Se você desconectar o serviço, o que foi enviado fica lá, mas o estado do anime pode mudar para o que ainda valer no Finder',
          'uma série que lá são várias entradas recebe em cada uma os episódios dela. A nota e o estado da série inteira ficam só no Finder',
          'se você mudou um anime lá depois do último arquivo, o próximo envio desse anime pode passar por cima. Importe um arquivo novo antes',
          'nada de título adulto',
          WHEN,
        ],
      },
    ],
    leaving:
      'Ao desconectar, o Finder para de enviar e apaga a autorização e o registro do que enviou. A sua lista no MyAnimeList continua como está, e o que veio do arquivo fica no Finder. Para enviar de novo, conecte e importe um arquivo novo.',
  },
} as const satisfies Partial<Record<ServiceId, Consent>>

export type ConnectableService = keyof typeof CONSENTS
export const isConnectable = (
  service: ServiceId,
): service is ConnectableService => service in CONSENTS

/** Whether its panel asks for the file: with a connection to be had, that
 * comes first (#5146). */
export const takesFile = ({ way, connected }: ServiceView) =>
  way === 'file' || (way === 'write' && connected)

/** Whether she connects it with her password there. */
export const asksPassword = (service: ConnectableService) =>
  'password' in CONSENTS[service]

const count = (n: number) => n.toLocaleString('pt-BR')

export const SERVICES_WORDS = {
  title: 'Serviços conectados',
  lead: 'O que você marca no Finder e nos outros serviços fica igual dos dois lados.',
  /** With only services the Finder does not read. */
  leadWrite:
    'O que você marca no Finder vai para os serviços que você conectar.',
  /** With one the Finder does not read among the others. */
  leadBut: (name: string) =>
    `O que você marca no Finder e nos outros serviços fica igual dos dois lados, menos no ${name}, que só recebe.`,
  login: 'Entre com a sua conta Google para conectar os seus serviços.',
  google: 'Entrar com Google',
  child:
    'O perfil de uma criança não conecta contas de fora. A lista dela não sai do Finder.',
  /** The one line of a service that is not connected. */
  offer: (service: ServiceId) =>
    service === 'trakt'
      ? 'Filmes e séries: histórico, notas, lista para ver e séries largadas.'
      : service === 'myanimelist'
        ? 'Animes: o Finder envia o que você viu, as notas e os estados.'
        : service === 'anilist' || service === 'kitsu'
          ? 'Só animes: episódios vistos, notas, estados e lista para ver.'
          : 'Filmes, séries e animes: histórico, notas, estados e lista para ver.',
  connected: 'Conectado',
  onlyFile: 'Só por arquivo',
  before: 'O que é lido, guardado e enviado',
  consent: 'Autorizo a leitura, a guarda e o envio descritos acima',
  consentWrite: 'Autorizo a guarda e o envio descritos acima',
  connect: (name: string) => `Conectar o ${name}`,
  after: (name: string) =>
    `O ${name} pede que você entre e aprove. Depois você volta para esta página, e a sincronização começa.`,
  afterWrite: (name: string) =>
    `O ${name} pede que você entre e aprove. Depois você volta para esta página. O envio começa com o arquivo da sua lista.`,
  /** The login with her password there, before she types it. */
  password: {
    warning: (name: string) =>
      `O ${name} não tem uma página de autorização: só dá para conectar com a sua senha de lá. Ela passa uma vez pelo servidor do Finder, que a troca por uma autorização no ${name} e a descarta. A senha não fica guardada nem aparece em registro nenhum.`,
    username: (name: string) => `E-mail ou nome de usuário do ${name}`,
    secret: (name: string) => `Senha do ${name}`,
    after: 'A sincronização começa assim que você conectar.',
  },
  syncing: {
    both: 'Lendo a sua lista e enviando o que falta lá. A primeira vez pode levar alguns minutos; você pode sair desta página.',
    write:
      'Enviando o que falta lá. A primeira vez pode levar alguns minutos; você pode sair desta página.',
  },
  never: {
    both: 'A sua lista ainda não foi lida.',
    write: 'Nada foi enviado ainda.',
  },
  last: {
    both: (at: string) => `Última sincronização: ${at}`,
    write: (at: string) => `Último envio: ${at}`,
  },
  /** A service the Finder does not read. */
  oneWay: (name: string) =>
    `O Finder só envia ao ${name}. O que você mudar lá só entra aqui com um arquivo novo.`,
  brought: (n: number, name: string) =>
    `${plural(n, 'título', 'títulos')} do ${name} no Finder`,
  own: (n: number) =>
    `${plural(n, 'título já tinha', 'títulos já tinham')} uma nota sua no Finder: vale a que você deu aqui.`,
  counted: (n: number, name: string) =>
    `${plural(n, 'episódio que você desmarcou aqui continua contado', 'episódios que você desmarcou aqui continuam contados')} no ${name}: lá só dá para tirar os últimos.`,
  now: { both: 'Sincronizar agora', write: 'Enviar agora' },
  failed: (name: string) =>
    `A última sincronização com o ${name} não deu certo. O que já entrou continua, e o Finder tenta de novo na sua próxima visita.`,
  failedWrite: (name: string) =>
    `O último envio ao ${name} não deu certo. Nada se perdeu, e o Finder tenta de novo na sua próxima visita.`,
  wait: (name: string, at: string) =>
    `O Finder deu um tempo nos pedidos ao seu ${name} e volta a sincronizar depois de ${at}.`,
  /** The reading passed the time the Finder gives it. */
  slow: (name: string, at: string) =>
    `A última leitura do seu ${name} não terminou em 4 minutos, e o Finder parou. Enquanto ela não terminar, nada entra nem sai. Ele tenta de novo depois de ${at}. Com uma lista muito grande, isso pode se repetir.`,
  endsAt: (name: string, at: string) =>
    `O ${name} pede uma nova autorização em ${at}. Até lá, nada muda.`,
  /** The same, with little time left. */
  endsSoon: (name: string, at: string) =>
    `A autorização do ${name} acaba em ${at}, e ele não a renova sozinho. Conecte de novo antes disso para a sincronização não parar. Nada do que já está aqui ou lá se perde.`,
  again: (name: string) => `Conectar o ${name} de novo`,
  disconnect: (name: string) => `Desconectar o ${name}`,
  /** Before she disconnects with something to undo. */
  undoEnds: (name: string) =>
    `Ao desconectar, o registro do que o Finder enviou ao ${name} é apagado na hora, e não dá mais para desfazer. Se quiser desfazer, faça isso antes.`,
  remains: (name: string) =>
    `A conexão com o ${name} acabou, e o que veio dele continua aqui. Conecte de novo para atualizar, ou apague.`,
  remainsWrite: (name: string) =>
    `A autorização do ${name} acabou, e nada se perdeu. Conecte a mesma conta de novo, e o Finder envia o que mudou. Para usar outra conta, apague antes o registro do envio.`,
  eraseWrite: 'Apagar o registro do envio',
  erase: (name: string) => `Apagar o que veio do ${name}`,
  notEndorsed: (names: readonly string[]) =>
    `O Finder usa ${listed(names.map((name) => `o ${name}`))} e não é endossado nem certificado por ${names.length === 1 ? 'ele' : 'eles'}.`,
  /** The stop of a mass deletion, and her two answers. */
  stop: {
    title: 'A sincronização parou',
    text: (name: string, titles: number, of: number) =>
      `${count(titles)} dos ${plural(of, 'título', 'títulos')} que você tinha no ${name} sumiram de lá de uma vez. O Finder não apagou nada aqui e parou de ler e de enviar até você responder. Se eles voltarem à lista de lá, ele continua sozinho.`,
    keep: (name: string) => `Não apaguei: devolver ao ${name}`,
    confirm: 'Fui eu: tirar do Finder',
    ask: {
      title: (titles: number) =>
        `Tirar ${plural(titles, 'título', 'títulos')} do Finder?`,
      text: (name: string) =>
        `O Finder tira daqui e dos outros serviços conectados o que sumiu do ${name}. O que você marcou de novo depois fica. O app não desfaz essa retirada.`,
      yes: 'Tirar do Finder',
      no: 'Cancelar',
    },
  },
  /** Where it only writes, by what her last file said. */
  sends: {
    needsFile: (name: string) =>
      `Para começar, importe o arquivo da sua lista do ${name}. Sem ele, o Finder não sabe o que já está lá e não envia nada.`,
    left: (n: number) =>
      `${plural(n, 'anime ainda vai', 'animes ainda vão')} nos próximos envios. O Finder continua sozinho.`,
    title: (n: number) =>
      `${plural(n, 'anime espera', 'animes esperam')} a sua resposta`,
    lead: (name: string) =>
      `O seu último arquivo do ${name} não tem o que está nesta lista, e o Finder não vê se você pôs lá depois de exportar. Criar um anime que já está lá troca o progresso, a nota e o estado dele pelos do Finder. Depois, desfazer o envio ou desmarcar aqui tudo o que você tem dele apaga o anime de lá. Na dúvida, exporte a lista de novo e importe esse arquivo.`,
    list: 'Ver a lista e responder um por um',
    /** `id`: the parts of a show have the same name. */
    line: ({ id, name, year }: AskedView) =>
      `${name}${year === null ? '' : ` (${year})`} · entrada ${id}`,
    create: (name: string) => `Criar no ${name}`,
    leave: 'Deixar de fora',
    createAll: (n: number) => (n === 1 ? 'Criar' : 'Criar todos'),
    label: (action: string, line: string) => `${action}: ${line}`,
    leftOut:
      'Um anime que você deixar de fora só volta a receber envios quando um arquivo novo o tiver.',
  },
  /** The undo of what the Finder sent, for 30 days. */
  undo: {
    title: 'O que o Finder enviou',
    text: (changes: number, name: string, until: string) =>
      `${plural(changes, 'mudança feita', 'mudanças feitas')} pelo Finder no seu ${name} ainda ${changes === 1 ? 'pode ser desfeita' : 'podem ser desfeitas'}, até ${until}.`,
    running: (name: string) =>
      `Desfazendo o que o Finder enviou ao ${name}. Pode levar alguns minutos, ou até uma hora se o ${name} demorar a mostrar o que mudou lá. Você pode sair desta página.`,
    /** Nothing goes there before then, and the undo neither. */
    waits: (name: string, at: string) =>
      `Falta desfazer o que o Finder enviou ao ${name}. Isso só continua depois de ${at}. Você pode sair desta página.`,
    /** What the undo could not put back, had no right to, or could not tell
     * from hers. */
    stayed: (n: number, name: string) =>
      `O Finder desfez o que podia. ${plural(n, 'mudança continua', 'mudanças continuam')} no ${name}: você mexeu nesses títulos lá depois do envio, o ${name} não aceitou a volta ou não deu para saber se a mudança era do Finder.`,
    button: 'Desfazer o envio',
    ask: {
      title: (name: string) => `Desfazer o envio ao ${name}?`,
      text: (name: string) =>
        `O seu ${name} volta ao que era antes nesses títulos, e o seu histórico no Finder não muda.`,
      checked:
        'O que você já tinha lá fica, e o que você mudou lá depois também fica como está.',
      /** Where the Finder cannot see her later changes. */
      unchecked: (name: string) =>
        `O que o seu arquivo tinha volta a ser como ele dizia. O que o Finder criou com a sua confirmação é apagado de lá, mesmo que você já tivesse. O Finder não lê o ${name}: ele não tem como ver o que você mudou lá depois do envio, e essas mudanças podem se perder.`,
      yes: 'Desfazer',
      no: 'Cancelar',
    },
  },
  waiting: {
    title: (n: number) =>
      `${plural(n, 'título', 'títulos')} sem lugar no Finder`,
    lead: 'O Finder não achou com certeza o que são estes títulos, e não adivinha. Ele tenta de novo a cada sincronização. Se você souber qual é, abra no Finder e marque por aqui. Se não houver o que fazer, dispense: ele sai desta lista e continua no serviço.',
    leadFile:
      'O Finder não achou com certeza o que são estes títulos, e não adivinha. Ele tenta de novo a cada arquivo que você envia. Se você souber qual é, abra no Finder e marque por aqui. Se não houver o que fazer, dispense: ele sai desta lista e continua no serviço.',
    unnamed: (kind: 'film' | 'show', number: string, name: string) =>
      `${kind === 'film' ? 'Filme' : 'Série'} ${number} do ${name}`,
    hidden:
      'Não deu para saber se é um título adulto, então o nome não foi guardado.',
    there: (name: string) => `Ver no ${name}`,
    thereLabel: (title: string, name: string) => `Ver ${title} no ${name}`,
    open: 'Abrir no Finder',
    openLabel: (title: string) => `Abrir ${title} no Finder`,
    find: 'Buscar no Finder',
    findLabel: (title: string) => `Buscar ${title} no Finder`,
    episodes: (n: number) => plural(n, 'episódio', 'episódios'),
    dismiss: 'Dispensar',
    dismissLabel: (title: string) => `Dispensar ${title}`,
  },
  file: {
    text: (name: string) =>
      `A sua lista do ${name} entra pelo arquivo que o site exporta. O que você mudar lá depois só entra aqui com um arquivo novo.`,
    link: 'Importar o arquivo',
    linkLabel: (name: string) => `Importar o arquivo do ${name}`,
    /** Under the button, which opens the site there. */
    how: (name: string) =>
      `O ${name} abre para você baixar o arquivo. Depois, volte para o Finder e escolha o arquivo.`,
    have: 'Já tenho o arquivo',
    /** The page that waits for the file (#5146). */
    step: {
      title: (name: string) => `Importar do ${name}`,
      steps: (name: string) => [
        `No ${name}, entre na sua conta e exporte a lista de anime (Anime List).`,
        'Baixe o arquivo. Ele termina em .xml.gz, e você não precisa abrir.',
        'Volte para cá e escolha o arquivo.',
      ],
      open: (name: string) => `Abrir o ${name}`,
      pick: 'Escolher o arquivo',
      done: (name: string) =>
        `Se o ${name} está conectado, o envio começa sozinho em alguns minutos. Em Serviços conectados você acompanha ou envia na hora.`,
      /** The file was of another service, so it starts nothing. */
      other: (name: string, from: string) =>
        `A lista do ${from} entrou no Finder, mas o envio ao ${name} não começa com ela: ele ainda espera o arquivo exportado do ${name}.`,
      back: 'Ir para Serviços conectados',
    },
  },
  notices: {
    confirmada: 'Certo. O Finder tira daqui o que sumiu de lá.',
    mantida: 'Certo. Nada sai do Finder, e ele devolve ao serviço o que sumiu.',
    desfeito: 'O Finder desfez o que tinha enviado.',
    dispensado: 'Certo. Esse título não aparece mais aqui.',
    respondido: 'Certo. O Finder faz como você respondeu.',
  } satisfies Record<ServiceNotice, string>,
  errors: {
    servico: (name: string) =>
      `O ${name} não concluiu a conexão. Tente de novo.`,
    consentimento: (name: string) => `Marque a caixa para conectar o ${name}.`,
    dados: (name: string) => `Escreva o seu usuário e a sua senha do ${name}.`,
    senha: (name: string) =>
      `O ${name} não aceitou esse usuário com essa senha. Confira os dois e tente de novo.`,
    tentativas: (name: string) =>
      `Foram tentativas demais de entrar no ${name}. Espere 15 minutos e tente de novo.`,
    fila: (name: string) =>
      `Muita gente está entrando no ${name} pelo Finder agora. Espere um minuto e tente de novo.`,
    indisponivel: (name: string) =>
      `O ${name} não respondeu como devia, e a conexão não foi feita. Isso não quer dizer que a sua senha está errada. Tente de novo mais tarde.`,
    apagar: (name: string) =>
      `A conexão acabou, mas o que veio do ${name} ainda não foi apagado. Tente de novo daqui a pouco.`,
    mudou: () =>
      'A pergunta mudou enquanto você respondia, e a sua resposta não valeu para o que mudou. Veja como ficou e, se ainda houver uma pergunta, responda de novo.',
    falha: () => 'Não deu para fazer isso agora. Tente de novo daqui a pouco.',
  } satisfies Record<ServiceError, (name: string) => string>,
} as const

/** Why a title waits, by the engine's reason. */
const REASONS: Readonly<Record<string, string>> = {
  not_in_catalog: 'O Catálogo não tem este título.',
  special: 'É um especial, que o Catálogo não lista como episódio.',
  no_episode: 'O Catálogo não tem um episódio com esse número.',
  not_aligned: 'As temporadas de lá e as daqui não batem com certeza.',
  several_titles: 'Pode ser mais de um título daqui.',
  source_unavailable: 'Faltou a resposta de uma fonte.',
}

/** What the screen says of a title that waits. */
export function waitingWords(
  service: ServiceId,
  { kind, name, year, number, reason, episodes }: WaitingView,
) {
  const { waiting } = SERVICES_WORDS
  const shown = name ?? waiting.unnamed(kind, number, SERVICE_NAMES[service])
  return {
    name: shown,
    line: [
      year === null ? shown : `${shown} (${year})`,
      ...(episodes > 0 ? [waiting.episodes(episodes)] : []),
    ].join(' · '),
    why: [
      REASONS[reason] ?? 'Nenhuma fonte diz qual título daqui é este.',
      ...(name === null ? [waiting.hidden] : []),
    ].join(' '),
  }
}

/** What only the app says (#4231). */
export const APP_SERVICES_WORDS = {
  login: 'Entre com a sua Conta neste celular para conectar os seus serviços.',
  toAccount: 'Ir para Conta',
  /** The site has a service, or a way, that came after this version. */
  newer: 'Há serviços que esta versão do Finder não mostra. Atualize o app.',
  /** The one page to connect by. `after` stands with the button. */
  page: {
    after: (name: string) =>
      `O site do Finder abre no navegador, já com a sua Conta. Lá você autoriza, e o ${name} pede que você entre e aprove. Depois, volte para o Finder.`,
    failed: 'Não foi possível abrir o navegador.',
  },
  errors: {
    offline: 'O Finder não respondeu. Confira a conexão e tente de novo.',
    devagar: 'Foram pedidos demais agora. Espere um minuto e tente de novo.',
    conta: 'A sua Conta saiu deste celular. Entre de novo em Ajustes › Conta.',
    antigo: 'O site do Finder ainda não faz isso pelo app. Use o site.',
  } satisfies Record<Exclude<AppServiceError, ServiceError>, string>,
  tv: {
    lead: 'Leia o QR com o celular para conectar, sincronizar, desfazer o envio ou desconectar. Lá você entra com a sua Conta.',
    leadNoQr: (address: string) =>
      `No celular, abra ${address} para conectar, sincronizar, desfazer o envio ou desconectar. Lá você entra com a sua Conta.`,
    qr: 'QR para abrir os Serviços conectados no celular',
    here: 'Conectar com um código',
    hereLead:
      'Alguns serviços dão um código, e aí você conecta por esta TV, sem digitar senha.',
    approve: (person: string) =>
      `Para ver e conectar os serviços aqui, confirme que é você: leia o QR com o seu celular e autorize na Conta de @${person}.`,
    refused:
      'A autorização não chegou, ou não veio da sua própria Conta. Autorize no celular e tente de novo.',
    /** The approval lasts 5 minutes, and a code may take longer. */
    ended:
      'A autorização desta TV acabou. Autorize de novo no celular para ver os serviços e pedir um código.',
    noCode: (name: string) =>
      `O ${name} não deu um código agora. Tente de novo daqui a pouco, ou conecte pelo celular.`,
    connect: (name: string) => `Conectar o ${name} com um código`,
    onPhone: 'No celular',
    /** One with only a file has nothing to connect. */
    onPhoneFile: (name: string) =>
      `A sua lista do ${name} entra por um arquivo, que você importa no site do Finder. Leia o QR com o celular para fazer isso por lá.`,
    onPhoneLead: (name: string) =>
      `O ${name} não dá um código para a TV. Leia o QR com o celular e conecte por lá.`,
    managed:
      'Para importar um arquivo, sincronizar, desfazer o envio ou desconectar, use o celular.',
    agree: 'Autorizar e mostrar o código',
    /** The address stands beside the code, for who has no camera at hand. */
    code: (name: string, page: string) =>
      `Leia o QR com o celular, ou abra ${page} em outro aparelho e digite este código. Entre no ${name} e aprove.`,
    codeQr: (name: string) => `QR da página do ${name} que pede o código`,
    waiting: (name: string) =>
      `Esperando a sua aprovação no ${name}. Esta página muda sozinha.`,
    connected: (name: string) =>
      `${name} conectado. A sincronização já começou e continua se você sair daqui.`,
    over: 'O código não vale mais: ele acabou antes da aprovação, ou a conexão mudou em outro lugar. Peça outro.',
    lost: 'O Finder parou de responder, e não deu para saber se você aprovou. Volte e veja se o serviço aparece como conectado.',
    again: 'Pedir outro código',
  },
} as const

/** What the app says of a step that did not go through. */
export const appServiceErrorWords = (error: AppServiceError, name: string) =>
  isServiceError(error)
    ? SERVICES_WORDS.errors[error](name)
    : APP_SERVICES_WORDS.errors[error]
