// Every kind of user data "Baixar meus dados" takes (#605), in the order
// the ZIP lists them. A new kind is a file in this folder, added here.

import { imports } from './imports.ts'
import type { MyDataKind } from './kind.ts'
import { people } from './people.ts'
import { programs } from './programs.ts'
import { sessions } from './sessions.ts'
import { SOCIAL_KINDS } from './social.ts'

export const MY_DATA_KINDS: readonly MyDataKind[] = [
  people,
  imports,
  programs,
  sessions,
  ...SOCIAL_KINDS,
]
