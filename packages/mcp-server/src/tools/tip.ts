import { tip, withWatchProviders } from '@filmes/engine'
import { Effect } from 'effect'
import { z } from 'zod'
import { defineTool, imdbId, personName } from '../tool.ts'

/** How many of her lines the film carries, the strongest first. */
const LINES = 3

export default defineTool({
  name: 'tip',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: true,
  },
  description:
    'A Dica: um filme só para uma Pessoa, fora de uma Sessão ("me dá uma dica", "o que eu vejo hoje?", sem ninguém junto). ' +
    'É a Recomendação com ela sozinha e sem o que ela já viu, com os Vetos dela, o Clima pedido (`mood`, que puxa a ordem e deixa só os filmes dele) ' +
    'e onde assistir pela regra do Só o que temos: `services` (ids de provedor do TMDB) ou `household` (os Serviços e a Coleção de uma Casa dela); sem os dois, tanto faz. ' +
    'O filme é sorteado entre as 12 primeiras posições, a posição k pesando 1/k, como o Surpreenda-me. O sorteio depende só da Pessoa, do dia e de `after`: ' +
    'a mesma pergunta dá o mesmo filme, e nada é gravado (nem Sessão, nem Fato). Para "Outra", chame de novo com `after` com todos os filmes que já saíram; nenhum se repete. ' +
    'Devolve `film` ({id, title, year, predicted (Nota prevista de 1 a 10, ou null), lines (as Evidências mais fortes dela), filmLines, ' +
    'watchProviders (onde assistir no Brasil; ao citar, diga "dados: JustWatch")}, ou null quando nada passou ou todos já saíram), ' +
    '`reason` (o Motivo: `kind` e `name`, ou null) e `left` (quantos o "Outra" ainda pode sortear). ' +
    'Se ela quiser o filme, `person` com `watchlist_add` o põe na lista dela; para ver com alguém, abra uma Sessão com `recommend` e o filme em `similar`.',
  input: z.object({
    person: personName(
      'para quem é a Dica; sem isto, para quem está logado',
    ).optional(),
    kind: z
      .enum(['film', 'show'])
      .optional()
      .describe('filme (o padrão) ou Série de TV'),
    mood: z
      .string()
      .optional()
      .describe('um Clima de `config/moods.toml`; sem isto, tanto faz'),
    services: z
      .array(z.number().int().positive())
      .optional()
      .describe('ids de provedor do TMDB onde o filme tem de estar'),
    household: z
      .string()
      .optional()
      .describe(
        'slug de uma Casa dela: vale o que os Serviços ou a Coleção da Casa têm, no lugar de `services`',
      ),
    after: z
      .array(imdbId)
      .optional()
      .describe('IDs do IMDb dos filmes que a Dica já deu nesta conversa'),
  }),
  run: ({ person, ...asked }) =>
    Effect.gen(function* () {
      const out = yield* tip({ person: person ?? 'dono', ...asked })
      const { films, warnings } = yield* withWatchProviders({
        films: out.film === null ? [] : [out.film],
        warnings: out.warnings,
      })
      const [film] = films
      return {
        person: out.person,
        date: out.date,
        film:
          film === undefined
            ? null
            : {
                id: film.id,
                title: film.title,
                year: film.year,
                predicted: film.predictedRating?.[out.person]?.value ?? null,
                lines: (film.evidence[out.person] ?? [])
                  .slice(0, LINES)
                  .map((e) => e.text),
                filmLines: film.filmLines.map((e) => e.text),
                ...(film.watchProviders !== undefined && {
                  watchProviders: film.watchProviders,
                }),
              },
        reason:
          out.reason === null
            ? null
            : { kind: out.reason.kind, name: out.reason.name ?? null },
        left: out.left,
        warnings,
      }
    }),
})
