import {
  consult,
  engineError,
  evaluate,
  replaySessions,
  type Outcome,
  EXPORT_FORMATS,
  exportRatings,
  confirmQueueItem,
  discardQueueItem,
  reprocessLetterboxd,
  viewQueue,
  importImdb,
  importLetterboxdRss,
  importNetflix,
  importSimkl,
  importTvTime,
  removeImport,
} from '@filmes/engine'
import { z } from 'zod'
import { defineTool, personName, invalidUsage, ownerAuthor } from '../tool.ts'
import { Effect } from 'effect'

export const consultTool = defineTool({
  name: 'consult',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'Só para admin. Consulta SQL livre ao banco derivado, só leitura (um SELECT). Devolve {columns, rows}. ' +
    'Escrita é recusada com o erro read_only; SQL que não roda, com invalid_sql. Quem não tem admin: true recebe ' +
    'admin_only. Para achar o ID de um filme ou de uma entidade pelo nome, use search_catalog.',
  input: z.object({
    sql: z.string().min(1).describe('uma consulta SELECT'),
  }),
  admin: true,
  run: ({ sql }) => consult(sql),
})

/** The worker's outcome as the tool's result: its value, or its error. */
const fromWorker = <A>(outcome: () => Promise<Outcome<A>>) =>
  Effect.flatMap(Effect.promise(outcome), (done) =>
    done.exitCode === 0
      ? Effect.succeed(done.output)
      : Effect.fail(
          engineError(
            done.output.error.code,
            done.output.error.message,
            done.output.error.reason,
          ),
        ),
  )

export const evaluateTool = defineTool({
  name: 'evaluate',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    openWorldHint: false,
  },
  description:
    'Só para admin. Mede a Recomendação: recall@50 e cobertura no top 5 sobre as Notas guardadas de fora (offline, ' +
    'das Pessoas e de uma amostra do MovieLens), com o erro da nota prevista (ausente por ora) ' +
    'e a parecença média do top 5; e o Feedback das últimas dez Sessões (online), com a satisfação de cada Presente e a ' +
    'discordância. Grava um relatório datado ' +
    'na pasta de avaliações (FILMES_AVALIACOES) e devolve as medidas, os avisos e o caminho do relatório. O resto segue ' +
    'gravando enquanto mede. Demora (minutos com o MovieLens inteiro): manda ' +
    'notificações de progresso de 0 a 100. Com replaySessions, só repete as Sessões, sem relatório e sem gravar nada. ' +
    'Quem não tem admin: true recebe admin_only.',
  input: z.object({
    grid: z
      .boolean()
      .optional()
      .describe(
        'compara também os pesos da grade e devolve os três melhores conjuntos',
      ),
    replaySessions: z
      .boolean()
      .optional()
      .describe(
        'no lugar das medidas, refaz o primeiro pedido de cada Sessão com o motor de hoje, só com os Fatos de antes ' +
          'da data dela, e dá por Sessão quantos do top 5 ela marcou depois como Já vi ou Trocado, a média de votos ' +
          'no IMDb do top 5 e a fração de antes de 1970, com a média de cada medida',
      ),
  }),
  admin: true,
  // In the app, the run goes to the admin worker (#1032), and the call
  // waits on it; a second call joins the running one.
  run: ({ grid, replaySessions: replay }, { progress, adminJobs }) => {
    if (adminJobs === undefined)
      return replay
        ? replaySessions
        : evaluate({ grid: grid ?? false, onProgress: progress })
    return replay
      ? fromWorker(() => adminJobs.replaySessions())
      : fromWorker(() =>
          adminJobs.evaluate(grid ?? false, (event) => {
            void Effect.runPromise(progress(event))
          }),
        )
  },
})

export const exportTool = defineTool({
  name: 'export',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'As Notas de uma Pessoa no arquivo de outro serviço. format imdb: o CSV de avaliações do IMDb (a Nota vigente de ' +
    'cada filme, dobrada para 1 a 10), o único que o import do MovieLens aceita (movielens.org, Import or Export Data). ' +
    'format letterboxd: o CSV que o import do Letterboxd lê (letterboxd.com/about/importing-data), para o diário dela: um filme por ' +
    'linha, com a Nota vigente (do import, do Feedback, do Cartaz ou da conversa) em 1 a 10, ou em branco se só há Já ' +
    'visto, e a data em que viu por último. format letterboxd-watchlist: a Watchlist atual dela, sem o que ela já viu, no ' +
    'CSV que o import de watchlist do Letterboxd lê. Devolve o arquivo em `content` (texto UTF-8, para o Dono salvar como .csv), ' +
    'quantas Notas saíram (`ratings`), quantos filmes (`films`) e quantos são de fora do Catálogo (`outsideCatalog`). No ' +
    'app, a página Importar e exportar da Pessoa baixa os mesmos arquivos.',
  input: z.object({
    person: personName('slug, nome ou apelido da Pessoa; "dono" é o Dono'),
    format: z
      .enum(EXPORT_FORMATS)
      .describe(
        'imdb: CSV de avaliações do IMDb, para importar no MovieLens ou no Simkl; letterboxd: CSV para importar no diário do ' +
          'Letterboxd; letterboxd-watchlist: CSV para importar na watchlist do Letterboxd',
      ),
  }),
  run: ({ person, format }) => exportRatings(person, format),
})

/** The reason `discard` records when none is given, as the CLI's. */
const IGNORE = 'ignorar'

export const importQueueTool = defineTool({
  name: 'import_queue',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    openWorldHint: true,
  },
  description:
    'A fila do Letterboxd: os filmes de um import que o motor não resolveu sozinho esperam a decisão do Dono. ' +
    'view: os itens (id, nome, ano, por que estão na fila, de quem, a Nota de 1 a 10 que o arquivo de cada um deu) com os candidatos que o TMDB já deu. ' +
    'confirm: o item é este filme (`film`: tconst, link do IMDb ou do TMDB). discard: não entra (`reason`, ex. ' +
    '"não é filme"; padrão "ignorar"). reprocess: pergunta de novo ao TMDB pelos itens que ele não respondeu no import, ' +
    'de uma Pessoa ou de todas. A decisão vale para todas as Pessoas com o mesmo filme e é um commit em nome do Dono. ' +
    'Mostre os candidatos e só confirme com o sim do Dono.',
  input: z.object({
    action: z
      .enum(['view', 'confirm', 'discard', 'reprocess'])
      .describe('view, confirm, discard ou reprocess'),
    id: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('confirm, discard: o id do item, como view devolve'),
    film: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('confirm: tconst ou link do filme no IMDb ou no TMDB'),
    reason: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('discard: por que não entra'),
    person: personName(
      'reprocess: slug, nome ou apelido da Pessoa; sem ela, todas',
    ).optional(),
  }),
  run: (i) =>
    Effect.gen(function* () {
      if (i.action === 'view') return yield* viewQueue
      const author = yield* ownerAuthor
      if (i.action === 'reprocess')
        return yield* reprocessLetterboxd({
          person: i.person,
          author,
        })
      if (i.id === undefined)
        return yield* invalidUsage(`import_queue ${i.action} precisa de id`)
      if (i.action === 'discard')
        return yield* discardQueueItem({
          id: i.id,
          reason: i.reason ?? IGNORE,
          author,
        })
      if (i.film === undefined)
        return yield* invalidUsage('import_queue confirm precisa de film')
      return yield* confirmQueueItem({ id: i.id, film: i.film, author })
    }),
})

export const importTool = defineTool({
  name: 'import',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    openWorldHint: true,
  },
  description:
    'Importa o RSS público do Letterboxd de uma Pessoa (`letterboxdRss`, o usuário dela: as ~50 entradas recentes do ' +
    'diário viram Notas e Já vistos), o CSV de avaliações do IMDb dela (`imdbCsv`, o texto do arquivo "Your Ratings" > ' +
    'Export: cada filme do Catálogo vira Nota e Já visto, a nota de 1 a 10 lida na Escala dela; ou o da Watchlist ' +
    'dela, cujos filmes vão para a watchlist, e a Watchlist mais recente substitui a anterior), o backup do Simkl dela ' +
    '(`simklJson`, o texto do SimklBackup.json: filmes e filmes de anime com nota viram Notas, os completed sem nota ' +
    'Já vistos e os plantowatch a watchlist. Para séries e animes entram Episódios, Notas, estados e datas), o backup do TV Time ' +
    'dela pelo TV Time Liberator (`tvtimeJson`, o texto do movies.json de dentro do tv-time-export.zip; cada filme ' +
    'assistido vira Já visto, a nota vira Nota, e o que ela queria ver vai para a watchlist), o histórico da Netflix ' +
    'dela (`netflixCsv`, o texto do NetflixViewingHistory.csv que o perfil baixa em Conta > Atividade de visualização: ' +
    'cada filme vira Já visto do dia, sem Nota; episódios de série ficam de fora e são contados em `series`; o título ' +
    'que um só filme do Catálogo tem vira esse filme, e o resto vai para import_queue; o histórico mais recente ' +
    'substitui o anterior), ou tira um import ' +
    '(`remove`: o registro na Pessoa, o arquivo guardado e os Fatos que só ele trazia). Uma coisa por chamada. O RSS só ' +
    'com o consentimento da própria Pessoa: pergunte a ela, pelo Dono, antes de baixar, e mande `consent: true` só com o ' +
    'sim; sem ele, nada é baixado. O ZIP do Letterboxd, o do Trakt e o gdpr-data.zip do TV Time sobem só pelo app ' +
    '(Importar), não por aqui: o do TV Time traz as credenciais da conta; o CSV do IMDb, o backup do Simkl e o ' +
    'movies.json do Liberator sobem pelos dois. Devolve o relatório: no RSS, a resolução (filmes resolvidos por caminho, descartados, `queue` ' +
    'com os que esperam o Dono em import_queue, Fatos novos); no CSV do IMDb, os Fatos novos e `outsideCatalog` (títulos ' +
    'que o Catálogo não tem, como séries); no backup do Simkl, novas séries (`shows`), novos Episódios (`episodes`), `resolved` e `unresolved` (filmes que ' +
    'nem o ID do IMDb nem o do TMDB acharam no Catálogo); no TV Time, os Fatos novos, `queue` ' +
    '(filme sem ID do IMDb, para import_queue) e `outsideCatalog`; na Netflix, os Fatos novos, `series` e `queue`; com remove, o import tirado e os Fatos que saíram. Usuário ou arquivo errado ' +
    'é erro com código.',
  input: z.object({
    person: personName(
      'slug, nome ou apelido da Pessoa; com remove, opcional',
    ).optional(),
    letterboxdRss: z
      .string()
      .regex(/^[A-Za-z0-9_]+$/, 'usuário do Letterboxd: letras, dígitos e _')
      .optional()
      .describe('o usuário dela no Letterboxd'),
    imdbCsv: z
      .string()
      .min(1)
      .optional()
      .describe(
        'o texto inteiro do CSV de avaliações ou da Watchlist do IMDb que a Pessoa mandou',
      ),
    simklJson: z
      .string()
      .min(1)
      .optional()
      .describe(
        'o texto inteiro do SimklBackup.json que a Pessoa mandou (o JSON de dentro do SimklBackup.zip)',
      ),
    tvtimeJson: z
      .string()
      .min(1)
      .optional()
      .describe(
        'o texto inteiro do movies.json do TV Time Liberator que a Pessoa mandou (de dentro do tv-time-export.zip), ou de um arquivo do export do próprio app do TV Time (tvtime-movies.csv, tvtime-series-episodes.csv, tvtime-series.json...), um por chamada; o gdpr-data.zip do TV Time não, que sobe só pelo app',
      ),
    netflixCsv: z
      .string()
      .min(1)
      .optional()
      .describe(
        'o texto inteiro do NetflixViewingHistory.csv que a Pessoa mandou (colunas Title e Date)',
      ),
    consent: z
      .literal(true)
      .optional()
      .describe('letterboxdRss: a Pessoa disse sim a baixar o RSS dela'),
    remove: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe(
        'o arquivo do import, como person view mostra em imports (imports/<pessoa>/...), ou só o nome dele',
      ),
  }),
  run: (i) =>
    Effect.gen(function* () {
      const author = yield* ownerAuthor
      const { person } = i
      const asked = [
        i.letterboxdRss,
        i.imdbCsv,
        i.simklJson,
        i.tvtimeJson,
        i.netflixCsv,
        i.remove,
      ].filter((value) => value !== undefined)
      if (asked.length !== 1)
        return yield* invalidUsage(
          'mande letterboxdRss, imdbCsv, simklJson, tvtimeJson, netflixCsv ou remove, um só',
        )
      if (i.remove !== undefined)
        return yield* removeImport({ file: i.remove, person, author })
      if (i.imdbCsv !== undefined) {
        if (person === undefined)
          return yield* invalidUsage('o CSV do IMDb precisa de person')
        return yield* importImdb({
          person,
          original: `${person}-imdb-ratings.csv`,
          content: new TextEncoder().encode(i.imdbCsv),
          author,
        })
      }
      if (i.simklJson !== undefined) {
        if (person === undefined)
          return yield* invalidUsage('o backup do Simkl precisa de person')
        return yield* importSimkl({
          person,
          original: 'SimklBackup.json',
          content: new TextEncoder().encode(i.simklJson),
          author,
        })
      }
      if (i.tvtimeJson !== undefined) {
        if (person === undefined)
          return yield* invalidUsage('o backup do TV Time precisa de person')
        return yield* importTvTime({
          person,
          original: 'movies.json',
          content: new TextEncoder().encode(i.tvtimeJson),
          author,
        })
      }
      if (i.netflixCsv !== undefined) {
        if (person === undefined)
          return yield* invalidUsage('o histórico da Netflix precisa de person')
        return yield* importNetflix({
          person,
          original: 'NetflixViewingHistory.csv',
          content: new TextEncoder().encode(i.netflixCsv),
          author,
        })
      }
      if (person === undefined)
        return yield* invalidUsage('o RSS precisa de person')
      if (i.consent !== true)
        return yield* invalidUsage(
          'o RSS só com o consentimento da Pessoa: pergunte e mande consent: true',
        )
      return yield* importLetterboxdRss({
        person,
        user: i.letterboxdRss!,
        author,
      })
    }),
})
