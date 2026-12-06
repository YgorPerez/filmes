// Seguir (#597): every `follows/<slug>.md` of filmes-dados into `follows`.

import { loadFollows } from '../../social/follows.ts'
import type { Step } from './Step.ts'

export const follows: Step = {
  name: '11_follows',
  load: loadFollows,
}
