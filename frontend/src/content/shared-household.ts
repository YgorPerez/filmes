import { redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'

// `/perfis`, a Casa open on a shared screen: what its page reads. The page's
// route loads it, so it goes in every page's first chunk; what the page
// writes is in `shared-household-actions.ts`.

export function searchText(value: unknown) {
  return typeof value === 'string' ? value : undefined
}

export const readSharedHousehold = createServerFn({ method: 'GET' })
  .validator(
    (value: {
      person: string
      session: string
      explore?: string
      film?: string
      refresh?: boolean
      timeZone?: string
    }) => ({
      refresh: value?.refresh === true,
      timeZone: searchText(value?.timeZone)?.slice(0, 100),
      film: searchText(value?.film),
      person: searchText(value?.person) ?? '',
      explore: searchText(value?.explore)?.slice(0, 8000),
      session: searchText(value?.session) ?? '',
    }),
  )
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const [{ goToProfiles, householdTitle }, { asCasaBrowser }, { takeBack }] =
      await Promise.all([
        import('#/platform/households'),
        import('#/platform/server-env'),
        import('#/platform/shared-browsers'),
      ])
    return asCasaBrowser(async () => {
      const view = await goToProfiles(getRequest(), {
        ...data,
        mode: data.refresh ? 'refresh' : 'saved',
      })
      // She was on her way to a TV's page, and now somebody watches here.
      const back = takeBack(getRequest())
      if (back) throw redirect({ href: back })
      return (
        view && {
          ...view,
          title: await householdTitle(view.selected, data.film),
        }
      )
    })
  })

export type SharedHouseholdView = NonNullable<
  Awaited<ReturnType<typeof readSharedHousehold>>
>

/** Who watches, as the page has it once each PIN is in. */
export type SharedSelection = NonNullable<SharedHouseholdView['selected']>

/** What the address asks of the Casa, which every write repeats. */
export type SharedHouseholdAsk = {
  person: string
  session: string
  explore: string | undefined
  film: string | undefined
}
