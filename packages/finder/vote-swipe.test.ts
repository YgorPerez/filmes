import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  behindScale,
  draggedCard,
  exitBy,
  faceScale,
  letGo,
  swipeOf,
} from './vote-swipe.ts'

const NOWHERE = { side: undefined, near: 0, answers: false }

void test('a drag goes to the side the finger moved most toward', () => {
  assert.equal(swipeOf(60, 20).side, 'right')
  assert.equal(swipeOf(-60, 20).side, 'left')
  assert.equal(swipeOf(20, -60).side, 'up')
  assert.equal(swipeOf(20, 60).side, 'down')
  // The four sides, never a fifth: a true diagonal is up or down.
  assert.equal(swipeOf(60, 60).side, 'down')
  assert.equal(swipeOf(60, -60).side, 'up')
})

void test('a finger that only trembles goes nowhere', () => {
  assert.deepEqual(swipeOf(0, 0), NOWHERE)
  assert.equal(swipeOf(8, 0).side, undefined)
  assert.equal(swipeOf(9, 0).side, 'right')
})

void test('a drag answers from 48 points, and its colour is whole at 96', () => {
  assert.equal(swipeOf(47, 0).answers, false)
  assert.equal(swipeOf(48, 0).answers, true)
  assert.equal(swipeOf(0, -48).answers, true)
  // Along one side only: 40 each way is no answer.
  assert.equal(swipeOf(40, 40).answers, false)
  assert.equal(swipeOf(48, 0).near, 0.5)
  assert.equal(swipeOf(96, 0).near, 1)
  assert.equal(swipeOf(0, 400).near, 1)
})

void test('letting go past the line answers, and halfway asks for more', () => {
  assert.deepEqual(letGo(60, 0, false), { side: 'right', short: false })
  assert.deepEqual(letGo(0, 60, false), { side: 'down', short: false })
  assert.deepEqual(letGo(30, 0, false), { side: undefined, short: true })
  assert.deepEqual(letGo(0, 0, false), { side: undefined, short: true })
})

void test('a drag the phone took away answers nothing, however far it went', () => {
  assert.deepEqual(letGo(200, 0, true), { side: undefined, short: false })
})

void test('the card is where the finger took it, and leans the way it goes', () => {
  assert.deepEqual(draggedCard(0, 0, false), { x: 0, y: 0, tilt: 0 })
  assert.deepEqual(draggedCard(60, -20, false), { x: 60, y: -20, tilt: 2 })
  assert.deepEqual(draggedCard(-60, 0, false), { x: -60, y: 0, tilt: -2 })
})

void test('a card leaves the screen by its side', () => {
  assert.deepEqual(exitBy('right'), { axis: 'x', to: 720 })
  assert.deepEqual(exitBy('left'), { axis: 'x', to: -720 })
  assert.deepEqual(exitBy('up'), { axis: 'y', to: -720 })
  assert.deepEqual(exitBy('down'), { axis: 'y', to: 720 })
})

void test('the next card and the button grow as the card nears its end', () => {
  assert.equal(behindScale(0, false), 0.94)
  assert.equal(behindScale(1, false), 1)
  assert.equal(faceScale(0, false), 1)
  assert.equal(faceScale(1, false), 1.18)
})

void test('who asked for less motion sees only what the finger moves', () => {
  assert.deepEqual(draggedCard(60, -20, true), { x: 60, y: -20, tilt: 0 })
  assert.equal(behindScale(0, true), behindScale(1, true))
  assert.equal(faceScale(0, true), faceScale(1, true))
})
