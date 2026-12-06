import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware } from './owner'
import { reactionTarget } from './reaction-form'

// The read of Curtidas and Comentários públicos a page's loader makes for
// its item (#602): an entry of the Diário on its page, a Lista (#596) on
// hers, then `<Reactions>` (`ui/reactions.tsx`) with what it gives.

/** The Curtidas and the comments of an item, as the logged-in Pessoa (or
 * nobody) sees them; null when it is not there for her, or the engine
 * cannot run. A list page's loader: `readReactions({ data: { target } })`. */
export const readReactions = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => {
    const { target } = (data ?? {}) as { target?: unknown }
    return { target: reactionTarget(target) }
  })
  .handler(async ({ context, data }) => {
    if (data.target === null) return null
    const { appReactions } = await import('#/platform/reactions')
    return appReactions(data.target, context.owner?.person ?? null)
  })
