// A Pessoa's colour (DESIGN.md, The One Color Per Person Rule), by her
// slug and not by her place in a list (#1224, map #1209): the couple sees
// the same colours on both phones, in the Cartaz, the Casa and Comparar.

/** How many person colours the design has (`--color-person-1` to 6). */
const PERSON_COLORS = 6

/** FNV-1a over the slug: small, stable and the same in every runtime. */
const hashOf = (slug: string): number => {
  let hash = 0x811c9dc5
  for (const char of slug) {
    hash ^= char.codePointAt(0) ?? 0
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash
}

/** Each slug's colour, 1 to `PERSON_COLORS`, whatever the order given.
 * A slug takes the colour of its hash; when two of the group share one,
 * the one first by slug keeps it and the other takes the next free one,
 * so no two of up to six share a colour. */
export const personColors = (
  slugs: ReadonlyArray<string>,
): ReadonlyMap<string, number> => {
  const colors = new Map<string, number>()
  const taken = new Set<number>()
  for (const slug of [...new Set(slugs)].toSorted()) {
    const start = hashOf(slug) % PERSON_COLORS
    let color = start
    for (let step = 0; step < PERSON_COLORS && taken.has(color); step++)
      color = (start + step + 1) % PERSON_COLORS
    taken.add(color)
    colors.set(slug, color + 1)
  }
  return colors
}
