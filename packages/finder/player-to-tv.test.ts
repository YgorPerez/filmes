import assert from 'node:assert/strict'
import { test } from 'node:test'
import { playerToTv } from './player-to-tv.ts'
import { tvOpener } from './open-tv.ts'
import { remoteLink } from './remote-link.ts'
import { watchOnTv } from './watch-on-tv.ts'

const sala = { id: 'aabbccdd', name: 'TV da sala' }
const title = { film: 'tt9000102', position: 754_000 }

/** The pages under a player, with the connection the app paused. */
function pages() {
  const wire: string[] = []
  const heard: object[] = []
  const sent: object[] = []
  const native: object[] = []
  const link = remoteLink(
    {
      open: () => void wire.push('open'),
      send: (frame) => void sent.push(frame),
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
  const opener = tvOpener(
    link,
    (action, body) => void native.push({ action, ...body }),
  )
  const player = playerToTv(link, play, opener, {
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
    opener,
    sent: () => sent.splice(0),
    native: () => native.splice(0),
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

// An Android TV with Finder closed (#4924).

const TCL = { service: 'Smart TV Pro', near: '0123456789abcdef' }
const closedTitle = { film: 'tt9000102', position: 754_000 }
type Pages = ReturnType<typeof pages>

/** The list of Ver na TV on the screen, with what the search found. */
function searched(
  given: Pages,
  near: Parameters<Pages['opener']['receive']>[0] & { type: 'nearby' },
  site: { tvs?: (typeof sala & { near?: string[] })[]; cast?: boolean } = {},
) {
  given.player.receive({ do: 'look' })
  given.link.receive({ type: 'tvs', tvs: site.tvs ?? [], cast: site.cast })
  given.player.receive({ do: 'search' })
  given.opener.receive(near)
  return given
    .heard()
    .flatMap((frame) => ('choices' in frame ? [frame] : []))
    .at(-1) as { choices: { label: string }[]; note: string }
}
const near = (...tvs: object[]) => ({
  type: 'nearby' as const,
  tvs: [],
  near: tvs as (typeof TCL)[],
})

void test('the network is searched only while the list is on the screen', () => {
  const given = pages()
  given.player.receive({ do: 'look' })
  given.link.receive({ type: 'tvs', tvs: [] })
  assert.deepEqual(given.native(), [])
  const { choices, note } = searched(given, near(TCL), { cast: true })
  assert.deepEqual(given.native(), [{ action: 'search' }])
  assert.deepEqual(
    choices.map(({ label }) => label),
    [
      'Smart TV Pro · abrir o Finder',
      'Chromecast pelo Chrome',
      'Finder na sua TV',
    ],
  )
  assert.match(note, /Procurando/)
  given.player.receive({ do: 'searched' })
  assert.deepEqual(given.native(), [{ action: 'cancel' }])
})

void test('a phone that cannot search says why', () => {
  for (const [trouble, words] of [
    ['denied', /ajustes do app/],
    ['no-wifi', /Sem Wi-Fi/],
  ] as const) {
    const { note } = searched(pages(), { ...near(), trouble })
    assert.match(note, words)
  }
})

void test('a TV with Finder open shows once: by the tie of its code, or by its place on the network', () => {
  const labels = (tv: typeof sala & { near?: string[] }, found: object) =>
    searched(pages(), near(found), { tvs: [tv] }).choices.map(
      ({ label }) => label,
    )
  const open = 'TV da sala · Finder'
  assert.deepEqual(labels(sala, { ...TCL, tv: sala.id }), [open])
  assert.deepEqual(labels({ ...sala, near: [TCL.near] }, TCL), [open])
  // The same name says nothing.
  assert.deepEqual(labels(sala, { ...TCL, service: sala.name }), [
    open,
    'TV da sala · abrir o Finder',
  ])
})

/** The first time on this TV, up to Finder open on it. */
function opening(given: Pages, tv?: string) {
  searched(given, near({ ...TCL, ...(tv && { tv, name: sala.name }) }), {
    cast: true,
  })
  given.sent()
  given.native()
  given.player.receive({
    do: 'start',
    service: TCL.service,
    title: closedTitle,
    name: 'Maré Baixa',
  })
}
const steps = (given: Pages) =>
  given.heard().filter((frame) => !('open' in frame)) as {
    step: string
    words?: string
    text?: string
    wrong?: boolean
    reason?: string
    answers?: string[]
  }[]

void test('the first time asks for the code on the TV once, opens Finder and sends the film', () => {
  const given = pages()
  opening(given)
  const setup = 'new:Smart TV Pro'
  assert.deepEqual(given.native(), [
    { action: 'pair', tv: setup, name: 'Smart TV Pro', service: TCL.service },
  ])
  assert.equal(steps(given)[0]!.step, 'wait')
  given.opener.receive({ type: 'setup', step: 'code' })
  assert.deepEqual(
    steps(given).map(({ step, wrong }) => [step, wrong]),
    [['code', false]],
  )
  given.player.receive({ do: 'code', code: 'nope' })
  assert.equal(steps(given).at(-1)!.wrong, true)
  assert.deepEqual(given.native(), [])
  given.player.receive({ do: 'code', code: 'a1b2c3' })
  assert.deepEqual(given.native(), [{ action: 'code', code: 'A1B2C3' }])
  assert.deepEqual(given.sent(), [])
  given.opener.receive({ type: 'setup', step: 'done' })
  assert.deepEqual(given.sent(), [{ type: 'call' }])
  given.link.receive({ type: 'call', code: 'uma-vez', expiresIn: 60 })
  assert.deepEqual(given.native(), [
    { action: 'launch', tv: setup, code: 'uma-vez' },
  ])
  assert.match(steps(given).at(-1)!.words!, /Abrindo o Finder/)
  given.link.receive({ type: 'called', tv: sala.id, name: sala.name })
  given.link.receive({
    type: 'connected',
    tv: sala.id,
    name: sala.name,
    accepts: ['place', 'replace', 'wait'],
  })
  assert.deepEqual(given.native(), [
    { action: 'tie', from: setup, tv: sala.id, name: sala.name },
  ])
  // Nothing goes before the TV says what it has.
  assert.deepEqual(given.sent(), [])
  given.link.receive({ type: 'idle' })
  assert.deepEqual(given.sent(), [
    { type: 'title', wait: true, ...closedTitle },
  ])
  steps(given)
  given.link.receive({ type: 'title', answer: 'waiting' })
  assert.deepEqual(steps(given), [
    {
      step: 'wait',
      words: 'Na TV, escolha quem vai assistir. O título começa em seguida.',
      seconds: 130,
    },
  ])
  assert.equal(given.remote(), 0)
  given.link.receive({ type: 'title', answer: 'opening' })
  assert.deepEqual(steps(given), [{ step: 'accepted' }])
  assert.equal(given.remote(), 1)
})

/** From the tap on a TV set up before to its answer. */
function called(given: Pages) {
  opening(given, sala.id)
  assert.deepEqual(given.native(), [])
  assert.deepEqual(given.sent(), [{ type: 'call', tv: sala.id }])
  given.link.receive({ type: 'call', code: 'uma-vez', expiresIn: 60 })
  steps(given)
}

void test('a TV already set up opens with no code, and what it plays is asked about', () => {
  const given = pages()
  called(given)
  given.link.receive({ type: 'called', tv: sala.id, name: sala.name })
  given.link.receive({
    type: 'connected',
    tv: sala.id,
    name: sala.name,
    accepts: ['place', 'replace', 'wait'],
  })
  given.link.receive({ type: 'idle', loading: { film: 'tt9000101' } })
  assert.equal(steps(given).at(-1)!.step, 'ask')
  assert.deepEqual(given.sent(), [])
})

void test('a TV that does not open leaves Chrome to choose, and never both', async () => {
  const given = pages()
  called(given)
  given.player.receive({ do: 'late' })
  const [asked] = steps(given)
  assert.equal(asked!.reason, 'no_finder')
  assert.deepEqual(asked!.answers, ['Chromecast pelo Chrome'])
  assert.match(asked!.text!, /instalado/)
  assert.deepEqual(given.sent(), [{ type: 'hangUp' }])
  // It opens now: too late.
  given.link.receive({ type: 'called', tv: sala.id, name: sala.name })
  given.player.receive({ do: 'answer', index: 0 })
  await Promise.resolve()
  assert.deepEqual(given.opened, ['/transmitir?titulo=tt9000102&ponto=754'])
  assert.deepEqual(given.sent(), [])
})

void test('each way it fails says so, and sends nothing', () => {
  for (const [frame, reason] of [
    [{ type: 'launch', step: 'changed' }, 'changed'],
    [{ type: 'launch', step: 'away' }, 'away'],
    [{ type: 'launch', step: 'no-wifi' }, 'no-wifi'],
    [{ type: 'uncalled', reason: 'household' }, 'household'],
    [{ type: 'uncalled', reason: 'forgotten' }, 'forgotten'],
    [{ type: 'closed' }, 'no_code'],
  ] as const) {
    const given = pages()
    called(given)
    if (frame.type === 'launch') given.opener.receive(frame)
    else given.link.receive(frame)
    const said = steps(given)
    assert.deepEqual(
      said.map((each) => each.reason),
      [reason],
    )
    assert.ok(!given.sent().some((each) => 'film' in each))
    assert.equal(
      given
        .native()
        .some((each) => 'action' in each && each.action === 'forget'),
      reason === 'forgotten',
    )
  }
})

void test('a TV that forgot this phone asks for its code again', () => {
  const given = pages()
  called(given)
  given.opener.receive({ type: 'launch', step: 'unpaired' })
  assert.deepEqual(given.sent(), [{ type: 'hangUp' }])
  assert.ok(
    given.native().some((each) => 'action' in each && each.action === 'pair'),
  )
})

void test('given up while the TV opens, nothing goes to it', () => {
  const given = pages()
  called(given)
  given.player.receive({ do: 'cancel' })
  given.link.receive({ type: 'called', tv: sala.id, name: sala.name })
  given.link.receive({ type: 'connected', tv: sala.id, name: sala.name })
  given.link.receive({ type: 'idle' })
  assert.deepEqual(given.sent(), [{ type: 'hangUp' }])
  assert.deepEqual(steps(given), [])
})
