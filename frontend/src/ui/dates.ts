import { ratingText } from './ds/nota'
import type { ReactionAnswer } from '#/content/person-action'
import { FOLLOWER_VIEW } from './came-from'

// The dates a page shows, in PT-BR and short (#268): "1 jun 2025", and the
// year left out when the caller says it is the current one. Code, not a
// component: a screen's `Meta` line and the page titles take it.

export const MONTHS = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
] as const

export const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'] as const

const DAY = /^(\d{4})-(\d{2})-(\d{2})/

/** The calendar day of an ISO date or timestamp, as written: no time zone
 * moves it. */
function partsOf(iso: string) {
  const match = DAY.exec(iso)
  if (!match) return null
  const [, year, month, day] = match.map(Number) as [
    number,
    number,
    number,
    number,
  ]
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  return { year, month, day }
}

/** "1 jun 2025"; "1 jun" when `currentYear` is its year. Anything that is
 * not an ISO date comes back as it is. */
export function shortDate(iso: string, currentYear?: number): string {
  const parts = partsOf(iso)
  if (!parts) return iso
  const { year, month, day } = parts
  const date = `${day} ${MONTHS[month - 1]}`
  return year === currentYear ? date : `${date} ${year}`
}

/** "8 dez": a day close to today, whose year nobody asks (#1175). */
export function dayAndMonth(iso: string): string {
  const parts = partsOf(iso)
  return parts ? shortDate(iso, parts.year) : iso
}

/** "sex, 20 nov": a Session's day, the one way every screen says it: the
 * Cartaz, the Link da Sessão and its "Quem é você?" (#272, #1037,
 * #1359). */
export function weekdayDate(iso: string): string {
  const parts = partsOf(iso)
  if (!parts) return iso
  const { year, month, day } = parts
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]
  return `${weekday}, ${day} ${MONTHS[month - 1]}`
}

const CLOCK = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
})

/** "20h05": an instant's hour in São Paulo, where the nights are (#1037);
 * null for what is not one. */
export function clockTime(iso: string | null): string | null {
  if (iso === null) return null
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return null
  return CLOCK.format(at).replace(':', 'h')
}

/** "20 de dezembro de 2026": a date a promise names (#606). */
export function longDate(iso: string): string {
  const parts = partsOf(iso)
  if (!parts) return iso
  const { year, month, day } = parts
  return `${day} de ${MONTH_NAMES[month - 1]} de ${year}`
}

// The start of a long text for a card (the Feed's Resenha, #599).

/** How much a card shows. */
const EXCERPT = 280

/** The start of `text`, cut at a word, with "…" when it goes on. */
export const excerpt = (text: string, size = EXCERPT): string => {
  if (text.length <= size) return text
  const cut = text.slice(0, size)
  const space = cut.lastIndexOf(' ')
  return `${(space > size / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
}

// The words of a text folded behind its Spoiler (#1297).

export const SPOILER = {
  show: 'Mostrar spoiler',
  hide: 'Esconder spoiler',
} as const

// The Como foi page's words (#581): one Presente gives her Nota in one tap, often from a notification and without an
// account. No jargon.

export const QUICK_REACTION = {
  ask: (film: string, name: string) => `Como foi ${film}, ${name}?`,
  lead: 'Toque na sua nota, de 1 a 10.',
  notSeen: 'Não vi',
  rated: (n: number) => `Anotado: ${ratingText(n)}`,
  notSeenDone: 'Anotado: você não viu.',
  change: 'Mudar',
  session: 'Ver a Sessão',
  failed: 'Não deu para anotar agora. Tente de novo daqui a pouco.',
  expired: 'Este link expirou',
  expiredLead:
    'Peça um novo pra quem te mandou, ou dê a nota pela Sessão no filmes.',
  /** The way out of an expired link (#1239): the home, or the login. */
  expiredHome: 'Abrir o Finder',
  noFilm: 'Ainda não sabemos o que vocês viram',
  noFilmLead: 'Volte quando alguém contar como foi a Sessão.',
  /** The way back to the Link da Sessão, while it is open (#939). */
  toLink: 'Ver os filmes da Sessão',
  tell: 'O que vocês viram?',
  tellLead: 'Conte como foi a Sessão, e cada um dá a nota depois.',
  tellLink: 'Contar como foi',
  /** Contar como foi's "copiar link" for each other Presente. */
  share: {
    title: 'Cada um dá a nota',
    lead: 'Mande o link: cada um dá a nota em 1 toque, sem conta.',
    copy: (name: string) => `Copiar link de ${name}`,
    pasted: (name: string) => `Copiado. Agora mande para ${name}.`,
  },
} as const

const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`

export const REACTIONS = {
  title: 'Curtidas e comentários',
  hearts: (n: number) => count(n, 'curtida', 'curtidas'),
  heart: 'Curtir',
  hearted: 'Curtiu',
  heartBusy: 'Enviando…',
  signIn: 'Entre para curtir e comentar',
  comments: {
    title: 'Comentários',
    count: (n: number) => count(n, 'comentário', 'comentários'),
    empty: 'Nenhum comentário ainda.',
    more: 'Aqui aparecem só os 50 primeiros comentários.',
    label: 'Seu comentário',
    hint: 'Até 2.000 letras. Quem vê esta página lê o comentário.',
    send: 'Comentar',
    sending: 'Enviando…',
    edited: 'editado',
    edit: 'Editar',
    editLabel: (name: string) => `Editar o comentário de ${name}`,
    editTitle: 'Editar comentário',
    save: 'Salvar',
    saving: 'Salvando…',
    cancel: 'Cancelar',
    remove: 'Apagar',
    removeLabel: (name: string) => `Apagar o comentário de ${name}`,
    removeWarning: 'O comentário sai desta página para todo mundo.',
    removeSure: 'Apagar comentário',
    removing: 'Apagando…',
  },
  hidden: (on: string, reason: string) =>
    `Oculto pela moderação em ${on}${reason ? `: ${reason}` : ''}. Só quem escreveu e os admins veem.`,
  answers: {
    comentado: 'Comentário publicado.',
    editado: 'Comentário salvo.',
    apagado: 'Comentário apagado.',
    pedido: 'O comentário precisa de um texto, de até 2.000 letras.',
    alvo: 'Isso não está mais aqui. Foi apagado, ficou privado ou você não pode mais ver.',
    conta: 'Só quem entrou com a própria Conta curte e comenta.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar.',
  } satisfies Record<ReactionAnswer, string>,
} as const

/** The answers that say something went through. */
export const DONE_ANSWERS: ReadonlySet<ReactionAnswer> =
  new Set<ReactionAnswer>(['comentado', 'editado', 'apagado'])

export const TAB_LANDINGS = {
  today: {
    title: 'Mais em Hoje',
    sessions: { label: 'Sessões', hint: 'Todas, abertas e contadas' },
    toTell: { label: 'Para contar', hint: 'Sessões que esperam o Como foi' },
  },
  explore: {
    title: 'Explorar',
  },
  friends: {
    title: 'Amigos',
    /** The row of Amigos' other places, over the Feed (#1456). */
    places: 'Mais em Amigos',
    feed: 'Feed',
    following: 'Seguindo',
    followers: 'Seguidores',
    /** Her Perfil as a follower sees it (#1683). */
    asFollower: FOLLOWER_VIEW.link,
    people: 'Pessoas',
    blocked: 'Bloqueados',
  },
  you: {
    signedInAs: 'Entrou com',
    taste: 'Seu gosto',
    /** The one door to her Notas, imports, Vetos and Programas (#1456):
     * Meu gosto holds Dar notas and Importar. */
    myTaste: {
      label: 'Meu gosto',
      hint: 'Notas, Importar, Vetos, Programas',
    },
    record: 'Seu registro',
    history: {
      label: 'Histórico',
      hint: 'Cada filme que você viu, de onde quer que tenha vindo',
    },
    lists: { label: 'Listas', hint: 'Suas listas de filmes' },
    stats: { label: 'Estatísticas', hint: 'Seus números e a Retrospectiva' },
    profile: { label: 'Seu Perfil', hint: 'O que os outros veem' },
    households: { label: 'Casas', hint: 'Quem mora junto e o que tem' },
    settings: 'Conta e aparelhos',
    data: {
      label: 'Dados',
      hint: 'Stremio, baixar e restaurar seus dados',
    },
    notifications: { label: 'Avisos', hint: 'Lembretes neste aparelho' },
    account: { label: 'Conta', hint: 'Nome, Perfil público, excluir a conta' },
    operations: { label: 'Operações', hint: 'Só para admin' },
    /** The sources' credits, here and not under every page (#1537). */
    credits: {
      label: 'Créditos das fontes',
      hint: 'De onde vêm os dados do Finder',
    },
    pushFailing: 'envio falhando',
    logout: 'Sair',
  },
} as const

/** The way back from a screen under Você to its landing (#994). */
export const YOU_BACK = { href: '/voce', label: 'Você' } as const

/** The way back from a screen under Explorar to its landing (#992). */
export const BACK_TO_EXPLORE = {
  href: '/explorar',
  label: TAB_LANDINGS.explore.title,
} as const
