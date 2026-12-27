import { readFailed } from '@filmes/finder/failure-report'
import { queryOptions } from '@tanstack/react-query'
import { readShowParts } from '#/content/show-parts'

/** The parts of a show with the Notas of `person` (#4189). Ones a source did
 * not answer about are asked again when she comes back. */
export const showPartsQuery = (show: string, person: string) =>
  queryOptions({
    queryKey: ['partes', show, person],
    queryFn: () => readShowParts({ data: show }).catch(readFailed),
  })
