import { Context, Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import type { EngineError, Environment } from '../runtime/EngineError.ts'

/** A temporary installation (the Finder's on-device grant, #1952) must still
 * be authorized inside the write transaction of every change to her own
 * profile: visibility, playback preferences and PIN. */
export const profileApproval = Context.Reference<
  Effect.Effect<void, EngineError, DataStore | Environment>
>('finder/profileApproval', { defaultValue: () => Effect.void })
