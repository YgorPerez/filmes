import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  detailsPanel,
  type DetailsFilm,
  type NowPlaying,
} from './details-panel.ts'

// The examples the Android port reads too (#3761): one Detalhes for both
// players.
const { cases } = JSON.parse(
  readFileSync(new URL('./details-panel-golden.json', import.meta.url), 'utf8'),
) as {
  cases: {
    name: string
    film?: DetailsFilm
    playing?: NowPlaying
    sections: object[]
  }[]
}

/** Without the keys that hold nothing, as the table is written. */
const plain = (value: object) => JSON.parse(JSON.stringify(value)) as object

for (const { name, film, playing, sections } of cases)
  void test('Detalhes: ' + name, () => {
    assert.deepEqual(plain(detailsPanel({ film, playing })), sections)
  })
