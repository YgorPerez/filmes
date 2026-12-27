import type { TestedTvKind } from '@filmes/engine/tv-kinds'
import { createServerFn } from '@tanstack/react-start'

const readKinds = createServerFn({ method: 'GET' }).handler(async () => {
  const { appProvenTvKinds } = await import('#/platform/households')
  return appProvenTvKinds()
})

/** The kinds of TV a title was watched whole on (#4028). With no answer it is
 * none: the guide opens all the same, with "em teste" on each. */
export const readProvenTvKinds = (): Promise<TestedTvKind[]> =>
  readKinds().catch((error: unknown) => {
    console.warn('proven TV kinds: not read', (error as Error).name)
    return []
  })
