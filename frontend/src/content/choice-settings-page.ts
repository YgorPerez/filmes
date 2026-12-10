import type { ChoiceSettingsJson, LinkWeightPreview } from '@filmes/engine'
import { createServerFn } from '@tanstack/react-start'
import { CHOICE_LINKS, type ChoiceLink } from './choice-settings'
import { oneOf } from './form-fields'
import { ownerMiddleware, requireOwner } from './owner'

/** Como o app escolhe (#1000): her settings, or those of a Pessoa she
 * sees (#1300), for the screen. Apart from `choice-settings.ts`, which the
 * server's action reads. */
export const readChoiceSettings = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((person: unknown) =>
    typeof person === 'string' && person !== '' ? person : undefined,
  )
  .handler(async ({ context, data }): Promise<ChoiceSettingsJson | null> => {
    requireOwner(context.owner)
    const { appChoiceSettings } = await import('#/platform/choice-settings')
    return appChoiceSettings(context.owner, data)
  })

/** What the preview of an elo weight asks: whose, which elo, which
 * weight. */
type LinkWeightAsk = { person: string; link: ChoiceLink; weight: number }

const ask = (value: unknown): LinkWeightAsk => {
  const { person, link, weight } = (value ?? {}) as Record<string, unknown>
  const l = oneOf(CHOICE_LINKS, typeof link === 'string' ? link : undefined)
  if (
    typeof person !== 'string' ||
    person === '' ||
    !l ||
    typeof weight !== 'number' ||
    !Number.isFinite(weight)
  )
    throw new Error('person, link and weight required')
  return { person, link: l, weight }
}

/** Her solo top 10 now and with the elo at the new weight, before it is
 * saved (#544, #1300); null when the engine cannot answer. Writes
 * nothing. */
export const readLinkWeightPreview = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(ask)
  .handler(async ({ context, data }): Promise<LinkWeightPreview | null> => {
    requireOwner(context.owner)
    const { appLinkWeightPreview } = await import('#/platform/choice-settings')
    return appLinkWeightPreview(context.owner, data)
  })
