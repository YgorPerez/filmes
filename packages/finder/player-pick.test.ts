import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  pickTold,
  takesOver,
  type OpenedPick,
  type PickStage,
  type PlayerPick,
} from './player-pick.ts'

// The examples the site and the app follow (#3914, #3915).
const golden = JSON.parse(
  readFileSync(new URL('./player-pick-golden.json', import.meta.url), 'utf8'),
) as {
  told: {
    name: string
    pick: PlayerPick
    stage: PickStage
    opened?: OpenedPick
    button: string | null
    changing: boolean
    notice: string
  }[]
  takesOver: {
    name: string
    asked: number | null
    opened: number | null
    playing: number | null
    takes: boolean
  }[]
}

for (const { name, pick, stage, opened, ...told } of golden.told)
  void test('a pick in the player: ' + name, () => {
    const { button = null, ...said } = pickTold(pick, stage, opened)
    assert.deepEqual({ button, ...said }, told)
  })

for (const { name, asked, opened, playing, takes } of golden.takesOver)
  void test('takes the place of what plays: ' + name, () => {
    assert.equal(
      takesOver(asked ?? undefined, opened ?? undefined, playing ?? undefined),
      takes,
    )
  })
