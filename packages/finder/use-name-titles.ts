// Reads the page of a person in the app (#4518).
import { useCallback } from 'react'
import { client, liveClient } from './app-device'
import type { PageTitles } from './facet-titles'
import { nameBody, type NameAnswer, type NameAsked } from './name-page'
import { pageKey } from './page-cache'
import { usePageTitles, type ReadFrom } from './use-page-titles'

const reads = { kept: client, live: liveClient }

/** `held`, the titles she left on the TV. */
export function useNameTitles(asked: NameAsked, held?: PageTitles<NameAnswer>) {
  const read = JSON.stringify(asked)
  const ask = useCallback(
    (from: ReadFrom, cursor?: string) =>
      reads[from].namePage({ ...(JSON.parse(read) as NameAsked), cursor }),
    [read],
  )
  const key = pageKey('titulo', nameBody(asked))
  return usePageTitles<NameAnswer>({ read, key, ask, held })
}
