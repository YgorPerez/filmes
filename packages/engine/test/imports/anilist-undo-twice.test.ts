import { accountOf } from './anilist-undo-account.ts'
import { undoneTwice } from './undo-twice.ts'

undoneTwice('anilist', accountOf)
