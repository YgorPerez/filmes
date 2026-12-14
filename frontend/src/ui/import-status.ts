import type { CsvKindField, CsvColumn } from '#/content/csv-map'
import type { SourceFilms } from '@filmes/engine'
import type {
  ChangedRating,
  ImportNotice,
  ImportRefusal,
  QueueNotice,
  QueueRefusal,
} from '#/content/import-action'
import { shortDate } from './dates'

const csvDate = (date: string) => {
  const [year, month, day] = date.split('-')
  return `${day}/${month}/${year}`
}

export const CSV_MAPPER = {
  title: 'Outro CSV',
  lead: 'Uma planilha, um site que o filmes não conhece ou um caderno passado a limpo. Diga qual coluna é o quê, veja a prévia e importe.',
  file: 'Arquivo CSV',
  wrongType: 'Esse arquivo não é um CSV.',
  picker: {
    pick: 'Escolher o CSV',
    none: 'Nenhum arquivo escolhido',
    change: 'Trocar o arquivo',
  },
  kind: 'O que o arquivo tem',
  kinds: {
    notas: 'Notas',
    vistos: 'Já vistos',
    lista: 'Watchlist',
  } satisfies Record<CsvKindField, string>,
  columns: {
    imdb: 'ID do IMDb (tt…)',
    title: 'Título',
    year: 'Ano',
    date: 'Data',
    rating: 'Nota',
  } satisfies Record<CsvColumn, string>,
  none: 'Nenhuma',
  filmColumns: 'Coluna do filme: o ID do IMDb (tt…) ou o título com o ano',
  dateHint: 'sem ela, vale o dia de hoje',
  scale: 'Escala da nota',
  scales: [
    { value: '10', label: '1 a 10' },
    { value: '5', label: '1 a 5' },
    { value: '100', label: '0 a 100' },
  ],
  needsFilm: 'Escolha a coluna do ID do IMDb ou a do título.',
  preview: 'Ver a prévia',
  previewing: 'Lendo…',
  previewTitle: (shown: number, total: number) =>
    shown === total
      ? `Prévia: ${total === 1 ? 'a linha' : `as ${total} linhas`}`
      : `Prévia: as primeiras ${shown} de ${total} linhas`,
  /** The counters' list: they count every row, not only the preview's. */
  counts: (total: number) =>
    total === 1 ? 'Na linha do arquivo' : `Nas ${total} linhas do arquivo`,
  /** What each counter counts, by its number. */
  counters: {
    resolved: (n: number) =>
      n === 1 ? 'filme achado no Catálogo' : 'filmes achados no Catálogo',
    queued: (n: number) =>
      n === 1
        ? 'vai para a fila, para você confirmar qual é'
        : 'vão para a fila, para você confirmar qual é',
    outside: (n: number) =>
      n === 1
        ? 'fica de fora: o Catálogo do filmes não tem'
        : 'ficam de fora: o Catálogo do filmes não tem',
  },
  head: {
    line: 'Linha',
    inFile: 'No arquivo',
    rating: 'Nota',
    date: 'Data',
    film: 'No Catálogo',
  },
  status: {
    queued: 'vai para a fila',
    outside: 'fora do Catálogo',
  },
  date: csvDate,
  submit: 'Importar',
  busy: 'Importando…',
  changed: 'O mapeamento mudou. Veja a prévia de novo antes de importar.',
}

// Levar daqui (#1421; the export side of each app's card before, #1301):
// what each app takes away, and where to put it in the other app.

const films = (n: number) => (n === 1 ? '1 filme' : `${n} filmes`)

export const IMPORT_EXPORT = {
  screen: {
    title: (name: string, own: boolean) =>
      own ? 'Levar daqui' : `Levar daqui: ${name}`,
    lead: (name: string, own: boolean) =>
      own
        ? 'Leve as suas Notas e o que você já viu para outro app.'
        : `Leve as Notas e os filmes vistos de ${name} para outro app.`,
    back: 'Importar',
  },
  /** The heading of each card's export part. */
  title: (app: string) => `Levar para o ${app}`,
  letterboxd: {
    lead: 'Um arquivo para cada coisa que o Letterboxd importa. Só o site do Letterboxd importa; o app não. Baixe aqui e envie em letterboxd.com, pelo navegador, com a sua conta.',
    diary: {
      name: 'Notas e Já vistos',
      what: 'vão para o diário, com a data em que viu e a Nota.',
      download: 'Baixar o CSV do diário',
      step: 'Em letterboxd.com/import, escolha o arquivo, confira os filmes e importe.',
      href: 'https://letterboxd.com/import/',
    },
    watchlist: {
      name: 'Watchlist',
      what: 'os filmes da sua lista que você ainda não viu.',
      download: 'Baixar o CSV da watchlist',
      step: 'No Letterboxd, abra a sua Watchlist, toque em “Import” e escolha o arquivo.',
    },
    list: {
      name: (title: string) => `Lista “${title}”`,
      what: (n: number) => `${films(n)}, na ordem e com as notas de cada um.`,
      download: (title: string) => `Baixar o CSV da Lista ${title}`,
      downloadShort: 'Baixar o CSV',
      step: 'Em letterboxd.com/list/new, toque em “Import”, escolha o CSV da Lista e salve.',
      href: 'https://letterboxd.com/list/new/',
    },
  },
  trakt: {
    lead: 'Manda ao seu Trakt as Notas e os Já vistos que ele ainda não tem, com a data em que viu quando o filmes sabe. Enviar de novo não repete nada.',
    submit: 'Enviar tudo ao Trakt',
    busy: 'Enviando ao Trakt',
    /** Not connected: only her own account takes a send. */
    connect: 'Para enviar ao Trakt, conecte a sua conta primeiro.',
    /** The way to connect, next to that line (#1363); its name tells it
     * from the import's own "Conectar o Trakt" higher in the card. */
    connectLink: 'Conectar o Trakt',
    connectLabel: 'Conectar o Trakt para enviar',
  },
  imdb: {
    app: 'Simkl e o MovieLens',
    lead: 'O Simkl e o MovieLens leem as Notas no formato do IMDb. O IMDb não importa arquivo.',
    download: 'Baixar o CSV das Notas (formato do IMDb)',
    steps: [
      'No Simkl, pelo navegador, abra “Apps”, depois “Import”, escolha o IMDb e envie o CSV.',
      'No MovieLens, abra “Import or Export Data” e envie o CSV como avaliações do IMDb.',
    ],
  },
} as const

const count = (n: number, one: string, many: string) =>
  n === 1 ? `1 ${one}` : `${n} ${many}`

/** "a, b e c". */
const andList = (parts: readonly string[]) =>
  parts.length < 2
    ? parts.join('')
    : `${parts.slice(0, -1).join(', ')} e ${parts.at(-1)}`

/** What an import did to her Notas list (#274): the films with a first
 * Nota, the ones seen for the first time, the Notas it replaced (the
 * first few by name) and the films that kept theirs. */
type Gave = {
  /** Fatos in or out: only a removal's notice reads it. */
  facts: number
  ratings: number
  seen: number
  changed?: number
  changes?: readonly ChangedRating[]
  repeated?: number
  watchlist?: number
  outside?: number
  /** Trakt's and TV Time's Séries de TV and episodes (#514, #517), apart
   * from the films. */
  shows?: number
  episodes?: number
  /** A list of her Trakt shows did not answer the read (#515). */
  showsMissing?: boolean
  /** Netflix: series episodes left out (#644). */
  series?: number
}

/** "Maré Baixa (2015), de 9 para 1". */
const changeText = ({ title, from, to }: ChangedRating) =>
  `${title}, de ${from} para ${to}`

const changedText = (n: number, named: readonly ChangedRating[]) => {
  const rest = n - named.length
  const names = named.map(changeText).join('; ')
  const more = rest > 0 ? ` e mais ${count(rest, 'outra', 'outras')}` : ''
  return n === 1
    ? `1 Nota mudou: ${names}`
    : `${n} Notas mudaram: ${names}${more}`
}

function freshImports(ratings: number, seen: number, watchlist: number) {
  return [
    ratings > 0 && count(ratings, 'Nota nova', 'Notas novas'),
    seen > 0 && count(seen, 'Já visto novo', 'Já vistos novos'),
    watchlist > 0 &&
      count(watchlist, 'filme na watchlist', 'filmes na watchlist'),
  ].filter((part) => part !== false)
}

const gave = ({
  ratings,
  seen,
  changed = 0,
  changes = [],
  repeated = 0,
  watchlist = 0,
}: Gave) => {
  const fresh = freshImports(ratings, seen, watchlist)
  const sentences = [
    fresh.length > 0 && `entraram ${andList(fresh)}`,
    changed > 0 && changedText(changed, changes),
    repeated > 0 &&
      (fresh.length > 0 || changed > 0) &&
      (repeated === 1
        ? '1 filme ficou com a Nota que já tinha'
        : `${repeated} filmes ficaram com a Nota que já tinham`),
  ].filter((part) => part !== false)
  if (sentences.length > 0) return sentences.join('. ')
  // Nothing her Notas list sees: one count, the one in the query (#932).
  return repeated > 0
    ? `nada novo, ${repeated === 1 ? 'a Nota já estava aqui' : `as ${repeated} Notas já estavam aqui`}`
    : 'nada novo, esses filmes já estavam aqui'
}

/** Whether the import changed her films: a Nota, a Já visto or a film on
 * the watchlist new, or a Nota changed (#932). */
const news = ({ ratings, seen, changed = 0, watchlist = 0 }: Gave) =>
  ratings + seen + changed + watchlist > 0

/** "O ZIP do Trakt entrou: entraram 2 Notas novas", but a full stop when
 * the first sentence of what it gave has a colon of its own, so two never
 * chain ("O ZIP do Trakt entrou. 1 Nota mudou: Maré Baixa…", #274). */
const entered = (head: string, done: Gave) => {
  const body = gave(done)
  const first = body.split('. ')[0] ?? body
  return first.includes(':')
    ? `${head}. ${body.charAt(0).toLocaleUpperCase('pt-BR')}${body.slice(1)}`
    : `${head}: ${body}`
}

/** Why another site's film was left out (#348). */
const NOT_IN_CATALOG = 'o Catálogo do filmes não tem'

const left = (outside = 0) =>
  outside === 0
    ? ''
    : ` ${count(outside, 'filme ficou', 'filmes ficaram')} de fora: ${NOT_IN_CATALOG}.`

/** " Séries de TV: entraram 2 séries e 5 episódios.", when any came. */
const tv = ({ shows = 0, episodes = 0 }: Gave) => {
  const parts = [
    shows > 0 && count(shows, 'série', 'séries'),
    episodes > 0 && count(episodes, 'episódio', 'episódios'),
  ].filter((part) => part !== false)
  return parts.length === 0 ? '' : ` Séries de TV: entraram ${andList(parts)}.`
}

const tvCame = ({ shows = 0, episodes = 0 }: Gave) => shows + episodes > 0

/** The head of a Trakt read: what came of the films. */
const synced = (done: Gave) =>
  news(done) || (done.repeated ?? 0) > 0
    ? `${entered('Trakt lido', done)}.`
    : tvCame(done)
      ? 'Trakt lido: nenhum filme novo.'
      : 'Trakt lido: nada novo desde a última vez.'

const showsMissing = (done: Gave) =>
  done.showsMissing === true
    ? ' As séries não vieram desta vez: ficou o que já estava.'
    : ''

/** The Netflix history's series episodes, left out (#644). */
const seriesLeft = (series = 0) =>
  series === 0
    ? ''
    : ` ${count(series, 'episódio de série ficou', 'episódios de série ficaram')} de fora.`

/** A site's films in the words of its notice: "2 Notas", "1 Já visto",
 * "1 filme na watchlist", the ones there are. */
const filmParts = ({ rated, seen, watchlist }: SourceFilms) =>
  [
    rated > 0 && count(rated, 'Nota', 'Notas'),
    seen > 0 && count(seen, 'Já visto', 'Já vistos'),
    watchlist > 0 &&
      count(watchlist, 'filme na watchlist', 'filmes na watchlist'),
  ].filter((part) => part !== false)

/** All three, a zero said too, so the summary of a site leaves nothing
 * out (#932): "2 Notas, nenhum Já visto sem Nota e nenhum filme na
 * watchlist". A rated film is no Já visto of its own. */
const allFilmParts = ({ rated, seen, watchlist }: SourceFilms) => [
  rated === 0 ? 'nenhuma Nota' : count(rated, 'Nota', 'Notas'),
  seen === 0
    ? 'nenhum Já visto sem Nota'
    : count(seen, 'Já visto sem Nota', 'Já vistos sem Nota'),
  watchlist === 0
    ? 'nenhum filme na watchlist'
    : count(watchlist, 'filme na watchlist', 'filmes na watchlist'),
]

/** Whose films went through the resolution queue: Letterboxd's, the TV
 * Time backup's (#300), or both; or only another CSV's titles (#645), or
 * only the Netflix history's (#644). */
export type Resolved = 'letterboxd' | 'tvtime' | 'both' | 'csv' | 'netflix'

const RESOLVED: Record<Resolved, string> = {
  letterboxd: 'Letterboxd',
  tvtime: 'TV Time',
  both: 'Letterboxd e TV Time',
  csv: 'Títulos do CSV',
  netflix: 'Netflix',
}

const UNAVAILABLE = 'Não deu para abrir os imports. O erro ficou registrado.'

const KINDS: Record<string, string> = {
  letterboxd: 'ZIP do Letterboxd',
  'letterboxd-rss': 'Perfil do Letterboxd',
  trakt: 'ZIP do Trakt',
  imdb: 'CSV do IMDb',
  simkl: 'Backup do Simkl',
  tvtime: 'Backup do TV Time',
  csv: 'Outro CSV',
  netflix: 'Histórico da Netflix',
}

/** The Letterboxd user of an RSS import's address, `@nome`. */
export const rssUser = (address: string) => {
  const user = /letterboxd\.com\/([A-Za-z0-9_]+)/i.exec(address)?.[1]
  return user === undefined ? null : `@${user}`
}

export const PERSON_IMPORTS = {
  /** Back to her page: Meu gosto, or her name. */
  back: (name: string, own: boolean) => (own ? 'Meu gosto' : name),
  title: (name: string, own: boolean) =>
    own ? 'Importar e exportar' : `Importar e exportar: ${name}`,
  lead: (name: string, own: boolean) =>
    own
      ? 'Traga o que você já viu e as Notas que deu em outro app.'
      : `Traga o que ${name} já viu e as Notas que deu em outro app.`,
  /** One row per source, each opening its own steps (#1421). */
  sources: {
    title: (name: string, own: boolean) =>
      own ? 'De onde vêm as suas notas?' : `De onde vêm as notas de ${name}?`,
    letterboxd: 'Letterboxd',
    trakt: 'Trakt',
    other: 'Outro site ou planilha',
    /** Right after an import, the sources folded under it. */
    more: 'Importar mais',
    /** Levar daqui, linked once at the foot. */
    toExport: 'Levar daqui para outro app',
  },
  unknown: 'Nenhuma Pessoa com esse nome.',
  unavailable: UNAVAILABLE,
  /** After a notice of a replaced Nota: where to change it back. */
  changedLink: 'Ver e mudar as Notas',
  notices: {
    letterboxd: (done: Gave) =>
      `${entered('O ZIP do Letterboxd entrou', done)}.`,
    rss: (done: Gave) => `${entered('Perfil do Letterboxd lido', done)}.`,
    trakt: (done: Gave) =>
      `${entered('O ZIP do Trakt entrou', done)}.${left(done.outside)}${tv(done)}`,
    imdb: (done: Gave) =>
      `${entered('O CSV do IMDb entrou', done)}.${left(done.outside)}`,
    simkl: (done: Gave) =>
      `${entered('O backup do Simkl entrou', done)}.${left(done.outside)}`,
    tvtime: (done: Gave) =>
      `${entered('O backup do TV Time entrou', done)}.${left(done.outside)}`,
    netflix: (done: Gave) =>
      `${entered('O histórico da Netflix entrou', done)}.${seriesLeft(done.series)}`,
    csv: (done: Gave) =>
      `${entered('O CSV entrou', done)}.${left(done.outside)}`,
    repetido: () => 'Esse arquivo já tinha entrado. Nada mudou.',
    sincronizado: (done: Gave) =>
      `${synced(done)}${left(done.outside)}${tv(done)}${showsMissing(done)}`,
    reconectar: (done: Gave) =>
      `O Trakt recusou a conexão, e o filmes leu o perfil público: ${news(done) || (done.repeated ?? 0) > 0 ? gave(done) : tvCame(done) ? 'nenhum filme novo' : 'nada novo desde a última vez'}.${left(done.outside)}${tv(done)}${showsMissing(done)} Conecte o Trakt de novo para voltar a ler e enviar o histórico.`,
    enviado: (done: Gave) => {
      const parts = [
        done.seen > 0 &&
          count(done.seen, 'filme no histórico', 'filmes no histórico'),
        done.ratings > 0 && count(done.ratings, 'Nota', 'Notas'),
      ].filter((part) => part !== false)
      const unknown =
        (done.outside ?? 0) === 0
          ? ''
          : ` ${count(done.outside ?? 0, 'filme ficou', 'filmes ficaram')} de fora: o Trakt não conhece.`
      return parts.length === 0
        ? `O Trakt já tinha tudo: nada novo foi enviado.${unknown}`
        : `Enviado ao Trakt: ${andList(parts)}.${unknown}`
    },
    removido: (done: Gave) =>
      done.facts === 0
        ? 'Import tirado. Nada saiu do gosto: outro import trazia o mesmo.'
        : 'Import tirado: o que só ele trazia saiu do gosto.',
  } satisfies Record<ImportNotice, (done: Gave) => string>,
  refusals: {
    pedido: 'Falta um campo ou um valor não vale. Confira o formulário.',
    arquivo:
      'Não deu para ler esse arquivo. Envie o ZIP como baixou, sem abrir, ou o CSV do IMDb como veio.',
    origem:
      'Esse arquivo não é do Letterboxd, do Trakt, do IMDb, do Simkl, do TV Time nem da Netflix. Confira os passos acima.',
    grande:
      'O arquivo passa de 20 MB. O ZIP do Letterboxd, do Trakt ou do Simkl e o CSV do IMDb costumam ter poucos MB. Confira se é o certo.',
    consentimento:
      'Sem o sim da Pessoa, o filmes não lê o diário do Letterboxd. Pergunte e marque a caixa.',
    usuario:
      'Isso não é um nome de perfil do Letterboxd. Use só o nome, que aparece no endereço do perfil (letterboxd.com/nome), ou o endereço inteiro.',
    rss: 'O Letterboxd não tem um perfil com esse nome. Confira como ele aparece no endereço do perfil (letterboxd.com/nome).',
    fonte: 'O Letterboxd não respondeu agora. Tente de novo daqui a pouco.',
    item: 'Esse import não está mais aqui.',
    'trakt-usuario':
      'O Trakt não tem um perfil com esse nome. Use o nome que aparece no endereço do perfil (trakt.tv/users/nome).',
    'trakt-privado':
      'Esse perfil do Trakt é privado. Torne-o público no Trakt, ou conecte a conta (só a própria Pessoa pode conectar).',
    'trakt-sem':
      'Ainda não há Trakt para ler. Conecte a conta ou escreva o nome do perfil público.',
    'trakt-off':
      'Este site ainda não lê o Trakt. Use o ZIP do Trakt, em De outro site.',
    'trakt-fonte': 'O Trakt não respondeu agora. Tente de novo daqui a pouco.',
    'trakt-recusou':
      'O Trakt recusou a conexão. Conecte o Trakt de novo para enviar.',
    'trakt-envio':
      'O envio ao Trakt parou no meio. Envie de novo: o que já foi não se repete.',
    exportar:
      'Não deu para gerar o arquivo agora. Tente de novo daqui a pouco.',
    'limite-imports':
      'Sua conta já fez o máximo de imports de hoje. Tente de novo amanhã.',
    indisponivel: 'Não deu para importar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para importar. O erro ficou registrado.',
  } satisfies Record<ImportRefusal, string>,

  /** What the imports gave, first once there is any. */
  results: {
    title: 'O que já entrou',
    /** The films that went through the resolution: Letterboxd's, and the
     * TV Time backup's, which go through the same one. */
    letterboxd: (films: number, from: Resolved = 'letterboxd') =>
      `${RESOLVED[from]}: ${count(films, 'filme', 'filmes')}`,
    /** What the resolution did, in one sentence, only the counts there
     * are (#1363: "0 achados" read as "nothing found"): "6 filmes
     * entraram e 1 ficou de fora. 1 filme a gente não achou sozinho: diga
     * qual é." Never all zero: the line shows once a film came. */
    summary: ({
      found,
      outside,
      queued,
    }: {
      found: number
      outside: number
      queued: number
    }) => {
      const went = [
        found > 0 &&
          (found === 1 ? '1 filme entrou' : `${found} filmes entraram`),
        outside > 0 &&
          (found > 0
            ? `${outside} ${outside === 1 ? 'ficou' : 'ficaram'} de fora`
            : count(outside, 'filme ficou de fora', 'filmes ficaram de fora')),
      ].filter((part) => part !== false)
      const sentences = [
        went.length > 0 && andList(went),
        queued > 0 &&
          `${count(queued, 'filme', 'filmes')} a gente não achou sozinho: diga qual é`,
      ].filter((part) => part !== false)
      return `${sentences.join('. ')}.`
    },
    seeOutside: (n: number) =>
      n === 1 ? 'Ver o filme deixado de fora' : `Ver os ${n} deixados de fora`,
    /** What another site gave in all, by film, in the words of its
     * notice (#274), every count said (#932): "Trakt: 2 Notas, nenhum Já
     * visto sem Nota e nenhum filme na watchlist". */
    site: (site: string, films: SourceFilms) => {
      // Every film left out (#348): the line stays, for the fold under it.
      return films.rated + films.seen + films.watchlist === 0
        ? `${site}: nenhum filme entrou`
        : `${site}: ${andList(allFilmParts(films))}`
    },
    /** Under the lines: they count everything the files gave, the notice
     * only what the last one brought (#932). */
    siteLead: 'Tudo o que os arquivos de cada site trouxeram até agora.',
    /** Why another site's film was left out: the notice's words (#348). */
    notInCatalog: NOT_IN_CATALOG,
    /** Her own page, Trakt not connected (#274): the recommended way,
     * also here once something came in. */
    traktOff: 'Trakt não conectado',
    traktConnect: 'Conectar o Trakt',
    queuedLead: 'Até você dizer qual é, as Notas deles não contam.',
    toQueue: 'Dizer qual é',
    /** The sources kept in sync, and when they were read (#274). Each
     * profile row reads it again with the same verb, "Ler agora". */
    sync: {
      trakt: 'lido a cada Sessão nova',
      rss: 'lido quando você pede',
      last: (date: string) => `última leitura em ${shortDate(date)}`,
      now: 'Ler agora',
      traktLabel: 'Ler agora o Trakt',
      rssLabel: (user: string) => `Ler agora o perfil ${user} do Letterboxd`,
    },
  },
  files: {
    title: 'Arquivos e perfis',
    lead: 'Tirar um import tira as Notas e os Já vistos que só ele trazia.',
    /** A Trakt read names the profile it read, as the profile form does
     * (#274), or her connected account. */
    kind: (kind: string, original = '') =>
      kind === 'trakt-api'
        ? original.startsWith('@')
          ? 'Perfil do Trakt'
          : 'Conta do Trakt'
        : (KINDS[kind] ?? kind),
    on: (date: string) => `em ${shortDate(date)}`,
    remove: 'Tirar',
    removeLabel: (original: string) => `Tirar ${original}`,
    /** Under Tirar (#348): what leaves, counted when it is her one file of
     * the site (`gone`), and the way back, since nothing undoes it. */
    removeWarning: (gone: SourceFilms | null) => {
      const parts = gone === null ? [] : filmParts(gone)
      const what =
        parts.length > 0
          ? `Saem do gosto ${andList(parts)} que vieram deste arquivo.`
          : 'O que só este arquivo trazia sai do gosto.'
      return `${what} As decisões da fila continuam valendo. Para voltar atrás, importe o arquivo de novo.`
    },
    removeConfirm: 'Tirar este import',
    removeBusy: 'Tirando…',
  },
  /** The guided Letterboxd flow (#270): the ZIP once, the profile after. */
  letterboxd: {
    title: 'Do Letterboxd',
    lead: 'O Letterboxd não deixa outro site entrar na conta. O ZIP traz o histórico inteiro uma vez, e o perfil o mantém em dia.',
    open: {
      title: 'Abra a página de dados do Letterboxd',
      text: 'Só o site do Letterboxd tem o botão de exportar; o app não tem. Se o link abrir o app, segure o link, escolha abrir no navegador e entre com a sua conta.',
      href: 'https://letterboxd.com/settings/data/',
      link: 'Abrir letterboxd.com/settings/data',
    },
    export: {
      title: 'Toque em “Export your data”',
      text: 'O Letterboxd baixa na hora um ZIP com o diário, as Notas e a watchlist. Não abra o ZIP. No celular, ele fica em Downloads (no iPhone, no app Arquivos).',
    },
    send: {
      title: 'Envie o ZIP aqui',
      file: 'ZIP do Letterboxd',
      wrongType:
        'Esse não é o ZIP do Letterboxd: ele termina em .zip. Envie como baixou, sem abrir.',
      submit: 'Importar o ZIP',
      busy: 'Importando…',
    },
    profile: {
      title: 'Para manter em dia: o perfil',
      /** Before the first read the button is "Ler o perfil"; after it,
       * "Ler agora" (#274). */
      text: (read: boolean) =>
        `Depois do ZIP, o filmes lê do perfil público as 50 entradas mais recentes do diário. ${read ? 'Quando registrar filmes novos, toque em “Ler agora”.' : 'Escreva o nome do perfil e toque em “Ler o perfil”.'}`,
    },
  },
  rss: {
    title: 'Perfil do Letterboxd',
    user: 'Nome do perfil no Letterboxd',
    userHint: 'como em letterboxd.com/nome',
    consent: (name: string) =>
      `${name} concordou que o filmes leia o diário público do Letterboxd e guarde as Notas`,
    submit: 'Ler o perfil',
    /** A profile read before: the same "Ler agora" as the results. */
    update: (user: string) => `Ler agora (${user})`,
    other: 'Ler outro perfil',
    busy: 'Lendo o perfil…',
  },
  /** The Trakt ZIP, folded in the Trakt slip (#274). */
  trakt: {
    href: 'https://trakt.tv/settings/data',
    steps: [
      'Abra trakt.tv/settings/data pelo navegador, com a conta do Trakt. Serve no celular; o app do Trakt não exporta.',
      'Em “Export”, baixe o ZIP dos dados. No celular, ele fica em Downloads (no iPhone, no app Arquivos).',
      'Envie o ZIP aqui, sem abrir.',
    ],
    file: 'ZIP do Trakt',
    wrongType: 'Esse não é o ZIP do Trakt: ele termina em .zip.',
    submit: 'Importar o ZIP do Trakt',
    busy: 'Importando…',
  },
  /** The other services, behind the Letterboxd flow and Trakt. */
  other: {
    title: 'De outro site',
    lead: 'IMDb, Simkl, Netflix ou o backup do TV Time. Baixe o arquivo no site de cada um, pelo navegador, e envie aqui como veio.',
    file: 'Arquivo do IMDb, do Simkl, da Netflix ou do TV Time',
    wrongType:
      'Esse arquivo não é de nenhum deles: o Simkl e o TV Time dão um .zip, e o IMDb e a Netflix um .csv.',
    how: (service: string) =>
      `Como baixar ${service === 'Netflix' ? 'da' : 'do'} ${service}`,
    services: [
      {
        service: 'IMDb',
        href: 'https://www.imdb.com/list/ratings',
        steps: [
          'Abra “Your Ratings” no IMDb, com a conta.',
          'No menu da lista, toque em “Export”; o CSV fica pronto em “Exports”.',
          'Baixe o CSV e envie aqui. A Watchlist exporta do mesmo jeito, e o CSV dela também entra.',
        ],
      },
      {
        service: 'Simkl',
        href: 'https://docs.simkl.org/how-to-use-simkl/advanced-usage/import-export-data/exporting-from-simkl/export-data-formats',
        steps: [
          'No Simkl, abra “Apps” e depois “Export”.',
          'Escolha “.zip archive with .json file” e baixe.',
          'Envie o ZIP aqui, sem abrir.',
        ],
      },
      {
        service: 'TV Time',
        // Shut down in July 2026: nothing to download any more, only the
        // backup kept from before, so no link.
        href: null,
        steps: [
          'O TV Time fechou em julho de 2026. Vale o backup que você guardou.',
          'O gdpr-data.zip que o TV Time mandou, o export do próprio app (os tvtime-*.csv ou .json, no ZIP ou um por vez) ou o tv-time-export.zip do TV Time Liberator.',
          'Envie o ZIP aqui, sem abrir.',
        ],
      },
      {
        service: 'Netflix',
        href: 'https://www.netflix.com/viewingactivity',
        steps: [
          'Entre na Netflix pelo navegador, no perfil cujo histórico você quer.',
          'Abra “Atividade de visualização” e, no fim da lista, toque em “Baixar tudo”.',
          'Envie o CSV aqui. Os filmes entram como Já vistos, sem Nota; as séries ficam de fora.',
        ],
      },
    ],
    submit: 'Importar',
    busy: 'Importando…',
  },
  /** The file picker: before a file, after one. */
  picker: {
    pick: 'Escolher o arquivo',
    none: 'Nenhum arquivo escolhido',
    change: 'Trocar o arquivo',
  },
} as const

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

// The Trakt section of a Pessoa's import page (#269).

export const TRAKT_SYNC = {
  title: 'Do Trakt',
  /** Her own page, her account connected. */
  connected:
    'Sua conta do Trakt está conectada. O filmes lê o histórico, as notas e a watchlist a cada Sessão nova.',
  /** Her own page, not connected yet (#274): what connecting does, with
   * no ranking against the Letterboxd guide above it (#348). */
  connect:
    'Conecte a sua conta do Trakt e o filmes lê sozinho o histórico e as notas, mesmo de perfil privado, a cada Sessão nova.',
  /** Her own page, a public profile read, no account connected. */
  linkedOwn:
    'O filmes lê o seu perfil público do Trakt a cada Sessão nova. Conectar a conta lê também um perfil privado e envia o filme escolhido.',
  /** A server with no Trakt client id: the ZIP is the way. */
  zipOnly:
    'Baixe o ZIP dos dados no Trakt, pelo navegador do celular ou do computador, e envie aqui como veio.',
  /** The ZIP, folded under the recommended way. */
  zip: 'Ou envie o ZIP do Trakt',
  connectLink: 'Conectar o Trakt',
  manage: 'Gerenciar a conexão',
  /** Another Pessoa's page: only she can connect hers, so no way to it
   * here (#274). */
  other: (name: string) =>
    `Pelo nome do perfil público de ${name} no Trakt, o filmes lê o histórico e as notas a cada Sessão nova. Perfil privado? Peça a ${name} para torná-lo público, ou envie o ZIP do Trakt de ${name}.`,
  ownUser: 'Ou pelo nome do perfil, se ele é público',
  user: 'Nome do perfil no Trakt',
  userHint: 'como em trakt.tv/users/nome',
  consent: (name: string) =>
    `${name} concordou que o filmes leia o perfil público do Trakt e guarde as notas`,
  read: 'Ler o perfil',
  /** The profile form's accessible name (#274). */
  readLabel: 'Perfil do Trakt',
  otherUser: 'Ler outro perfil',
  /** The one tap once a profile or the account was read: the same verb
   * as the results' rows (#274). */
  sync: 'Ler agora',
  syncUser: (user: string) => `Ler agora (${user})`,
  busy: 'Lendo o Trakt…',
} as const
