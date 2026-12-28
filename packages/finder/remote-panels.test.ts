import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  liveController,
  TV_ACCEPTS,
  type Playback,
  type TvAccepts,
} from './live.ts'
import {
  aimedWords,
  openPanel,
  panelButtons,
  panelHold,
  rowWords,
  type PanelFrame,
} from './remote-panels.ts'

const playing: Playback = {
  type: 'state',
  film: 'tt9000102',
  generation: 1,
  nonce: 'a',
  playing: true,
  position: 2000,
  duration: 60000,
  audio: [1, 2],
  audioNames: ['Inglês', 'Português'],
  sources: [1],
}
const buttons = (state: Playback, accepts?: TvAccepts[]) => {
  const { ask, lists } = panelButtons(
    state,
    liveController(() => {}),
    accepts,
  )
  return { ask, lists: lists.map(({ label }) => label) }
}

void test('the TV says the names this side knows, and has each panel it asks for', () => {
  const golden = JSON.parse(
    readFileSync(new URL('tv-accepts-golden.json', import.meta.url), 'utf8'),
  ) as unknown
  const { ask } = buttons({ ...playing, episodeId: 'tt9000103' }, [
    ...TV_ACCEPTS,
  ])
  assert.deepEqual(golden, {
    accepts: TV_ACCEPTS,
    panels: ask.map(({ name }) => name),
  })
})

void test('the buttons are the panels the TV says it has, and an older TV keeps its lists', () => {
  assert.deepEqual(
    buttons(playing, ['place', 'voice', 'subtitles', 'quality']),
    {
      ask: [
        { name: 'voice', label: 'Voz' },
        { name: 'subtitles', label: 'Legenda' },
        { name: 'quality', label: 'Qualidade' },
      ],
      lists: [],
    },
  )
  // Only a TV that can be updated is told to be (#4026).
  const note = (accepts: TvAccepts[]) =>
    panelButtons(
      playing,
      liveController(() => {}),
      accepts,
    ).note
  assert.match(note(['place']) ?? '', /^Atualize o Finder na TV/)
  assert.equal(note(['place', 'lists']), undefined)
  // Episódios is of a series.
  const names = (state: Playback) =>
    buttons(state, ['episodes', 'details', 'options']).ask.map(
      ({ name }) => name,
    )
  assert.deepEqual(names(playing), ['details', 'options'])
  assert.deepEqual(names({ ...playing, episodeId: 'tt9000103' }), [
    'episodes',
    'details',
    'options',
  ])
  const older = { ask: [], lists: ['Voz', 'Fonte'] }
  assert.deepEqual(buttons(playing), older)
  assert.deepEqual(buttons(playing, ['place']), older)
  assert.deepEqual(buttons({ ...playing, countdown: true }, ['voice']), {
    ask: [],
    lists: [],
  })
})

const frame = (sample: number, more: object = {}): PanelFrame => ({
  type: 'panel',
  name: 'subtitles',
  sample,
  title: 'Legenda',
  sections: [],
  ...more,
})

void test('an open panel waits for the TV, follows it, and closes when the TV says so', () => {
  const old = frame(1)
  // What the TV said before she opened it is not shown again.
  const opened = { name: 'subtitles', before: old } as const
  assert.deepEqual(openPanel(opened, old), { waiting: true })
  assert.deepEqual(openPanel(opened, frame(2, { name: 'voice' })), {
    waiting: true,
  })
  const now = frame(2)
  assert.deepEqual(openPanel(opened, now), { waiting: false, panel: now })
  assert.equal(
    openPanel(opened, { type: 'panel', name: 'subtitles', closed: true }),
    undefined,
  )
  assert.equal(openPanel(undefined, now), undefined)
})

function button() {
  const steps: number[] = []
  let every: (() => void) | undefined
  let now = 0
  const step = (by: number) => void steps.push(by)
  const hold = panelHold(
    (run) => {
      every = run
      return () => (every = undefined)
    },
    () => now,
  )
  return {
    down: (by: 1 | -1) => hold.down(step, by),
    up: hold.up,
    press: (by: 1 | -1) => hold.press(step, by),
    said: () => steps.splice(0),
    tick: () => every?.(),
    later: (ms: number) => void (now += ms),
  }
}

void test('a press is one step, and a held one a second of delay in each second', () => {
  const { down, up, press, said, tick, later } = button()
  down(-1)
  up()
  press(-1)
  assert.deepEqual(said(), [-1])
  down(1)
  tick()
  tick()
  up()
  // The press that ends the hold adds nothing.
  press(1)
  tick()
  assert.deepEqual(said(), [5, 5])
  // The keyboard and the screen reader press with no touch.
  later(1000)
  press(1)
  assert.deepEqual(said(), [1])
})

void test('a slider says the value she aims at in the words of the TV', () => {
  assert.equal(aimedWords({ value: 8, said: '8%' }, 42), '42%')
  assert.equal(aimedWords({ value: 100, said: 'Som em 100%' }, 0), 'Som em 0%')
  assert.equal(aimedWords({ value: 875, said: '87,5%', parts: 10 }, 900), '90%')
})

void test('a row is said as the TV says it', () => {
  assert.equal(
    rowWords({
      row: 1,
      label: 'Português 1',
      spoken: 'Português do Brasil 1',
      note: 'mesmo lançamento',
    }),
    'Português do Brasil 1, mesmo lançamento',
  )
  // The words of a line that opens a page have its note already.
  assert.equal(
    rowWords({
      row: 2,
      label: 'Aparência',
      note: 'Padrão',
      spoken: 'Aparência, Padrão',
      opens: true,
    }),
    'Aparência, Padrão, abre outra página',
  )
})
