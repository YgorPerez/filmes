import { EXPORT_FORMATS, exportRatings } from '@filmes/engine'
import { z } from 'zod'
import { defineTool, personName } from '../tool.ts'

export default defineTool({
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
