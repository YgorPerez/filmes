// The Galeria's editorial shelves (#658): each a label and the filters it
// opens the Galeria with. The Galeria's row (`gallery-shelves.tsx`) and
// Explorar's landing (#992) list them.

import type { GallerySearch } from '#/content/gallery-search'

/** The shelves, in the row's order; the top rated's label says its size
 * (`top`). Explorar's landing lists them too (#992). */
export const shelvesOf = (top: string) =>
  [
    { label: 'Palma de Ouro', search: { premio: 'Q179808' } },
    { label: 'Criterion', search: { curadoria: 'Q1204187' } },
    { label: 'Oscar de melhor filme', search: { premio: 'Q102427' } },
    { label: top, search: { maior_nota: 'sim', ordem: 'nota' } },
  ] as const satisfies ReadonlyArray<{
    label: string
    search: GallerySearch
  }>
