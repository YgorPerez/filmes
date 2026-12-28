import { Effect, Redacted, Semaphore } from 'effect'
import { Environment } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { field } from './json.ts'
import { getJson, Transport } from './Source.ts'
import { failureKind } from './failure.ts'
import { SourceCache } from './SourceCache.ts'

// Simkl permits ten GETs per second. Space live requests across pages,
// including retries. Reading a recording or a cached entry never waits.
export const simklGate = Semaphore.makeUnsafe(1)

// Only the public metadata, never a user's ratings or list.
export const publicAnime = Effect.fnUntraced(function* (
  site: 'mal' | 'simkl',
  id: number,
) {
  const client = (yield* Environment).animeClients[site]
  if (!client) return null
  const run = yield* Run
  const cache = yield* SourceCache
  const key = site + '-' + id
  const cached = yield* cache.read('anime', key, run.today)
  if (cached) return cached.body
  if (yield* run.isSourceDisabled(site)) return null
  const token = Redacted.value(client)
  const live =
    site === 'mal'
      ? getJson('https://api.myanimelist.net/v2/anime/' + id + '?fields=mean', {
          'X-MAL-CLIENT-ID': token,
        })
      : simklGate.withPermits(1)(
          Effect.andThen(
            Effect.sleep(110),
            getJson('https://api.simkl.com/anime/' + id, {
              'simkl-api-key': token,
            }),
          ),
        )
  const response = yield* (yield* Transport)
    .answer({ id: site, folder: 'anime', notFound: null }, key, live)
    .pipe(
      Effect.catch((error) =>
        Effect.gen(function* () {
          const kind = failureKind(error)
          yield* run.disableSource(site, kind)
          yield* Effect.logWarning(site, kind)
          return null
        }),
      ),
    )
  if (!response) return null
  const ids = field(response, 'ids')
  if ((site === 'mal' ? field(response, 'id') : field(ids, 'simkl')) !== id) {
    yield* Effect.logWarning(site, 'invalid entry')
    return null
  }
  const result =
    site === 'mal'
      ? { mean: field(response, 'mean') ?? null }
      : {
          ids,
          ratings: field(response, 'ratings'),
          relations: field(response, 'relations'),
        }
  yield* cache.write('anime', key, result, run.today, 1)
  return result
})
