import { openStorage } from './open-storage'

/** Where a Dono's draft of Notas is kept (`rating-draft.ts`). */
export const draftKey = (person: string) => `filmes-notas:${person}`

/** Whether Notas wait there, without reading them. */
export const draftWaits = (person: string) =>
  openStorage()?.getItem(draftKey(person))?.includes('"rating"')
