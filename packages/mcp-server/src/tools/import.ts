import { Effect } from 'effect'
import {
  importImdb,
  importLetterboxdRss,
  importNetflix,
  importSimkl,
  importTvTime,
  removeImport,
} from '@filmes/engine'
import { z } from 'zod'
import { defineTool, invalidUsage, ownerAuthor, personName } from '../tool.ts'

export default defineTool({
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
    'Já vistos e os plantowatch a watchlist; séries ficam de fora), o backup do TV Time ' +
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
    'que o Catálogo não tem, como séries); no backup do Simkl, os Fatos novos, `resolved` e `unresolved` (filmes que ' +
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
