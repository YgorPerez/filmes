import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  PICK_FILE_LIMIT_MS,
  PICK_LIMIT_MS,
  choiceAfter,
  pickTold,
  type OpenedPick,
  type PickStage,
  type PlayerPick,
} from './player-pick.ts'
import { overFilm } from './quality-list.ts'

// The examples the site and the app follow (#3914, #3915).
const golden = JSON.parse(
  readFileSync(new URL('./player-pick-golden.json', import.meta.url), 'utf8'),
) as {
  limitMs: number
  fileLimitMs: number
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
    /** It does not, but what comes after it may. */
    higher?: boolean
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
    const { languages = [], openedAudio, playingAudio, takes, higher } = more
    const { openedToFetch, playingToFetch } = more
    assert.equal(
      overFilm(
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
      takes ? 'takes' : higher ? 'higher' : 'stays',
    )
  })

for (const { name, stage, asked, before, opened, choice } of golden.choice)
  void test('the quality of the title: ' + name, () => {
    assert.equal(choiceAfter(stage, asked, before, opened), choice)
  })

void test('a pick has as long on the site as in the app', () => {
  assert.equal(PICK_LIMIT_MS, golden.limitMs)
  assert.equal(PICK_FILE_LIMIT_MS, golden.fileLimitMs)
})
