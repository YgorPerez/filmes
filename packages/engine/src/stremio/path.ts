// Where a Pessoa's Stremio add-on lives in filmes-dados (#698), apart from
// `stremio.ts` so taking a Pessoa out can remove it without importing it.

export const STREMIO_FOLDER = 'stremio/'

/** Her add-on token's hash and her marks. */
export const stremioPath = (slug: string) => `${STREMIO_FOLDER}${slug}.json`
