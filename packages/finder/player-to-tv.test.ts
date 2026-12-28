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
  const opened: string[] = []
  let chrome = true
  const player = playerToTv(link, play, {
    tell: (frame) => void heard.push(frame),
    accepted: () => void remote++,
    guide: () => void guides++,
    chrome(path) {
      opened.push(path)
      return Promise.resolve(chrome)
    },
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
    opened,
    without: () => void (chrome = false),
  }
}

void test('a player hears of the TVs open now, not of the ones from before it', () => {
  const { link, player, wire, heard } = pages()
  player.receive({ do: 'look' })
  assert.deepEqual(wire(), ['open'])
  assert.deepEqual(heard(), [
    { step: 'tvs', open: false, none: false, cast: false },
  ])
  link.receive({ type: 'tvs', tvs: [sala] })
  link.receive({ type: 'tvs', tvs: [sala] })
  assert.deepEqual(heard(), [
    {
      step: 'tvs',
      open: true,
      none: false,
      cast: false,
      choices: [{ route: 'finder', id: sala.id, label: 'TV da sala · Finder' }],
    },
  ])
  link.receive({ type: 'closed' })
  assert.deepEqual(heard(), [
    { step: 'tvs', open: false, none: false, cast: false },
  ])
})

void test('no TV open is told only once the site said so, and leads to the guide (#4027)', () => {
  const { link, player, heard, guides } = pages()
  player.receive({ do: 'look' })
  heard()
  link.receive({ type: 'tvs', tvs: [] })
  assert.deepEqual(heard(), [
    {
      step: 'tvs',
      open: false,
      none: true,
      cast: false,
      choices: [{ route: 'guide', label: 'Finder na sua TV' }],
    },
  ])
  assert.equal(guides(), 0)
  player.receive({ do: 'guide' })
  assert.equal(guides(), 1)
  link.receive({ type: 'tvs', tvs: [sala] })
  assert.deepEqual(heard(), [
    {
      step: 'tvs',
      open: true,
      none: false,
      cast: false,
      choices: [{ route: 'finder', id: sala.id, label: 'TV da sala · Finder' }],
    },
  ])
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

void test('Chromecast is offered with the TVs or their guide, only by a site with a receiver (#4030)', () => {
  const { link, player, heard } = pages()
  player.receive({ do: 'look' })
  heard()
  link.receive({ type: 'tvs', tvs: [], cast: true })
  assert.deepEqual(heard(), [
    {
      step: 'tvs',
      open: false,
      none: true,
      cast: true,
      choices: [
        { route: 'cast', label: 'Chromecast pelo Chrome' },
        { route: 'guide', label: 'Finder na sua TV' },
      ],
    },
  ])
  link.receive({ type: 'tvs', tvs: [sala], cast: true })
  assert.deepEqual(heard(), [
    {
      step: 'tvs',
      open: true,
      none: false,
      cast: true,
      choices: [
        { route: 'finder', id: sala.id, label: 'TV da sala · Finder' },
        { route: 'cast', label: 'Chromecast pelo Chrome' },
      ],
    },
  ])
  link.receive({ type: 'closed' })
  assert.deepEqual(heard(), [
    { step: 'tvs', open: false, none: false, cast: false },
  ])
})

void test('Transmitir opens Chrome at the title, and the player closes once it is there', async () => {
  const { player, heard, opened, remote } = pages()
  player.receive({ do: 'look' })
  heard()
  const title = { film: 'tt9000101', position: 50_000 }
  player.receive({ do: 'cast', title })
  await Promise.resolve()
  assert.deepEqual(opened, ['/transmitir?titulo=tt9000101&ponto=50'])
  assert.deepEqual(heard(), [{ step: 'accepted' }])
  // The remote is the page's, in Chrome.
  assert.equal(remote(), 0)
})

void test('without Chrome the film stays here, and the words say so', async () => {
  const { player, heard, without } = pages()
  without()
  player.receive({ do: 'look' })
  heard()
  player.receive({ do: 'cast', title: { film: 'tt9000101', position: 0 } })
  await Promise.resolve()
  assert.deepEqual(heard(), [
    {
      step: 'refused',
      words: 'Para transmitir, instale ou ative o Chrome neste celular.',
      reason: 'no_chrome',
    },
  ])
})

void test('the player offers each Finder TV by ID and a single Chrome picker, even with identical names', () => {
  const { player, link, heard } = pages()
  player.receive({ do: 'look' })
  heard()
  const second = { ...sala, id: '11223344' }
  link.receive({ type: 'tvs', tvs: [sala, second], cast: true })
  assert.deepEqual(heard(), [
    {
      step: 'tvs',
      open: true,
      none: false,
      cast: true,
      choices: [
        { route: 'finder', id: sala.id, label: 'TV da sala · Finder 1' },
        { route: 'finder', id: second.id, label: 'TV da sala · Finder 2' },
        { route: 'cast', label: 'Chromecast pelo Chrome' },
      ],
    },
  ])
})

void test('another open TV cannot take the place of the one chosen before saving', () => {
  const { link, player, heard, opened } = pages()
  player.receive({ do: 'look' })
  link.receive({ type: 'tvs', tvs: [sala], cast: true })
  link.receive({ type: 'tvs', tvs: [{ ...sala, id: '11223344' }], cast: true })
  heard()
  player.receive({ do: 'start', title, name: 'Maré Baixa', id: sala.id })
  assert.deepEqual(heard(), [
    {
      step: 'refused',
      reason: 'away',
      words: 'A TV não respondeu. Veja se o Finder está aberto nela.',
    },
  ])
  assert.deepEqual(opened, [])
})
