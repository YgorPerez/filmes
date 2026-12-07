import { queryOptions } from '@tanstack/react-query'
import { readMyModeration } from '#/content/moderation'
import { readPersonPage } from '#/content/people'

// What every tab of Meu gosto shows (#1041): her page and her Moderação,
// as TanStack Query holds them, so switching tabs reads only the tab's
// own data. A post through `useFetchForm` marks them stale, and the route
// reads them fresh when she comes from another page. Client-safe.

/** Her Pessoa page. */
export const myPageQuery = (person: string) =>
  queryOptions({
    queryKey: ['meu-gosto', 'pagina', person],
    queryFn: () => readPersonPage({ data: person }),
  })

/** Her Moderação: the notice of her hidden Perfil. */
export const myModerationQuery = () =>
  queryOptions({
    queryKey: ['meu-gosto', 'moderacao'],
    queryFn: () => readMyModeration(),
  })
