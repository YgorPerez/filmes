import {
  playbackCohort,
  playbackTimelineByCode,
  type CohortFilters,
  type Engine,
} from '@filmes/engine'
import {
  PLAY_OPENINGS,
  PLAY_ROUTES,
  PLAYBACK_MODES,
} from '@filmes/finder/playback-start'
import { isVersion } from '@filmes/finder/playback-start-report'
import { isPlaybackCode } from '../../server/playback-starts'
import { invalid, reply, unavailable } from './app-reply'
import { valueOrCode } from './engine-log'
import type { Owner } from './owners'

const isFields = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const oneOf = (list: readonly string[]) => (value: unknown) =>
  typeof value === 'string' && list.includes(value)

const FILTERS: Readonly<
  Record<keyof CohortFilters, (value: unknown) => boolean>
> = {
  mode: oneOf(PLAYBACK_MODES),
  version: isVersion,
  route: oneOf(PLAY_ROUTES),
  opening: oneOf(PLAY_OPENINGS),
}
const isCohort = (value: unknown): value is CohortFilters =>
  isFields(value) &&
  Object.entries(value).every(
    ([name, asked]) =>
      Object.hasOwn(FILTERS, name) &&
      FILTERS[name as keyof CohortFilters](asked),
  )

// Both the machine login and the dashboard supply the authenticated account.
// A code identifies one play. It never authorizes a read. The totals of many
// plays (`cohort`) ask for the same account, and the engine alone decides
// which groups are large enough to tell.
export async function playbackReport(
  engine: Engine,
  owner: Owner | null,
  body: unknown,
) {
  if (!owner?.admin) return reply({ error: 'forbidden' }, 403)
  if (!isFields(body)) return invalid()
  const { code, cohort, controls = false, ...others } = body
  if (typeof controls !== 'boolean' || Object.keys(others).length > 0)
    return invalid()

  if (isCohort(cohort) && !('code' in body)) {
    const told = valueOrCode(
      'playback cohort',
      await engine.run(playbackCohort(cohort, controls)),
    )
    return told === null ? unavailable() : reply({ cohort: told })
  }
  if (!isPlaybackCode(code) || 'cohort' in body) return invalid()
  const parts = valueOrCode(
    'playback timeline',
    await engine.run(playbackTimelineByCode(code, controls)),
  )
  return parts === null ? unavailable() : reply({ parts })
}
