import type { Change } from '@filmes/finder/episode-marks'
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { searchText } from './shared-household'

// What the pieces of `/perfis` ask the server beside the page: a title's
// actions, the episodes seen, and the filters' options and count.

export const changeTitle = createServerFn({ method: 'POST' })
  .validator(
    (value: {
      person: string
      session: string
      explore?: string
      film: string
      chooser: string
      action: string
    }) => ({
      person: searchText(value?.person) ?? '',
      session: searchText(value?.session) ?? '',
      explore: searchText(value?.explore)?.slice(0, 8000),
      film: searchText(value?.film),
      chooser: searchText(value?.chooser),
      action: searchText(value?.action),
    }),
  )
  .handler(async ({ data }) => {
    const { householdView, householdTitle } =
      await import('#/platform/households')
    const view = await householdView(
      getRequest(),
      data.person,
      data.session,
      data.explore,
      data.film,
      'refresh',
    )
    if (
      !view?.selected ||
      view.selected.chooser !== data.chooser ||
      !data.action
    )
      return null
    return householdTitle(view.selected, data.film, data.action)
  })

const historyText = (value: unknown) => searchText(value) ?? ''
export const changeHistory = createServerFn({ method: 'POST' })
  .validator(
    (
      value: Change & {
        person?: string
        session?: string
        explore?: string
        film: string
        chooser: string
      },
    ) => ({
      person: historyText(value.person),
      session: historyText(value.session),
      explore: searchText(value.explore)?.slice(0, 8000),
      film: historyText(value.film),
      chooser: historyText(value.chooser),
      episode: historyText(value.episode),
      requestId: historyText(value.requestId),
      undo: searchText(value?.undo),
    }),
  )
  .handler(async ({ data }) => {
    const { householdEpisodeChange } = await import('#/platform/households')
    return householdEpisodeChange(getRequest(), data)
  })

type LookupData = {
  person: string
  field: string
  query: string
  filters?: Record<string, string>
}

const smallFilters = (filters: Record<string, string>) => {
  if (JSON.stringify(filters).length > 8000) throw new Error('Invalid filters')
  return filters
}

type TagsData = {
  person: string
  filters: Record<string, string>
  group?: string
  limit: number
}

/** Every tag with a title under the filters, in its group (#3371). */
export const readCasaTags = createServerFn({ method: 'GET' })
  .validator(({ person, filters, group, limit }: TagsData) => ({
    person: String(person),
    filters: smallFilters(filters),
    limit: Number(limit),
    ...(typeof group === 'string' && { group }),
  }))
  .handler(async ({ data: { person, filters, ...asked } }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const { sharedTags } = await import('#/platform/households')
    const tags = await sharedTags(getRequest(), person, filters, asked)
    if (!tags) throw new Error('unavailable')
    return tags
  })

export const lookupOptions = createServerFn({ method: 'GET' })
  .validator((data: LookupData) => {
    if (
      typeof data?.person !== 'string' ||
      typeof data.field !== 'string' ||
      typeof data.query !== 'string'
    )
      throw new Error('Invalid filter search')
    return {
      person: data.person,
      field: data.field,
      query: data.query.slice(0, 120),
      ...(data.filters && { filters: smallFilters(data.filters) }),
    }
  })
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const { sharedOptions } = await import('#/platform/households')
    return sharedOptions(getRequest(), data)
  })

const count = createServerFn({ method: 'GET' })
  .validator(
    (data: { person: string; filters: Record<string, string> }) => data,
  )
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const { sharedCount } = await import('#/platform/households')
    return sharedCount(getRequest(), data.person, data.filters)
  })

export const countDraft = (data: Parameters<typeof count>[0]['data']) =>
  count({ data })
