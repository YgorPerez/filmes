import type {
  ChangedRating,
  ImportNotice,
  ImportRefusal,
  QueueNotice,
  QueueRefusal,
  RatingRefusal,
} from '#/content/gallery-search'
import type { SourceFilms } from '@filmes/engine'
import { shortDate } from './dates'
import type { GuestImportRefusal, JoinCodeRefusal } from '#/content/paths'
import { ratingText } from './ds/nota'
import { openStorage } from './billboard-marks'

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
const NOT_IN_CATALOG = 'o Catálogo do Finder não tem'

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
      `O Trakt recusou a conexão, e o Finder leu o perfil público: ${news(done) || (done.repeated ?? 0) > 0 ? gave(done) : tvCame(done) ? 'nenhum filme novo' : 'nada novo desde a última vez'}.${left(done.outside)}${tv(done)}${showsMissing(done)} Conecte o Trakt de novo para voltar a ler e enviar o histórico.`,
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
      'Sem o sim da Pessoa, o Finder não lê o diário do Letterboxd. Pergunte e marque a caixa.',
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
        `Depois do ZIP, o Finder lê do perfil público as 50 entradas mais recentes do diário. ${read ? 'Quando registrar filmes novos, toque em “Ler agora”.' : 'Escreva o nome do perfil e toque em “Ler o perfil”.'}`,
    },
  },
  rss: {
    title: 'Perfil do Letterboxd',
    user: 'Nome do perfil no Letterboxd',
    userHint: 'como em letterboxd.com/nome',
    consent: (name: string) =>
      `${name} concordou que o Finder leia o diário público do Letterboxd e guarde as Notas`,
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
  lead: 'Filmes dos arquivos importados que o Finder não achou sozinho no Catálogo. As Notas deles só contam no gosto depois que você disser qual filme é. A decisão vale para todas as Pessoas que têm o filme.',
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
    `${who} deu ${rating} · ${source.startsWith(CSV) ? 'da planilha' : source === 'Netflix' ? 'da Netflix' : `do ${source}`}`,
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

/** "3 notas e 2 filmes vistos", or null when nothing came in. */
function broughtParts(ratings: number, seen: number): string | null {
  const parts = [
    ...(ratings > 0 ? [ratings === 1 ? '1 nota' : `${ratings} notas`] : []),
    ...(seen > 0
      ? [seen === 1 ? '1 filme visto' : `${seen} filmes vistos`]
      : []),
  ]
  return parts.length === 0 ? null : parts.join(' e ')
}

export const GUEST_IMPORT = {
  title: 'Traga o seu gosto',
  invite: 'Trazer meu Letterboxd ou Trakt',
  lead: 'Com o que você já viu e deu nota, o Finder acerta mais pra você hoje e nas próximas. Entra direto, sem esperar ninguém aprovar.',
  inviteLead:
    'Tem Letterboxd ou Trakt? Traga o que você já viu e o Finder refaz a lista com o seu gosto.',
  /** On Como foi, once she gave her Nota (#1295, #1356). */
  afterRatingLead:
    'Tem Letterboxd ou Trakt? Traga o que você já viu e o Finder acerta mais pra você nas próximas noites.',
  /** On Meu gosto, right after she claimed her Pessoa (#1295). */
  claimedLead:
    'A conta agora é sua. Tem Letterboxd ou Trakt? Traga o que você já viu e o Finder acerta mais pra você.',
  /** Trakt and the ZIP, folded under the Letterboxd profile (#1295). */
  otherWays: 'Usa Trakt ou tem o arquivo?',
  letterboxd: {
    title: 'Letterboxd',
    user: 'Seu usuário no Letterboxd',
    hint: 'traz o seu diário mais recente',
    send: 'Trazer do Letterboxd',
  },
  trakt: {
    title: 'Trakt',
    user: 'Seu usuário no Trakt',
    hint: 'o perfil precisa ser público',
    send: 'Trazer do Trakt',
  },
  file: {
    title: 'O arquivo exportado',
    label: 'O .zip que o Letterboxd ou o Trakt te mandou',
    send: 'Enviar arquivo',
    wrongType: 'Esse arquivo não é um .zip.',
    copy: {
      pick: 'Escolher o .zip',
      none: 'Nenhum arquivo escolhido',
      change: 'Trocar arquivo',
    },
  },
  sending: 'Trazendo…',
  done: (ratings: number, seen: number) => {
    const brought = broughtParts(ratings, seen)
    return brought === null
      ? 'Pronto, mas nada de novo entrou.'
      : `Pronto: entraram ${brought}. A lista da noite foi refeita com o seu gosto.`
  },
  repeated: 'Esse arquivo já tinha entrado: nada mudou.',
  /** Back on her films after the Sagas picker (#1490). */
  sagaDone: (films: number) =>
    `Pronto: ${films === 1 ? '1 filme da saga entrou' : `${films} filmes da saga entraram`} como visto. A lista da noite foi refeita com o seu gosto.`,
  /** On Como foi's Trazer gosto, after the night (#1356): no list to redo. */
  afterNight: {
    done: (ratings: number, seen: number) => {
      const brought = broughtParts(ratings, seen)
      return brought === null
        ? 'Pronto, mas nada de novo entrou.'
        : `Pronto: entraram ${brought}. O Finder acerta mais pra você nas próximas noites.`
    },
    back: 'Voltar à sua nota',
  },
  /** Right after "Não estou na lista" (#1490): before anything else. */
  startLead:
    'Antes de votar, traga o que você já viu: com isso, o Finder acerta mais pra você hoje. Entra direto, sem esperar ninguém aprovar.',
  /** The step's way out: the Escolha de grupo, the par a par, her films. */
  skip: 'Pular',
  /** Every other source of the Importar, folded under Letterboxd and
   * Trakt (#1490). */
  more: {
    title: 'IMDb, Netflix, TV Time, Simkl ou uma planilha',
    file: {
      title: 'O arquivo de outro site',
      send: 'Enviar arquivo do site',
    },
    refusals: {
      arquivo: 'Escolha o arquivo que o site te mandou.',
      origem:
        'Esse arquivo não é de nenhum desses sites: mande como o site te deu, sem abrir.',
      grande: 'Esse arquivo é grande demais.',
      pedido: 'Escolha as colunas e veja a prévia de novo.',
    },
  },
  notGuest:
    'Só quem entrou pelo link nesta noite traz o próprio gosto por aqui.',
  back: 'Voltar aos filmes',
  refusals: {
    arquivo: 'Escolha o .zip que o Letterboxd ou o Trakt te mandou.',
    grande: 'Esse arquivo é grande demais.',
    origem: 'Esse arquivo não é do Letterboxd nem do Trakt.',
    usuario: 'Não achamos esse usuário no Letterboxd.',
    'trakt-usuario': 'Não achamos esse usuário no Trakt.',
    'trakt-privado':
      'Esse perfil do Trakt é privado: deixe-o público ou mande o arquivo.',
    fonte:
      'O Letterboxd ou o Trakt não respondeu. Tente de novo daqui a pouco.',
    'trakt-off': 'O Trakt não está ligado aqui. Mande o arquivo.',
    pedido: 'Não deu para entender o pedido. Tente de novo.',
    falha: 'Não deu para trazer o seu gosto.',
    indisponivel: 'Não deu para trazer agora. Tente de novo daqui a pouco.',
  } satisfies Record<GuestImportRefusal, string>,
} as const

/** "Tenho um código" on `/participar` (#646). */
export const JOIN_CODE = {
  title: 'Tenho um código',
  /** The page's preview in a chat (#1998). */
  preview: {
    title: 'Tem um código de Sessão?',
    description:
      'Digite as 6 letras e números do Cartaz e entre na Sessão para votar no filme da noite, sem conta.',
  },
  lead: 'Digite as 6 letras e números que quem abriu a Sessão vê no Cartaz, junto do QR. Maiúscula ou minúscula, tanto faz.',
  label: 'Código da Sessão',
  /** The code's alphabet leaves out the look-alikes (#646, #1357). */
  hint: 'Só letras e números, sem I, L, O, 0 ou 1.',
  enter: 'Entrar',
  entering: 'Entrando…',
  refusals: {
    contada: 'Esta Sessão já foi contada: o código não vale mais.',
    inexistente: 'Esse código não existe. Confira as letras no Cartaz.',
    espera: 'Muitas tentativas. Espere um minuto e tente de novo.',
  } satisfies Record<JoinCodeRefusal, string>,
} as const

/** The fold's refusals in its own words, by the form that posted. */
export const MORE_REFUSALS: Partial<Record<GuestImportRefusal, string>> =
  GUEST_IMPORT.more.refusals

/** Whether a refusal of the fold's forms is told under them, not over the
 * page. */
export const moreRefusal = (refusal: GuestImportRefusal | undefined) =>
  refusal !== undefined && MORE_REFUSALS[refusal] !== undefined

/** "1 episódio", "3 episódios". */
const episodes = (n: number) => (n === 1 ? '1 episódio' : `${n} episódios`)

export const SHOW_PROGRESS = {
  title: 'Continuar assistindo',
  finished: 'Séries que terminou',
  /** "T2E5 a seguir". */
  next: (code: string | null) =>
    code ? `${code} a seguir` : 'Próximo episódio',
  /** "Terminou em T3E1". */
  last: (code: string | null) => (code ? `Terminou em ${code}` : 'Terminou'),
  seen: 'Vi',
  /** A Casa's (#526): they watched it together. */
  seenTogether: 'Vimos',
  /** Under the title on a Casa's page (#526). */
  together:
    'Onde a Casa parou em cada série, pelas Sessões com todos ou pelo que vocês marcam aqui. O que você marca pela Casa vale para cada um.',
  /** The button's name for a screen reader: which episode of which show. */
  seenLabel: (seen: string, code: string | null, show: string) =>
    `${seen} ${code ?? 'o próximo episódio'} de ${show}`,
  sheet: 'Marcar episódios',
  sheetLabel: (show: string) => `Marcar episódios de ${show}`,
  pick: 'Último episódio visto',
  /** "Temporada 2". */
  season: (n: number | null) =>
    n === null ? 'Sem temporada' : `Temporada ${n}`,
  /** "T2E5 · O Farol": the closed select shows the season too (#1299). */
  option: (season: number | null, number: number | null, title: string) =>
    number === null
      ? title
      : `${season === null ? '' : `T${season}`}E${number} · ${title}`,
  markUpTo: 'Marcar até aqui',
  marking: 'Salvando…',
  /** What the last form did, beside the list. */
  marked: (show: string, n: number) =>
    n === 0
      ? `${show}: esses episódios já estavam marcados.`
      : `${show}: ${episodes(n)} marcado${n === 1 ? '' : 's'}.`,
  undo: 'Desfazer',
  undoLabel: (show: string) => `Desfazer o que marquei em ${show}`,
  undone: (show: string) => `${show}: desfeito.`,
  refused: (show: string) =>
    `${show}: não deu para marcar. Tente de novo daqui a pouco.`,
  /** A show the notice names that left the list. */
  someShow: 'A série',
} as const

const notas = (n: number) => (n === 1 ? '1 Nota' : `${n} Notas`)

/** A no-break space: a runtime never wraps inside its value (#923). */
const RATING_DRAFT_NBSP = String.fromCharCode(160)

const ratingDraftMinutes = (n: number) =>
  n < 60
    ? `${n}${RATING_DRAFT_NBSP}min`
    : `${Math.floor(n / 60)}${RATING_DRAFT_NBSP}h${RATING_DRAFT_NBSP}${String(n % 60).padStart(2, '0')}`

export const RATINGS = {
  back: 'Meu gosto',
  title: 'Dar notas',
  lead: 'Busque um filme que viu e dê nota. Toque em Pronto no fim.',
  unavailable: 'Não deu para abrir a tela de Notas. O erro ficou registrado.',
  queueLabel: 'Filme para dar Nota',
  rate: (n: number) => `Nota ${n}`,
  /** The scale of a film found, in its own row (#923). */
  scaleOf: (title: string) => `Nota de 1 a 10 para ${title}`,
  /** The film on the card, in words. */
  directedBy: (names: readonly string[]) => `Direção: ${names.join(', ')}`,
  runtime: ratingDraftMinutes,
  poster: (title: string) => `Cartaz de ${title}`,
  /** The line of the last tap, with its undo. */
  lastRated: (title: string) => title,
  lastSkipped: (title: string) => `Não vi ${title}`,
  undo: 'Voltar ao anterior',
  undoLabel: (title: string) => `Voltar a ${title}`,
  /** What a screen reader hears after a tap. */
  announceRated: (rating: number, title: string) =>
    `Nota ${rating} para ${title}.`,
  announceSkipped: (title: string) => `${title} pulado.`,
  announceUndone: (title: string) => `De volta a ${title}.`,
  /** Where the Fila's card was (#571); the link's words are not the
   * title's (#923). */
  ratingMode: {
    title: 'Avaliar o que já vi',
    text: 'Na Galeria, os filmes mais votados que você ainda não marcou: dê nota a muitos de uma vez.',
    link: 'Abrir a Galeria para avaliar',
  },
  /** The bar: how many she has, toward the goal until she reaches it. */
  progress: (n: number, goal: number) =>
    n < goal ? `${n} de ${goal} Notas` : notas(n),
  progressLabel: (n: number, goal: number) =>
    n < goal
      ? `${notas(n)} de ${goal}, contando as que ainda não foram salvas`
      : `${notas(n)}, contando as que ainda não foram salvas`,
  bar: 'Suas Notas desta vez',
  /** The goal reached: the card waits behind "Continuar dando notas". */
  goal: (goal: number) => `${goal} Notas. Já dá para pedir filme.`,
  goalLead:
    'Toque em Pronto para gravar as que faltam. Quanto mais Notas, melhor a escolha.',
  more: 'Continuar dando notas',
  ask: 'Pedir filme',
  draft: 'Ainda não salvas',
  remove: (title: string) => `Tirar a Nota de ${title}`,
  removeLabel: 'Tirar',
  done: (n: number) => (n === 0 ? 'Pronto' : `Pronto · ${n}`),
  doneLabel: (n: number) => (n === 0 ? 'Pronto' : `Pronto: gravar ${notas(n)}`),
  /** Pronto with nothing to send. */
  nothing: 'Dê nota a pelo menos um filme.',
  /** Pronto while its post runs. */
  writing: 'Salvando…',
  written: (n: number) =>
    n === 0
      ? 'Nada novo: você já tinha essas Notas.'
      : `${notas(n)} salva${n === 1 ? '' : 's'} no seu gosto.`,
  /** After Pronto, in the hand note. */
  writtenNext: 'Pronto. Já dá para pedir filme.',
  moreRatings: 'Dar mais notas',
  /** The search under the card. */
  searchLead: 'Busque pelo título e dê nota direto.',
  /** The search's field (#924). */
  searchLabel: 'Filme para dar nota',
  pick: 'Dar nota',
  pickLabel: (title: string) => `Dar nota a ${title}`,
  /** A film she already gave a Nota (#274). */
  yourRating: (rating: number) => `sua nota ${ratingText(rating)}`,
  /** A film found with a Nota in the draft (#923). */
  pendingRating: (rating: number) =>
    `nota ${ratingText(rating)}, ainda não salva`,
  change: 'Mudar',
  changeLabel: (title: string) => `Mudar a Nota de ${title}`,
  ratedNow: (rating: number) =>
    `Sua nota: ${rating}. Toque em outra para mudar.`,
  refusals: {
    pedido: 'Não deu para salvar. As Notas continuam aqui; tente de novo.',
    alvo: 'Um dos filmes não está no Catálogo. Tire-o e tente de novo.',
    indisponivel:
      'Não deu para salvar agora. As Notas continuam aqui; tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
  } satisfies Record<RatingRefusal, string>,
}

// The rating screen's draft (#144): the Notas the Dono gave and the films she passed over, kept in the browser (one
// key per Dono) until Pronto writes them. `sent` holds the films of the Pronto on its way: once the screen hears they
// were written, they leave the draft; refused, they stay. `history` is the order she rated or passed over the films
// still in the draft, so "Voltar ao anterior" undoes the last one (#274). Dar notas and the Galeria's rating mode,
// when the Dono rates for herself, keep their Notas in this one draft (#923): a Nota given on one is pending on the
// other, and either Pronto writes it.

/** A film with its Nota, as the draft lists it. */
type DraftRating = {
  title: string
  year: number | null
  rating: number
}

export type Draft = {
  ratings: Record<string, DraftRating>
  skipped: string[]
  sent: string[]
  history: string[]
}

const emptyDraft = (): Draft => ({
  ratings: {},
  skipped: [],
  sent: [],
  history: [],
})

const storageKey = (person: string) => `filmes-notas:${person}`

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const ids = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((id): id is string => typeof id === 'string')
    : []

function ratingFrom(value: unknown): DraftRating | null {
  if (!isRecord(value)) return null
  const rating = Number(value.rating)
  if (!Number.isInteger(rating) || rating < 1 || rating > 10) return null
  if (typeof value.title !== 'string') return null
  const year = typeof value.year === 'number' ? value.year : null
  return { title: value.title, year, rating }
}

/** Reads a stored draft, keeping only what a draft holds. */
export function parseDraft(text: string | null): Draft {
  try {
    const value: unknown = text === null ? null : JSON.parse(text)
    if (!isRecord(value)) return emptyDraft()
    const ratings: Record<string, DraftRating> = {}
    if (isRecord(value.ratings))
      for (const [id, entry] of Object.entries(value.ratings)) {
        const rating = ratingFrom(entry)
        if (rating && /^tt\d+$/.test(id)) ratings[id] = rating
      }
    return {
      ratings,
      skipped: ids(value.skipped),
      sent: ids(value.sent),
      history: ids(value.history),
    }
  } catch {
    return emptyDraft()
  }
}

/** The stored draft's text, null when there is none or no storage. */
export const storedDraft = (person: string): string | null =>
  openStorage()?.getItem(storageKey(person)) ?? null

export const loadDraft = (person: string): Draft =>
  parseDraft(storedDraft(person))

/** Whoever reads a draft hears of a change: in this tab by `saveDraft`,
 * in another by the storage event. */
const listeners = new Set<() => void>()

export const subscribeDraft = (changed: () => void) => {
  listeners.add(changed)
  window.addEventListener('storage', changed)
  return () => {
    listeners.delete(changed)
    window.removeEventListener('storage', changed)
  }
}

export function saveDraft(person: string, draft: Draft): void {
  openStorage()?.setItem(storageKey(person), JSON.stringify(draft))
  for (const changed of listeners) changed()
}

/** After Pronto: written, the sent Notas leave; refused, they stay. */
export function settle(draft: Draft, written: boolean): Draft {
  if (draft.sent.length === 0) return draft
  if (!written) return { ...draft, sent: [] }
  const ratings = { ...draft.ratings }
  for (const id of draft.sent) delete ratings[id]
  const sent = new Set(draft.sent)
  const history = draft.history.filter((id) => !sent.has(id))
  return { ...draft, ratings, sent: [], history }
}

/** The history with `film` last. */
const last = (history: readonly string[], film: string) => [
  ...history.filter((id) => id !== film),
  film,
]

/** The draft with the film's Nota, given or changed. */
export const withRating = (
  draft: Draft,
  film: { id: string; title: string; year: number | null },
  rating: number,
): Draft => ({
  ...draft,
  ratings: {
    ...draft.ratings,
    [film.id]: { title: film.title, year: film.year, rating },
  },
  history: last(draft.history, film.id),
})

/** The draft with the film passed over ("Não vi"). */
export const withSkipped = (draft: Draft, film: string): Draft => ({
  ...draft,
  skipped: [...draft.skipped, film],
  history: last(draft.history, film),
})

/** The draft without the film's Nota ("Tirar"). */
export function withoutRating(draft: Draft, film: string): Draft {
  const ratings = { ...draft.ratings }
  delete ratings[film]
  return {
    ...draft,
    ratings,
    history: draft.history.filter((id) => id !== film),
  }
}

/** The film of the last Nota or "Não vi" still in the draft, if any. */
export const lastTaken = (draft: Draft): string | undefined =>
  draft.history.at(-1)

/** The draft without its last Nota or "Não vi" ("Voltar ao anterior"): the
 * film comes back to the card. */
export function undoLast(draft: Draft): Draft {
  const film = lastTaken(draft)
  if (film === undefined) return draft
  const ratings = { ...draft.ratings }
  delete ratings[film]
  return {
    ...draft,
    ratings,
    skipped: draft.skipped.filter((id) => id !== film),
    history: draft.history.slice(0, -1),
  }
}

/** The draft as Pronto leaves: its Notas on their way. */
export const sending = (draft: Draft): Draft => ({
  ...draft,
  sent: Object.keys(draft.ratings),
})
