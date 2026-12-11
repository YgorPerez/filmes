import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

/** What the phone asks the next turn of: the Session, whose turn came
 * before (null at the start), whether she goes again, and who is away. */
type PhoneDealInput = {
  session: string
  after: string | null
  again: boolean
  away: string[]
  /** Her deck before had no sim: a batch of 5 (#1586). */
  batch: boolean
}

const SLUG = /^[\w-]{1,80}$/u

/** The deal's input, or a refusal: slugs only, a few away. */
function dealInput(value: unknown): PhoneDealInput {
  const v = (value ?? {}) as Record<string, unknown>
  const slug = (x: unknown) => typeof x === 'string' && SLUG.test(x)
  if (typeof v.session !== 'string' || v.session === '')
    throw new Error('session required')
  const away = Array.isArray(v.away) ? v.away.filter(slug).slice(0, 50) : []
  return {
    session: v.session,
    after: slug(v.after) ? (v.after as string) : null,
    again: v.again === true,
    away: away as string[],
    batch: v.batch === true,
  }
}

/** The same-phone swipe's next turn of a Session (#1482, #1530), for the
 * logged-in Dono's phone: null when she is not among its Presentes or it
 * is closed. */
export const readPhoneDeal = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(dealInput)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appPhoneDeal } = await import('#/platform/phone-swipe')
    const { session, ...ask } = data
    return appPhoneDeal(session, context.owner.person, ask)
  })

/** Where the phone posts a turn's Votos (#1482). */
export const phoneVotesPath = (session: string) =>
  `/sessoes/${encodeURIComponent(session)}/escolher`
