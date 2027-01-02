import { playbackTimelineByCode, type Engine } from '@filmes/engine'
import { isPlaybackCode } from '../../server/playback-starts'
import { invalid, reply, unavailable } from './app-reply'
import { valueOrCode } from './engine-log'
import type { Owner } from './owners'

// Both the machine login and the dashboard supply the authenticated account.
// A code identifies one play. It never authorizes a read.
export async function playbackReport(
  engine: Engine,
  owner: Owner | null,
  body: unknown,
) {
  if (!owner?.admin) return reply({ error: 'forbidden' }, 403)
  if (!body || typeof body !== 'object' || !('code' in body)) return invalid()
  const controls = 'controls' in body ? body.controls : false
  if (
    !isPlaybackCode(body.code) ||
    typeof controls !== 'boolean' ||
    Object.keys(body).some((key) => key !== 'code' && key !== 'controls')
  )
    return invalid()

  const parts = valueOrCode(
    'playback timeline',
    await engine.run(playbackTimelineByCode(body.code, controls)),
  )
  return parts === null ? unavailable() : reply({ parts })
}
