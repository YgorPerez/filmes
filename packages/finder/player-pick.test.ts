import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  PICK_FILE_LIMIT_MS,
  PICK_LIMIT_MS,
  PICK_SILENT_LIMIT_MS,
  choiceAfter,
  pickClock,
  pickTold,
  type OpenedPick,
  type PickStage,
  type PlayerPick,
} from './player-pick.ts'
import { replacesFilm } from './quality-list.ts'

// The examples the site and the app follow (#3914, #3915).
const golden = JSON.parse(
  readFileSync(new URL('./player-pick-golden.json', import.meta.url), 'utf8'),
) as {
  limitMs: number
  fileLimitMs: number
  silentLimitMs: number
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
    languages?: string[]
    openedAudio?: string[]
    playingAudio?: string[]
    openedToFetch?: true
    playingToFetch?: true
    takes: boolean
  }[]
  choice: {
    name: string
    stage: PickStage
    asked: number | null
    before: number | null
    opened?: number
    choice: number | null
  }[]
}

for (const { name, pick, stage, opened, ...told } of golden.told)
  void test('a pick in the player: ' + name, () => {
    const { button = null, ...said } = pickTold(pick, stage, opened)
    assert.deepEqual({ button, ...said }, told)
  })

for (const { name, asked, opened, playing, ...more } of golden.takesOver)
  void test('takes the place of what plays: ' + name, () => {
    const { languages = [], openedAudio, playingAudio, takes } = more
    const { openedToFetch, playingToFetch } = more
    assert.equal(
      replacesFilm(
        { picked: asked ?? undefined, languages },
        {
          resolution: opened ?? undefined,
          audio: openedAudio,
          toFetch: openedToFetch,
        },
        {
          resolution: playing ?? undefined,
          audio: playingAudio,
          toFetch: playingToFetch,
        },
      ),
      takes,
    )
  })

for (const { name, stage, asked, before, opened, choice } of golden.choice)
  void test('the quality of the title: ' + name, () => {
    assert.equal(choiceAfter(stage, asked, before, opened), choice)
  })

void test('a pick has as long on the site as in the app', () => {
  assert.equal(PICK_LIMIT_MS, golden.limitMs)
  assert.equal(PICK_FILE_LIMIT_MS, golden.fileLimitMs)
  assert.equal(PICK_SILENT_LIMIT_MS, golden.silentLimitMs)
})

void test('a pick whose minute went by asleep still ends, once, and not after its end', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let now = 0
  t.mock.method(Date, 'now', () => now)
  let ended = 0
  const clock = pickClock(PICK_LIMIT_MS, () => ended++)
  const left = pickClock(PICK_LIMIT_MS, () => assert.fail('she left this one'))
  // A look is read before what was due.
  now += 3 * 60 * 60_000
  clock.hold()
  clock.go()
  t.mock.timers.tick(0)
  assert.equal(ended, 1)
  clock.hold()
  clock.go()
  left.hold()
  left.end()
  left.go()
  t.mock.timers.tick(PICK_LIMIT_MS)
  assert.equal(ended, 1)
})
