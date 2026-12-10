// A Pessoa's colour, by her slug and not by her place in a list or by who
// else is in it (#1224, #1371, map #1209): the couple sees the same colours
// on both phones, in the Cartaz, the Casa and Comparar.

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

/** A Pessoa's colour, 1 to `PERSON_COLORS`, by her slug alone, so she has
 * the same one in every group that holds her: the Sessão, the Casa,
 * Comparar (#1371, map #1209). Two of a group may share a colour; the
 * initial beside it tells them apart (PRODUCT.md). */
const personColor = (slug: string): number => (hashOf(slug) % PERSON_COLORS) + 1

/** Each slug's colour by `personColor`, whatever the list given. */
export const personColors = (
  slugs: ReadonlyArray<string>,
): ReadonlyMap<string, number> =>
  new Map(slugs.map((slug) => [slug, personColor(slug)]))
