// The Diário (#2983, map #2937 D31): what a Pessoa saw, by month, as the site, the phone and the TV show it. Its
// words, the months of a page of entries (`HistoryView`), and what a screen reader hears of a poster.

import { partsOf, shortDate } from './dates.ts'
import { FEED_ITEM } from './feed-words.ts'
import { MONTHS } from './personal-words.ts'
import { starsLabel } from './stars.ts'

const IMPORTS = FEED_ITEM.sources

export const DIARY = {
  title: 'Diário',
  /** The group of the entries with no day, after every month. */
  undated: 'Sem data',
  register: 'Registrar',
  registerHint: 'Registrar um título que você viu',
  /** On her own Perfil with the switch off. */
  off: 'Só você vê seu Diário. Mude em Perfil público.',
  empty: {
    title: 'Nada no Diário ainda',
    body: 'Dê nota a um filme que você viu, ou traga seu histórico do Letterboxd ou do Trakt.',
  },
  /** Her marked Episódios, which only she sees. */
  episodes: 'Episódios que você marcou',
  episodesHint: 'Só você vê',
  episodeRefused: 'Não deu para desmarcar. Confira a fonte ou tente de novo.',
  source: (kind: string) => {
    if (kind === 'app') return 'no Finder'
    if (kind === 'session') return 'numa Sessão'
    const name = IMPORTS[kind]
    return name === undefined ? 'de um import' : `pelo ${name}`
  },
  openTitle: 'Abrir a página do título',
  /** The app's sheet. */
  close: 'Fechar',
  back: 'Voltar',
  rewatch: 'revisto',
  onlyYou: 'só você',
  hidden: 'oculto',
  /** An entry that only its import may change. */
  readOnly: (kind: string) => {
    const name = IMPORTS[kind]
    return name === undefined
      ? 'Veio de um import: mude lá.'
      : `Veio do ${name}: mude lá.`
  },
  edit: {
    open: 'Editar',
    title: (film: string) => `Editar ${film}`,
    day: 'Quando você viu',
    dayHint: 'dd/mm/aaaa; em branco fica como está',
    dayFormat: 'dd/mm/aaaa',
    forgot: 'Não lembro',
    rating: 'Sua nota',
    noRating: 'Sem nota',
    rewatch: 'Já tinha visto antes',
    text: 'O que achou',
    textHint: 'opcional, até 20.000 letras',
    spoiler: 'Tem spoiler',
    onlyMe: 'Só eu',
    onlyMeHint:
      'Marcado, só você vê esta vez; sem marcar, ela aparece no seu Perfil.',
    /** A Sessão's watch (map #1740). */
    sessionHint:
      'Marcado, só você vê esta Sessão no seu Diário, e seu nome sai do "com quem" dos outros.',
    /** A watch her connected Trakt gave (#1745). */
    traktHint: 'O dia e a nota mudam também no seu Trakt.',
    save: 'Salvar',
    saving: 'Salvando…',
  },
  remove: {
    open: 'Apagar',
    confirm: 'Apagar esta vez do Diário? A nota dela sai junto.',
    confirmTrakt:
      'Apagar esta vez do Diário e do seu Trakt? A nota dela sai junto.',
    button: 'Sim, apagar',
    pending: 'Apagando…',
  },
  notices: {
    editado: 'Pronto: mudou.',
    apagado: 'Apagado do Diário.',
  },
  /** The change stayed here but did not reach Trakt (#1745). */
  warnings: {
    trakt:
      'A mudança ficou no Finder, mas não chegou ao Trakt. Ela continua valendo aqui.',
    reconectar:
      'A mudança ficou no Finder, mas o Trakt recusou a conexão. Reconecte o Trakt em Importar para voltar a enviar.',
  },
  refusals: {
    pedido: 'Confira o dia: ele precisa existir e não pode ser depois de hoje.',
    alvo: 'Essa vez não está mais no seu Diário.',
    indisponivel: 'Não deu para gravar agora. Tente de novo daqui a pouco.',
    falha: 'Algo deu errado do nosso lado. Tente de novo mais tarde.',
  },
  pages: {
    more: 'Mais do Diário',
    loading: 'Carregando…',
    failed: 'Não deu para trazer mais do Diário.',
    retry: 'Tentar de novo',
  },
} as const

/** What an edit or a removal of an entry sends, as the site's form does: every field is a text, and a mark that is off is
 * absent. */
export type DiaryPost = {
  action: 'editar' | 'apagar'
  origin: 'app' | 'trakt' | 'sessao'
  id: string
  /** dd/mm/aaaa; absent keeps the day. */
  day?: string
  unknownDay?: string
  /** From 1 to 10; absent takes the Nota out. */
  rating?: string
  thought?: string
  rewatch?: string
  spoiler?: string
  onlyMe?: string
}

/** What an edit that went through answers: `warning` when Trakt did not take it. */
export type DiaryDone = { ok: true; warning?: keyof typeof DIARY.warnings }

/** Where an entry she may change lives, by its source; none for an import's other than Trakt's. */
export function entryOrigin(kind: string): DiaryPost['origin'] | null {
  if (kind === 'session') return 'sessao'
  return kind === 'app' || kind === 'trakt' ? kind : null
}

/** What she reads when an edit did not go through: the server's reason, or that it could not be reached. */
export function refusalText(error: unknown): string {
  const reason =
    error instanceof Object && 'message' in error ? String(error.message) : ''
  return (
    Object.entries(DIARY.refusals).find(([code]) => code === reason)?.[1] ??
    DIARY.refusals.indisponivel
  )
}

export type DiaryMonth<T> = {
  /** "2026-12", or "" for the entries with no day. */
  readonly key: string
  /** "Dezembro de 2026" or "Sem data". */
  readonly title: string
  readonly items: readonly T[]
}

function monthTitle(day: string | null) {
  const parts = day === null ? null : partsOf(day)
  if (!parts) return DIARY.undated
  const name = MONTHS[parts.month - 1]!
  return `${name[0]!.toUpperCase()}${name.slice(1)} de ${parts.year}`
}

/** The entries of a Diário, which come newest first with the ones without a day last, by month in that order. */
export function diaryMonths<T extends { readonly day: string | null }>(
  items: readonly T[],
): readonly DiaryMonth<T>[] {
  // The app's engine has no `Map.groupBy`.
  const months = new Map<string, T[]>()
  for (const item of items) {
    const key = item.day?.slice(0, 7) ?? ''
    const of = months.get(key)
    if (of) of.push(item)
    else months.set(key, [item])
  }
  return [...months].map(([key, of]) => ({
    key,
    title: monthTitle(of[0]!.day),
    items: of,
  }))
}

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'] as const

/** "sáb 12": the day under a poster, whose month is the group's title. */
export function dayMark(day: string) {
  const date = new Date(`${day.slice(0, 10)}T00:00:00Z`)
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()}`
}

/** What a poster of the Diário says to a screen reader. */
export function entryLabel(entry: {
  readonly title: string
  readonly year: number | null
  readonly day: string | null
  readonly rating: number | null
  readonly rewatch: boolean
  readonly visibility: 'public' | 'private'
}) {
  return [
    entry.year === null ? entry.title : `${entry.title} (${entry.year})`,
    entry.day === null ? 'sem data' : shortDate(entry.day),
    entry.rating !== null && starsLabel(entry.rating),
    entry.rewatch && DIARY.rewatch,
    entry.visibility === 'private' && DIARY.onlyYou,
  ]
    .filter(Boolean)
    .join(', ')
}
