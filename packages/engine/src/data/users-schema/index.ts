// users.sqlite's migrations, in order (#465), as `auth-database.ts`: the
// version of each is its position, and its checksum is kept, so an applied
// one that changes is refused. Append a file here; never edit an applied
// one. TypeScript, not `.sql`: the app's bundle carries no `.sql` files.

import { documents } from './01_documents.ts'
import { accounts } from './02_accounts.ts'
import { keptBeforeSignUp } from './03_kept_before_sign_up.ts'
import { claimLinks } from './04_claim_links.ts'
import { erasures } from './05_erasures.ts'

export const USERS_MIGRATIONS: readonly string[] = [
  documents,
  accounts,
  keptBeforeSignUp,
  claimLinks,
  erasures,
]
