import { groupStats, personStats, type StatsPeriod } from '@filmes/engine'
import { z } from 'zod'
import {
  asRequestOwner,
  defineTool,
  invalidUsage,
  personName,
} from '../tool.ts'

/** "all" or a year, as the engine's period. */
const periodOf = (period: 'all' | number | undefined): StatsPeriod =>
  period === undefined || period === 'all' ? 'all' : { year: period }

export default defineTool({
  name: 'stats',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'As Estatísticas de uma Pessoa (`person`) ou de um grupo de Presentes (`people`), de sempre ou de um ano ' +
    '(`period`). De uma Pessoa: os filmes dela (os Já vistos; num ano, as Assistidas daquele ano, com as Reprises), ' +
    'em seções como `totals` (filmes, minutos, diretores, países), `ratings` (as Notas de 1 a 10), `decades`, ' +
    '`calendar` (por mês, semana, dia da semana, sequência de semanas), `genres`, `crew`, `crowd` (as Notas contra ' +
    'a do IMDb) e as que o motor tiver. De um grupo: as Sessões em que todos estiveram entre os Presentes, os Filmes ' +
    'escolhidos, quem Puxou a escolha, os filmes mais Trocados, os Climas e as Restrições pedidos, a Satisfação ' +
    'ao longo das Sessões, o acerto da Aposta e a Compatibilidade de cada par. Com `list` (o `id` de uma Lista, de ' +
    '`lists`), as seções de uma Pessoa contam só os filmes daquela Lista que ela viu. Só contagens e médias, nunca ' +
    'Evidência.',
  input: z.object({
    person: personName(
      'a Pessoa: slug, nome ou apelido; "dono" é o Dono',
    ).optional(),
    people: z
      .array(personName('slug, nome ou apelido; "dono" é o Dono'))
      .min(1)
      .optional()
      .describe('o grupo: as Pessoas que estiveram juntas nas Sessões'),
    period: z
      .union([z.literal('all'), z.number().int().min(1888).max(9999)])
      .optional()
      .describe('"all" (o padrão) ou um ano, como 2025'),
    list: z
      .string()
      .optional()
      .describe('o id de uma Lista: só os filmes dela que a Pessoa viu'),
  }),
  run: ({ person, people, period, list }) => {
    const asked = periodOf(period)
    if (person !== undefined && people === undefined)
      return asRequestOwner(
        personStats({
          person,
          period: asked,
          ...(list === undefined ? {} : { list }),
        }),
      )
    if (person === undefined && people !== undefined && list === undefined)
      return asRequestOwner(groupStats({ people, period: asked }))
    return invalidUsage(
      'diga uma Pessoa (`person`) ou um grupo (`people`); a Lista (`list`) vale só para uma Pessoa',
    )
  },
})
