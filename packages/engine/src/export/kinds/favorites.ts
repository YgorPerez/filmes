import { byPerson, type MyDataKind } from './kind.ts'

const PREFIX = 'favorites'

/** Her Favoritos (#660), which the restore brings back (#928). */
export const favorites: MyDataKind = {
  kind: 'favorites',
  prefix: PREFIX,
  about: 'favorites/: os Favoritos de cada Pessoa sua, na ordem dela.',
  owns: byPerson(PREFIX),
}
