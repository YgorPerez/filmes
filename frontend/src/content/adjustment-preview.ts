import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'
import { LEVELS, LINKS } from './person-action'
import { oneOf } from './form-fields'

/** What the preview of an Ajuste asks: whose, which link, which level. */
export type AdjustmentPreviewAsk = {
  person: string
  link: (typeof LINKS)[number]
  level: (typeof LEVELS)[number]
}

const ask = (value: unknown): AdjustmentPreviewAsk => {
  const { person, link, level } = (value ?? {}) as Record<string, unknown>
  const l = oneOf(LINKS, typeof link === 'string' ? link : undefined)
  const v = oneOf(LEVELS, typeof level === 'string' ? level : undefined)
  if (typeof person !== 'string' || person === '' || !l || !v)
    throw new Error('person, link and level required')
  return { person, link: l, level: v }
}

/** Her solo top 10 now and with the new level, before the Ajuste is saved
 * (#544); null when the engine cannot answer. Writes nothing. */
export const readAdjustmentPreview = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(ask)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appAdjustmentPreview } = await import('#/platform/people')
    return appAdjustmentPreview(data.person, data.link, data.level)
  })
