import { accountOf } from './anilist-undo-account.ts'
import { undoneTwiceAndCut } from './undo-twice.ts'

undoneTwiceAndCut('anilist', accountOf, true)
