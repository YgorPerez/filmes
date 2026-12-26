// The quality she picked for a title in this browser (#3652): one for a
// profile and a title, and a séries keeps one for all its episodes. Automática
// erases it.

type BrowserStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export type QualityOwner = { household: string; person: string; film: string }

const keyOf = ({ household, person, film }: QualityOwner) =>
  'finder:quality:' + JSON.stringify([household, person, film])

export function keptQuality(
  storage: BrowserStorage | undefined,
  owner: QualityOwner,
) {
  try {
    const height = Number(storage?.getItem(keyOf(owner)) ?? undefined)
    return Number.isSafeInteger(height) && height > 0 ? height : undefined
  } catch {
    // A browser that keeps nothing plays in Automática.
    return undefined
  }
}

export function keepQuality(
  storage: BrowserStorage | undefined,
  owner: QualityOwner,
  height: number | undefined,
) {
  try {
    if (height === undefined) storage?.removeItem(keyOf(owner))
    else storage?.setItem(keyOf(owner), String(height))
  } catch {
    /* The choice still holds for this play. */
  }
}
