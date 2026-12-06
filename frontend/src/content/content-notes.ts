import { createServerFn } from '@tanstack/react-start'
import { filmParam } from './catalog-search'
import { ownerMiddleware } from './owner'
import { sessionLinkSearch } from './session-link-address'

// A film's Notas de conteúdo (#639), loaded when its section opens: for a
// logged-in Dono, or with the Link da Sessão the page was opened by.

/** The film's notes (`appContentNotes`), or null. */
export const readContentNotes = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const search = (value ?? {}) as Record<string, unknown>
    const film = filmParam(search.filme)
    if (film === undefined) throw new Error('film required')
    return { film, link: sessionLinkSearch(search) }
  })
  .handler(async ({ context, data }) => {
    const { appContentNotes } = await import('#/platform/content-notes')
    return appContentNotes(data.film, {
      owner: context.owner !== null,
      link: data.link.sessao ? data.link : null,
    })
  })

/** The loader of a page under the Link da Sessão: its key goes along. */
export const linkContentNotes =
  (link: { sessao?: string; chave?: string; presente?: string }) =>
  (film: string) =>
    readContentNotes({ data: { ...link, filme: film } })
