import { createServerFn } from '@tanstack/react-start'
import { setResponseHeaders } from '@tanstack/react-start/server'
import { ownerMiddleware, requireOwner } from './owner'
import { sessionLinkHeaders, sessionLinkSearch } from './session-link-address'

// The Indicação's check (#1077): which films of the search would not
// enter, and why ("Veto de Iara a terror"), before anyone taps Indicar.
// The Link da Sessão asks for its chosen Presente; the Cartaz's sheet for
// the logged-in Dono, in one of her open Sessions. The answer is film →
// why; a film that would enter is not in it.

/** At most this many films per check: one search's. */
const MAX_FILMS = 30

/** The films to check: IMDb ids, each once. */
export const checkFilms = (value: unknown): string[] =>
  Array.isArray(value)
    ? [
        ...new Set(
          value.filter(
            (id): id is string => typeof id === 'string' && /^tt\d+$/.test(id),
          ),
        ),
      ].slice(0, MAX_FILMS)
    : []

/** The check of the Link da Sessão's search, for its chosen Presente. */
export const readNominateCheck = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const given = (value ?? {}) as Record<string, unknown>
    return { ...sessionLinkSearch(given), filmes: checkFilms(given.filmes) }
  })
  .handler(async ({ data, context }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appNominateCheck } = await import('#/platform/nominate')
    return appNominateCheck(data, data.filmes, context.owner?.person ?? null)
  })

/** The check of the Cartaz's sheet, for the logged-in Dono. */
export const readOwnerNominateCheck = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const { sessao, filmes } = (value ?? {}) as Record<string, unknown>
    if (typeof sessao !== 'string' || !/^[\w-]{1,80}$/.test(sessao))
      throw new Error('sessao required')
    return { sessao, filmes: checkFilms(filmes) }
  })
  .handler(async ({ data, context }) => {
    requireOwner(context.owner)
    const { appNominationCheck } = await import('#/platform/gallery-nominate')
    return appNominationCheck(context.owner.person, data.sessao, data.filmes)
  })
