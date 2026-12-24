import { onDemand } from './on-demand'

/** The Combobox's list and its parts, loaded with the first field a page
 * draws (`combobox.tsx`); `preload` brings them in sooner (the stories
 * load them before each one draws, #2723). */
export const comboboxParts = onDemand(
  async () => (await import('./overlay-parts')).LoadedCombobox,
)
