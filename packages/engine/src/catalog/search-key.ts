// The text a name is matched by in the Catálogo search (`search.ts`), apart
// so the SQL function `search_key` (`sqlite/functions.ts`) can use it too.

import { casefold } from '../compat/text.ts'

/** NFKD without the marks, casefolded, each run of anything but letters and
 * digits one space, trimmed: "Almodóvar" and "almodovar" are the same,
 * "Occupe-toi d'Amélie" is "occupe toi d amelie". */
export const searchKey = (name: string): string =>
  casefold(name.normalize('NFKD').replace(/\p{M}/gu, ''))
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/** Where `query` is in the key: whole, at the start, at a word, anywhere
 * (as `searchCatalog`'s rank); null when it is not. */
export const rankOf = (key: string, query: string): number | null =>
  key === query
    ? 0
    : key.startsWith(query)
      ? 1
      : ` ${key}`.includes(` ${query}`)
        ? 2
        : key.includes(query)
          ? 3
          : null
