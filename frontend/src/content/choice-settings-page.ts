import type { ChoiceSettingsJson } from '@filmes/engine'
import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

/** Como o app escolhe (#1000): her settings, for the screen. Apart from
 * `choice-settings.ts`, which the server's action reads. */
export const readChoiceSettings = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }): Promise<ChoiceSettingsJson | null> => {
    requireOwner(context.owner)
    const { appChoiceSettings } = await import('#/platform/choice-settings')
    return appChoiceSettings(context.owner)
  })
