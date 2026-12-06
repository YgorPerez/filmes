// Curtidas e Comentários públicos (#601): every `hearts/<slug>.md` into
// `hearts` and every comment under `comments/` into `public_comments`.

import { loadHeartsComments } from '../../social/reactions-tables.ts'
import type { Step } from './Step.ts'

export const heartsComments: Step = {
  name: '71_hearts_comments',
  load: loadHeartsComments,
}
