import { queryOptions, type QueryClient } from '@tanstack/react-query'
import { claimedSearch } from '#/content/claim-link-address'
import { moderationSearch } from '#/content/moderation-form'
import { personSearch } from '#/content/person-action'
import { isProgramAnswer } from '#/content/programs'
import { restoreSearch } from '#/content/my-data-restore'
import { readMyModeration } from '#/content/moderation'
import { readMyStart, readPersonPage } from '#/content/people'
import { readQueue } from '#/content/imports'
import type { MyTastePart } from '#/content/my-taste-tabs'
import { readRestorePreview } from '#/content/my-data-restore'
import { readMyPrograms } from '#/content/programs-page'
import { readPushSettings } from '#/content/push'
import { readTasteSummary } from '#/content/ratings'
import { profileNotice, readProfileSwitch } from '#/content/profile'
import { readStremioPanel } from '#/content/stremio-page'
import { readTraktPage } from '#/content/trakt'

// What every tab of Meu gosto shows (#1041): her page and her Moderação,
// as TanStack Query holds them, so switching tabs reads only the tab's
// own data. A post through `useMutationSubmit` marks them stale, and the route
// reads them fresh when she comes from another page. Client-safe.

/** Her Pessoa page. */
const myPageQuery = (person: string) =>
  queryOptions({
    queryKey: ['meu-gosto', 'pagina', person],
    queryFn: () => readPersonPage({ data: person }),
  })

/** Her Moderação: the notice of her hidden Perfil. */
const myModerationQuery = () =>
  queryOptions({
    queryKey: ['meu-gosto', 'moderacao'],
    queryFn: () => readMyModeration(),
  })

/** What a part of Meu gosto loads besides her page and her Moderação:
 * Gosto, her glance, Notas, taste and Programas; Dados e apps (#1419, its
 * own page), the connector's leftovers, Stremio and the restore; Conta
 * (its own page), her Perfil's switch and her browsers' Avisos. O que
 * você disse reads only her page (#1300). */
async function loadMyTastePart(
  part: MyTastePart,
  person: string,
  restaurar?: string,
) {
  switch (part) {
    case 'gosto': {
      const [trakt, queue, taste, programs] = await Promise.all([
        readTraktPage(),
        readQueue(),
        readTasteSummary(),
        readMyPrograms(),
      ])
      return {
        ...NONE,
        trakt:
          trakt.status === 'connected' || trakt.status === 'disconnected'
            ? trakt.status
            : null,
        // The films of her imports that wait for her in the queue (#274).
        pending:
          queue?.items.filter((item) => item.people.includes(person)).length ??
          0,
        taste,
        programs,
      }
    }
    case 'dados': {
      const [start, stremio, restore] = await Promise.all([
        readMyStart(),
        readStremioPanel({ data: person }),
        restaurar === undefined
          ? null
          : readRestorePreview({ data: restaurar }),
      ])
      return { ...NONE, start, stremio, restore }
    }
    case 'disse':
      return NONE
    case 'conta': {
      const [profile, push] = await Promise.all([
        readProfileSwitch(),
        readPushSettings(),
      ])
      return { ...NONE, profile, push }
    }
  }
}

const NONE = {
  start: undefined,
  trakt: null,
  pending: 0,
  taste: null,
  profile: null,
  programs: null,
  stremio: null,
  restore: null,
  push: undefined,
} as const

/** The query every part of Meu gosto reads: what the last form did, her
 * shows' marking, her Moderação, her Perfil's switch, her Programas, the
 * restore and the claim. */
export const myTasteSearch = (search: Record<string, unknown>) => ({
  ...personSearch(search),
  ...moderationSearch(search),
  perfil: profileNotice(search.perfil),
  // What her "Programas" did (#635).
  programa: isProgramAnswer(search.programa) ? search.programa : undefined,
  ...restoreSearch(search),
  ...claimedSearch(search),
})

export type MyTasteSearch = ReturnType<typeof myTasteSearch>

/** Her page and Moderação, and what the part loads. A switch of tab
 * (`stay`, or its preload from the same page) keeps her page and
 * Moderação from the query cache, which a post marks stale; coming from
 * another page reads them again (#1041). */
export async function loadMyTaste({
  queryClient,
  person,
  part,
  restaurar,
  switching,
}: {
  queryClient: QueryClient
  person: string
  part: MyTastePart
  restaurar?: string
  switching: boolean
}) {
  const fresh = switching ? {} : { staleTime: 0 }
  const [page, moderation, loaded] = await Promise.all([
    queryClient.fetchQuery({ ...myPageQuery(person), ...fresh }),
    queryClient.fetchQuery({ ...myModerationQuery(), ...fresh }),
    loadMyTastePart(part, person, restaurar),
  ])
  return { page, moderation, ...loaded }
}

export type MyTasteData = Awaited<ReturnType<typeof loadMyTaste>>
