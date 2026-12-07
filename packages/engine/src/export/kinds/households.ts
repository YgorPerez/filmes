// The Casas she is a member of (#485) and their Coleções (#656), filed by
// the Casa, not by her. The restore leaves them out: a Casa is shared with
// its other members (#928). The offers each Casa last saw
// (`household-offers/`) are the TMDB's, a cache of the Chegou check, and
// stay out of the ZIP.

import type { Mine, MyDataKind } from './kind.ts'

const byHousehold =
  (prefix: string, extension: string) =>
  (path: string, mine: Mine): boolean =>
    path.startsWith(`${prefix}/`) &&
    path.endsWith(extension) &&
    mine.households.has(path.slice(prefix.length + 1, -extension.length))

export const HOUSEHOLD_KINDS: readonly MyDataKind[] = [
  {
    kind: 'households',
    prefix: 'households',
    about:
      'households/: as Casas de que você é membro, com os membros, os Padrões, os Serviços, a Lista e onde pararam nas séries.',
    owns: byHousehold('households', '.md'),
  },
  {
    kind: 'household-collections',
    prefix: 'household-collections',
    about:
      'household-collections/: a Coleção de cada Casa sua, os filmes que ela tem em disco ou em arquivo.',
    owns: byHousehold('household-collections', '.json'),
  },
]
