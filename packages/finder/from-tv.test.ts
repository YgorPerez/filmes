import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tellHere, watchHere } from './from-tv.ts'
import type { Playback } from './live.ts'
import { remoteLink } from './remote-link.ts'

const sala = { id: 'aabbccdd', name: 'TV da sala' }
const film: Playback = {
  type: 'state',
  film: 'tt9000102',
  nonce: 'a',
  playing: true,
  position: 754_000,
  duration: 5_400_000,
  mine: true,
}
const episode = { episodeId: 'tt9050733', season: 2, episode: 1 }

void test('the title comes with its place, and asks only when she is not watching there', () => {
  assert.deepEqual(watchHere(film, ['here']), {
    title: { film: 'tt9000102', position: 754_000 },
    asks: false,
  })
  assert.deepEqual(
    watchHere({ ...film, film: 'tt9050703', ...episode, mine: false }, [
      'here',
    ]),
    {
      title: { film: 'tt9050703', ...episode, position: 754_000 },
      asks: true,
    },
  )
})

void test('an older TV, one that does not play and a countdown offer nothing', () => {
  assert.equal(watchHere(film, ['place', 'options']), undefined)
  assert.equal(watchHere(film), undefined)
  assert.equal(watchHere(undefined, ['here']), undefined)
  assert.equal(watchHere({ ...film, countdown: true }, ['here']), undefined)
})

function controlling() {
  const sent: object[] = []
  const link = remoteLink(
    {
      open: () => undefined,
      send: (message) => void sent.push(message),
      close: () => undefined,
    },
    () => () => undefined,
  )
  link.follow({ household: 'casa-do-bruno', person: 'iara' })
  const connect = () =>
    link.receive({
      type: 'connected',
      tv: sala.id,
      name: sala.name,
      accepts: ['here'],
    })
  connect()
  return { link, connect, sent: () => sent.splice(0) }
}
const title = { film: 'tt9000102', position: 754_000 }
const here = { type: 'here', film: 'tt9000102' }

void test('the TV hears it once, and this device goes on when the TV let go', () => {
  const { link, sent } = controlling()
  let over = 0
  tellHere(link, title, () => (over += 1))
  link.receive(film)
  assert.deepEqual(sent(), [here])
  assert.equal(over, 0)
  link.receive({ type: 'here' })
  link.receive({ type: 'idle' })
  assert.equal(over, 1)
  // The answer to the last title is not one to the next.
  tellHere(link, title, () => (over += 1))
  assert.deepEqual(sent(), [here])
  assert.equal(over, 1)
})

void test('a connection that falls says it again once the TV is back', () => {
  const { link, connect, sent } = controlling()
  let over = 0
  const stop = tellHere(link, title, () => (over += 1))
  sent()
  link.receive({ type: 'closed' })
  link.receive({ type: 'tvs', tvs: [sala] })
  assert.deepEqual(sent(), [{ type: 'control', id: sala.id }])
  connect()
  assert.deepEqual(sent(), [here])
  stop()
  link.receive({ type: 'here' })
  assert.equal(over, 0)
})
