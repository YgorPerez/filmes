// Every kind of user data "Baixar meus dados" takes (#605), in the order
// the ZIP lists them. A new kind is a file in this folder, added here.

import { episodes } from './episodes.ts'
import { favorites } from './favorites.ts'
import { HOUSEHOLD_KINDS } from './households.ts'
import { imports } from './imports.ts'
import type { MyDataKind } from './kind.ts'
import { people } from './people.ts'
import { programs } from './programs.ts'
import { push } from './push.ts'
import { sessions } from './sessions.ts'
import { SOCIAL_KINDS } from './social.ts'
import { stremio } from './stremio.ts'

export const MY_DATA_KINDS: readonly MyDataKind[] = [
  people,
  imports,
  programs,
  episodes,
  favorites,
  push,
  stremio,
  sessions,
  ...HOUSEHOLD_KINDS,
  ...SOCIAL_KINDS,
]
