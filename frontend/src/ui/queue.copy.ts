import type { QueueNotice, QueueRefusal } from '#/content/import-action'

const count = (n: number, one: string, many: string) =>
  n === 1 ? `1 ${one}` : `${n} ${many}`

/** A no-break space: a runtime never wraps inside its value (#923). */
const NBSP = String.fromCharCode(160)

const minutes = (n: number) =>
  n < 60
    ? `${n}${NBSP}min`
    : `${Math.floor(n / 60)}${NBSP}h${NBSP}${String(n % 60).padStart(2, '0')}`

/** A country or a language by its code, in Portuguese ("Alemanha",
 * "alemão"); the code itself where the runtime has no name for it. */
const displayName = (type: 'region' | 'language', code: string) => {
  try {
    return new Intl.DisplayNames(['pt-BR'], { type }).of(code) ?? code
  } catch {
    return code
  }
}

/** A CSV's source names its file: "CSV notas.csv". */
const CSV = 'CSV '

const names = (people: readonly string[]) =>
  people.length === 1
    ? people[0]
    : `${people.slice(0, -1).join(', ')} e ${people.at(-1)}`

export const QUEUE = {
  back: 'Importar',
  /** Back to the import of the Pessoa that sent her here (#274). */
  backFrom: (name: string) => `Importar · ${name}`,
  title: 'Filmes para confirmar',
  lead: 'Filmes dos arquivos importados que o filmes não achou sozinho no Catálogo. As Notas deles só contam no gosto depois que você disser qual filme é. A decisão vale para todas as Pessoas que têm o filme.',
  unavailable: 'Não deu para abrir a fila. O erro ficou registrado.',
  empty: 'Nenhum filme esperando. Tudo resolvido.',
  /** What waits on the film: whose taste it goes to, "seu" for the
   * logged-in Pessoa (`you`) and the others by name (#932). */
  stake: (people: readonly string[], you: boolean) =>
    you
      ? people.length === 0
        ? 'Conta no seu gosto quando você resolver.'
        : `Conta no seu gosto e no de ${names(people)} quando você resolver.`
      : `Conta no gosto de ${names(people)} quando você resolver.`,
  /** The Nota the file gave, who first (#1421): "Você deu 6 · da
   * planilha", "Quim deu 7 · do Letterboxd", "· da Netflix". */
  rating: (rating: number, source: string, who: string) =>
    `${who} deu ${rating} · ${
      source.startsWith(CSV)
        ? 'da planilha'
        : source === 'Netflix'
          ? 'da Netflix'
          : `do ${source}`
    }`,
  /** The file a CSV's Nota came from, after the line, if any. */
  ratingFile: (source: string) =>
    source.startsWith(CSV) ? source.slice(CSV.length) : null,
  you: 'Você',
  candidates: 'Pode ser um destes',
  pick: 'É este',
  pickLabel: (title: string, detail: string | null) =>
    detail ? `É este: ${title}, ${detail}` : `É este: ${title}`,
  poster: (title: string) => `Cartaz de ${title}`,
  /** What tells twins apart (#274): "Helena Prado · 1 h 44 · Brasil",
   * and the original language when it is not Portuguese. Null when TMDB
   * gave none of it. */
  details: ({
    directors,
    runtime,
    countries,
    language,
  }: {
    directors: readonly string[]
    runtime: number | null
    countries: readonly string[]
    language: string | null
  }) => {
    const parts = [
      directors.length > 0 ? `Direção: ${names(directors)}` : null,
      runtime === null ? null : minutes(runtime),
      countries.length > 0
        ? countries.map((code) => displayName('region', code)).join(', ')
        : null,
      language === null ? null : `em ${displayName('language', language)}`,
    ].filter((part) => part !== null)
    return parts.length === 0 ? null : parts.join(' · ')
  },
  /** A synopsis only in a language other than Portuguese or English. */
  noOverview: 'Sem sinopse em português.',
  /** The in-app search, in place of an id from another site. */
  search: 'Buscar outro título',
  /** The same fold, open, on a film with no suggestion (#1292). */
  which: 'Qual é este filme?',
  searchLabel: (title: string) => `Buscar outro título para ${title}`,
  searchField: 'Título no Catálogo',
  searchHint: '“Título (ano)” filtra pelo ano',
  searchSubmit: 'Buscar',
  found: (query: string) => `No Catálogo, para “${query}”`,
  none: 'Nada no Catálogo com esse nome. Tente o título original, ou o ano: Matrix (1999).',
  /** The id paste, inside the search's fold. */
  link: 'Ou cole o link',
  confirm: 'Confirmar',
  film: 'Link ou ID do filme',
  filmHint: 'do IMDb (tt…) ou do TMDB',
  discard: 'Tirar da fila',
  /** What both reasons do, said once over them (#932). */
  discardLead:
    'Os dois tiram o filme da fila de todas as Pessoas que o têm, e a Nota dele não conta. Dá para desfazer.',
  /** The reasons, one button each: what the engine records, and what each
   * one is for (#932). */
  reasons: [
    {
      value: 'não é filme',
      label: 'Não é filme',
      hint: 'É série, episódio, show ou outra coisa que não é um filme.',
    },
    {
      value: 'ignorar',
      label: 'Não quero contar',
      hint: 'É filme, mas você prefere que ele fique fora do gosto.',
    },
  ],
  reasonLabel: (reason: string, title: string) => `${reason}: ${title}`,
  reprocess: 'Procurar de novo',
  reprocessLead:
    'O TMDB pode achar agora o que não achou no import. Procurar de novo pergunta a ele os filmes que ainda esperam.',
  /** A button while its post runs. */
  busy: {
    confirm: 'Confirmando…',
    discard: 'Tirando…',
    reprocess: 'Procurando…',
    reopen: 'Desfazendo…',
  },
  item: (name: string, year: number | null) =>
    year === null ? name : `${name} (${year})`,
  /** What the last decision did, naming the film when the route says it. */
  notices: {
    confirmado: (title?: string) =>
      title
        ? `Pronto, as Notas de ${title} entraram.`
        : 'Pronto, as Notas desse filme entraram.',
    descartado: (title?: string) =>
      title ? `${title} saiu da fila.` : 'O filme saiu da fila.',
    reaberto: (title?: string) =>
      title ? `${title} voltou para a fila.` : 'O filme voltou para a fila.',
    igual: () => 'Já estava decidido assim.',
    reprocessado: (_title?: string, resolved = 0, left = 0) =>
      `Procurei de novo: ${count(resolved, 'filme saiu', 'filmes saíram')} da fila, ${left === 1 ? '1 continua' : `${left} continuam`}.`,
  } satisfies Record<
    QueueNotice,
    (title?: string, resolved?: number, left?: number) => string
  >,
  undo: 'Desfazer',
  undoLabel: (title: string) => `Desfazer a decisão sobre ${title}`,
  /** TMDB's notice, in Portuguese. */
  attribution: 'Usa a API do TMDB, sem aval do TMDB.',
  refusals: {
    pedido: 'Falta um campo ou um valor não vale. Confira o formulário.',
    filme: 'Cole um link de filme do IMDb ou do TMDB, ou o tt… dele.',
    'sem-imdb':
      'O TMDB não tem o ID do IMDb desse filme. Procure o título no Catálogo, ou cole o link do IMDb.',
    item: 'Esse filme não está mais na fila. Alguém decidiu antes ou desfez a decisão.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
  } satisfies Record<QueueRefusal, string>,
} as const
