import assert from 'node:assert/strict'
import { test } from 'node:test'
import { playerToTv } from './player-to-tv.ts'
import { remoteLink } from './remote-link.ts'
import { watchOnTv } from './watch-on-tv.ts'

const sala = { id: 'aabbccdd', name: 'TV da sala' }
const title = { film: 'tt9000102', position: 754_000 }

/** The pages under a player, with the connection the app paused. */
function pages() {
  const wire: string[] = []
  const heard: object[] = []
  const link = remoteLink(
    {
      open: () => void wire.push('open'),
      send: () => undefined,
      close: () => void wire.push('close'),
    },
    () => () => undefined,
  )
  const play = watchOnTv(link, { ask: () => assert.fail(), say: assert.fail })
  link.follow({ household: 'casa-do-bruno', person: 'iara' })
  link.receive({ type: 'tvs', tvs: [sala] })
  link.pause()
  let remote = 0
  let guides = 0
  const player = playerToTv(link, play, {
    tell: (frame) => void heard.push(frame),
    accepted: () => void remote++,
    guide: () => void guides++,
    hidden: () => true,
  })
  wire.splice(0)
  return {
    link,
    player,
    wire: () => wire.splice(0),
    heard: () => heard.splice(0),
    remote: () => remote,
    guides: () => guides,
  }
}

void test('a player hears of the TVs open now, not of the ones from before it', () => {
  const { link, player, wire, heard } = pages()
  player.receive({ do: 'look' })
  assert.deepEqual(wire(), ['open'])
  assert.deepEqual(heard(), [{ step: 'tvs', open: false, none: false }])
  link.receive({ type: 'tvs', tvs: [sala] })
  link.receive({ type: 'tvs', tvs: [sala] })
  assert.deepEqual(heard(), [{ step: 'tvs', open: true, none: false }])
  link.receive({ type: 'closed' })
  assert.deepEqual(heard(), [{ step: 'tvs', open: false, none: false }])
})

void test('no TV open is told only once the site said so, and leads to the guide (#4027)', () => {
  const { link, player, heard, guides } = pages()
  player.receive({ do: 'look' })
  heard()
  link.receive({ type: 'tvs', tvs: [] })
  assert.deepEqual(heard(), [{ step: 'tvs', open: false, none: true }])
  assert.equal(guides(), 0)
  player.receive({ do: 'guide' })
  assert.equal(guides(), 1)
  link.receive({ type: 'tvs', tvs: [sala] })
  assert.deepEqual(heard(), [{ step: 'tvs', open: true, none: false }])
})

void test('the remote opens when the TV accepted, and stays connected', () => {
  const { link, player, wire, heard, remote } = pages()
  player.receive({ do: 'look' })
  link.receive({ type: 'tvs', tvs: [sala] })
  player.receive({ do: 'start', title, name: 'Maré Baixa' })
  link.receive({
    type: 'connected',
    tv: sala.id,
    name: sala.name,
    accepts: ['place'],
  })
  link.receive({ type: 'idle' })
  assert.equal(remote(), 0)
  heard()
  wire()
  link.receive({ type: 'title', answer: 'opening' })
  assert.deepEqual(heard(), [{ step: 'accepted' }])
  assert.equal(remote(), 1)
  player.receive({ do: 'closed' })
  assert.deepEqual(wire(), [])
  assert.equal(link.state().tv?.id, sala.id)
})

void test('a player closed with no TV leaves none connected under it', () => {
  const { link, player, wire, heard } = pages()
  player.receive({ do: 'look' })
  link.receive({ type: 'tvs', tvs: [sala] })
  wire()
  heard()
  player.receive({ do: 'closed' })
  assert.deepEqual(wire(), ['close'])
  link.receive({ type: 'tvs', tvs: [] })
  assert.deepEqual(heard(), [])
})

void test('the TV hears of the picture here, and the player that it let go', () => {
  const { link, player, wire, heard } = pages()
  const connected = () =>
    link.receive({ type: 'connected', tv: sala.id, name: sala.name })
  link.control(sala.id)
  connected()
  player.receive({ do: 'here', title })
  assert.deepEqual(heard(), [])
  link.receive({ type: 'here' })
  assert.deepEqual(heard(), [{ step: 'letGo' }])
  // One that closed before the answer waits for none.
  player.receive({ do: 'here', title })
  player.receive({ do: 'closed' })
  link.receive({ type: 'here' })
  assert.deepEqual(heard(), [])
  // The phone still controls the TV.
  assert.equal(link.state().tv?.id, sala.id)
  wire()
})
