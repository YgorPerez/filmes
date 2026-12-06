// `episodios_vistos`: every Pessoa's episode history (#513), after the
// imports and the Sessions, whose Notas of a show a derived Nota yields to.

import { loadEpisodes } from '../../episodes/facts.ts'
import type { Step } from './Step.ts'

export const episodes: Step = {
  name: 'episodios_vistos',
  load: loadEpisodes,
}
