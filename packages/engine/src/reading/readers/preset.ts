// Programa: a name of `presets.toml` ("Encontro", "noite com as crianças")
// is its Climas and Restrições, the same as its chip on Nova Sessão (#402);
// so is a name of the Dono's own Programas (#634), which only she sees.
// A longer name wins over the words in it: "noite com as crianças" is the
// Programa, not only the child.

import { Effect } from 'effect'
import { presets } from '../../recommendation/programs.ts'
import { longestOf, scan, type Reader } from '../reader.ts'
import { phraseOf, type Phrase } from '../words.ts'

/** How a Programa reads on the page. */
const presetLabel = (name: string) => `Programa: ${name}`

export const presetReader: Reader = {
  field: 'preset',
  open: false,
  read: (words, _file, context) =>
    Effect.gen(function* () {
      const listed = yield* presets({ viewer: context.owner?.slug ?? null })
      const table = listed.map(
        (preset) =>
          [phraseOf(preset.name), preset] as readonly [Phrase, typeof preset],
      )
      return scan(words, (i) => {
        const best = longestOf(words, i, table)
        return (
          best && {
            start: i,
            end: i + best.length,
            found: {
              request: best.value.fields,
              label: presetLabel(best.value.name),
            },
          }
        )
      })
    }),
}
