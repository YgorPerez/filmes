import { createServerFn } from '@tanstack/react-start'
import { filmParam } from './catalog-search'
import { ownerMiddleware } from './owner'
import { sessionLinkSearch } from './session-link-address'

// How a Nota prevista came about (#651), loaded when its name on the
// "previsto" line opens the panel: for a logged-in Dono, or with the Link
// da Sessão the page was opened by, for the Presente it names.

const SLUG = /^[a-z0-9-]{1,80}$/

/** The breakdown (`appPredictionBreakdown`), or null. */
const readPredictionBreakdown = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const search = (value ?? {}) as Record<string, unknown>
    const film = filmParam(search.filme)
    const person = search.pessoa
    if (film === undefined) throw new Error('film required')
    if (typeof person !== 'string' || !SLUG.test(person))
      throw new Error('person required')
    return { film, person, link: sessionLinkSearch(search) }
  })
  .handler(async ({ context, data }) => {
    const { appPredictionBreakdown } =
      await import('#/platform/prediction-breakdown')
    return appPredictionBreakdown(data.person, data.film, {
      owner: context.owner !== null,
      link: data.link.sessao ? data.link : null,
    })
  })

/** The loader of a Dono's page. */
export const ownerPredictionBreakdown = (person: string, film: string) =>
  readPredictionBreakdown({ data: { pessoa: person, filme: film } })

/** The loader of a page under the Link da Sessão: its key goes along. */
export const linkPredictionBreakdown =
  (link: { sessao?: string; chave?: string; presente?: string }) =>
  (person: string, film: string) =>
    readPredictionBreakdown({ data: { ...link, pessoa: person, filme: film } })
