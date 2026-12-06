// `15_diario`: every Diário entry (#592), with its Fato. After the Pessoas,
// whose sync never touches a Diário Fato.

import { loadDiary } from '../../social/diary-database.ts'
import type { Step } from './Step.ts'

export const diary: Step = {
  name: '15_diario',
  load: loadDiary,
}
