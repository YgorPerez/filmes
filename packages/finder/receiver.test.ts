import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TvReply, TvTitle } from './live.ts'
import { receiver } from './receiver.ts'

const volume = { fixed: true, level: 0, max: 0, muted: false }
const HERE = { type: 'screen', at: 'app', volume }
const ASK = { type: 'invite' }
const phone = { id: 'aabb', name: 'Celular de Iara', connected: true }
const invite = (code: string): TvReply => ({
  type: 'invite',
  code,
  url: 'https://finder.example/controle?codigo=' + code,
  qrSvg: '<svg/>',
  expiresIn: 300,
})

function tv() {
  let now = 1000
  const it = receiver('casa-do-bruno', () => now)
  return { ...it, pass: (ms: number) => void (now += ms) }
}
function opened() {
  const it = tv()
  it.receive({ type: 'opened', id: 'cc', remotes: [] })
  it.receive(invite('ABCDEFGH'))
  return it
}

void test('it opens saying what it does, and asks for the code of Conectar celular', () => {
  const it = tv()
  assert.deepEqual(it.hello(), {
    type: 'open',
    household: 'casa-do-bruno',
    accepts: ['place', 'lists'],
  })
  assert.equal(it.state().open, false)
  assert.deepEqual(it.receive({ type: 'opened', id: 'cc', remotes: [phone] }), {
    say: [HERE, ASK],
  })
  assert.deepEqual(it.receive(invite('ABCDEFGH')), { say: [] })
  assert.deepEqual(it.state(), {
    open: true,
    remotes: [phone],
    invite: { code: 'ABCDEFGH', qrSvg: '<svg/>' },
  })
})

void test('a code that was spent gives place to another, and one of before does not', () => {
  const it = opened()
  const spent = (code: string) =>
    it.receive({ type: 'claimed', code, name: phone.name })
  assert.deepEqual(spent('JKLMNPQR'), { say: [] })
  assert.deepEqual(spent('ABCDEFGH'), { say: [ASK] })
  it.receive({ type: 'remotes', remotes: [phone] })
  it.receive(invite('JKLMNPQR'))
  assert.equal(it.state().invite?.code, 'JKLMNPQR')
  assert.deepEqual(it.state().remotes, [phone])
})

void test('a code that ran out is changed, once, at the next beat', () => {
  const it = opened()
  it.pass(299_000)
  assert.deepEqual(it.beat(), [HERE])
  it.pass(1000)
  assert.deepEqual(it.beat(), [ASK])
  assert.deepEqual(it.beat(), [HERE])
})

void test('a connection that answers nothing is taken as gone, and one that has nothing to answer is not', () => {
  const it = opened()
  it.pass(250_000)
  assert.equal(it.silent(), false)
  it.pass(50_000)
  it.beat()
  it.pass(19_000)
  assert.equal(it.silent(), false)
  it.pass(1000)
  assert.equal(it.silent(), true)
  it.closed()
  assert.equal(it.silent(), false)
  assert.equal(it.state().open, false)
  assert.equal(it.state().invite, undefined)
})

const film = { film: 'tt9000101' } as const
const sent = (title: TvTitle, chooser = 'iara', controller = 'aabb') =>
  ({ type: 'title', ...title, chooser, controller }) as const
const said = (answer: string, controller = 'aabb') => ({
  type: 'title',
  controller,
  answer,
})
const PLAYER = { type: 'screen', at: 'player', volume }
const bruno = { id: 'ccdd', name: 'Navegador de Bruno', connected: true }
const minute = { playing: true, position: 60_000, duration: 5_400_000 }

/** A TV with two phones, which plays the film Iara sent. */
function playing(title: TvTitle = film) {
  const it = opened()
  it.receive({ type: 'remotes', remotes: [phone, bruno] })
  it.receive(sent(title))
  it.known({ name: 'Iara' })
  it.left(true)
  /** The command of a remote over the last thing the player said. */
  const over = (command: object) => {
    const [state] = it.report(minute)
    assert.equal(state?.type, 'state')
    const { generation, sample } = state as {
      generation: number
      sample: number
    }
    return { generation, sample, ...command } as TvReply
  }
  return { ...it, over }
}

void test('with nothing on, a title plays as who sent it, with no question', () => {
  const it = opened()
  const title = { ...film, position: 42_000 }
  assert.deepEqual(it.receive(sent(title)), {
    say: [],
    act: { do: 'look', person: 'iara' },
  })
  assert.deepEqual(it.known({ name: 'Iara' }), {
    say: [],
    act: { do: 'leave' },
  })
  assert.deepEqual(it.left(true), {
    say: [said('opening'), { type: 'viewing', attendees: ['iara'] }, PLAYER],
    act: { do: 'start', title, person: 'iara' },
  })
})

void test('a locked profile asks for its PIN, which the phone may type', () => {
  const it = opened()
  it.receive({ type: 'remotes', remotes: [phone] })
  assert.deepEqual(it.receive({ type: 'text', value: '0482' }), { say: [] })
  it.receive(sent(film))
  assert.deepEqual(it.known({ name: 'Iara', locked: true }), {
    say: [
      said('asking'),
      {
        ...HERE,
        field: { secret: true, numeric: true, label: 'PIN de Iara' },
      },
    ],
  })
  assert.deepEqual(it.state().question, {
    name: 'Iara',
    pin: true,
    replaces: false,
  })
  assert.deepEqual(it.receive({ type: 'text', value: '0482' }).act, {
    do: 'type',
    value: '0482',
  })
  assert.deepEqual(it.receive({ type: 'submit' }).act, { do: 'submit' })
  assert.deepEqual(it.accept(), { say: [HERE], act: { do: 'leave' } })
  assert.equal(it.left(true).act?.do, 'start')
  assert.equal(it.state().question, undefined)
})

void test('no to the question, or a profile that may not play, tells the phone', () => {
  const it = opened()
  it.receive(sent(film))
  it.known({ name: 'Iara', locked: true })
  assert.deepEqual(it.decline(), { say: [said('declined'), HERE] })
  it.receive(sent(film))
  assert.deepEqual(it.known(), { say: [said('declined'), HERE] })
  assert.equal(it.state().question, undefined)
})

void test('a phone that gives up, or leaves, takes its question with it', () => {
  const ways: TvReply[] = [
    { type: 'left', controller: 'aabb' },
    { type: 'remotes', remotes: [{ ...phone, connected: false }] },
  ]
  for (const gone of ways) {
    const it = opened()
    it.receive({ type: 'remotes', remotes: [phone] })
    it.receive(sent(film))
    it.known({ name: 'Iara', locked: true })
    assert.deepEqual(it.receive(gone), { say: [HERE] })
    assert.equal(it.state().question, undefined)
    // The PIN was on its way.
    assert.deepEqual(it.accept(), { say: [] })
    assert.deepEqual(it.left(true), { say: [] })
  }
})

void test('over what plays, a title only comes as a replacement', () => {
  const it = playing()
  assert.deepEqual(it.receive(sent({ film: 'tt9000102' })), {
    say: [said('busy')],
  })
  const next = { film: 'tt9000102', position: 0 }
  const replace = (chooser: string, controller = 'aabb') =>
    it.over({ type: 'replace', ...next, chooser, controller })
  // The same person: the phone asked already.
  assert.deepEqual(it.receive(replace('iara')), {
    say: [],
    act: { do: 'leave' },
  })
  assert.deepEqual(it.left(true).act, {
    do: 'start',
    title: next,
    person: 'iara',
  })
  // Someone else: the TV asks too, though the profile is not locked.
  assert.deepEqual(it.receive(replace('bruno', 'ccdd')).act, {
    do: 'look',
    person: 'bruno',
  })
  assert.deepEqual(it.known({ name: 'Bruno' }), {
    say: [said('asking', 'ccdd'), PLAYER],
  })
  assert.deepEqual(it.state().question, {
    name: 'Bruno',
    pin: false,
    replaces: true,
  })
  it.accept()
  assert.deepEqual(it.left(true).say[1], {
    type: 'viewing',
    attendees: ['bruno'],
  })
})

void test('what plays stays on when its place could not be kept', () => {
  const it = playing()
  it.receive(
    it.over({
      type: 'replace',
      film: 'tt9000102',
      position: 0,
      chooser: 'iara',
      controller: 'aabb',
    }),
  )
  assert.deepEqual(it.left(false), {
    say: [said('declined'), PLAYER],
    act: { do: 'play' },
  })
  assert.equal(it.receive(it.over({ type: 'pause' })).act?.do, 'pause')
})

void test('an older remote hears no answer to a replacement', () => {
  const it = playing()
  it.receive(
    it.over({
      type: 'replace',
      film: 'tt9000102',
      chooser: 'iara',
      controller: 'aabb',
    }),
  )
  assert.deepEqual(
    it.left(true).say.map(({ type }) => type),
    ['viewing', 'screen'],
  )
})

void test('a command counts once, on the last thing the player said, and not late', () => {
  const it = playing()
  const pause = it.over({ type: 'pause' })
  assert.deepEqual(it.receive(pause), { say: [], act: { do: 'pause' } })
  assert.deepEqual(it.receive(pause), { say: [] })
  const old = it.over({ type: 'pause' })
  assert.deepEqual(
    it.receive(it.over({ type: 'seek', position: 90_000 })).act,
    { do: 'seek', position: 90_000 },
  )
  assert.deepEqual(it.receive(old), { say: [] })
  const late = it.over({ type: 'play' })
  it.pass(10_000)
  assert.deepEqual(it.receive(late), { say: [] })
})

void test('another language is chosen among the ones the player reports (#4026)', () => {
  const it = playing()
  const voices = { audio: [1, 2], audioNames: ['Inglês', 'Alemão'] }
  const [said] = it.report({ ...minute, ...voices, selectedAudio: 1 })
  assert.deepEqual(said, {
    type: 'state',
    film: 'tt9000101',
    ...minute,
    ...voices,
    selectedAudio: 1,
    generation: 1,
    sample: 1,
  })
  assert.deepEqual(it.receive(it.over({ type: 'audio', value: 2 })), {
    say: [],
    act: { do: 'audio', value: 2 },
  })
})

void test('a paired remote can still pause across a change of choices', () => {
  const it = playing()
  const audio = it.over({ type: 'audio', value: 2 })
  const pause = it.over({ type: 'pause' })
  it.invalidateChoices()
  assert.deepEqual(it.receive(audio), { say: [] })
  assert.deepEqual(it.receive(pause).act, { do: 'pause' })
  assert.deepEqual(it.receive(it.over({ type: 'audio', value: 1 })).act, {
    do: 'audio',
    value: 1,
  })
})

void test('a report that crosses a command leaves it good, once (#4138)', () => {
  const it = playing()
  const pause = it.over({ type: 'pause' })
  const play = it.over({ type: 'play' })
  assert.deepEqual(it.receive(pause), { say: [], act: { do: 'pause' } })
  // One command spends them all.
  assert.deepEqual(it.receive(pause), { say: [] })
  assert.deepEqual(it.receive(play), { say: [] })
})

void test('it reports the title, and the episode it went on to as another', () => {
  const first = {
    film: 'tt9050701',
    episodeId: 'tt9050713',
    season: 2,
    episode: 1,
  } as const
  const it = playing({ ...first, position: 5000 })
  assert.deepEqual(it.report('loading'), [
    { type: 'idle', loading: { ...first, choices: ['Cancelar'] } },
  ])
  assert.deepEqual(it.report({ ...minute, hasNext: true }), [
    {
      type: 'state',
      ...first,
      ...minute,
      hasNext: true,
      generation: 1,
      sample: 1,
    },
  ])
  const stale = it.over({ type: 'next' })
  it.advanced({ ...first, episodeId: 'tt9050714', episode: 2 })
  assert.deepEqual(it.receive(stale), { say: [] })
  assert.deepEqual(it.report(minute)[0], {
    type: 'state',
    ...first,
    episodeId: 'tt9050714',
    episode: 2,
    ...minute,
    generation: 2,
    sample: 3,
  })
})

void test('Cancelar on the remote gives the title up only while it loads', () => {
  const it = playing()
  const cancel = { type: 'choose', value: 'Cancelar' } as const
  it.report('loading')
  assert.deepEqual(it.receive(cancel).act, { do: 'close' })
  it.report(minute)
  assert.deepEqual(it.receive(cancel), { say: [] })
})

void test('the film ends with Sair do controle, or once the TV forgets the phone, and not when it only disconnects', () => {
  const gone = { type: 'left', controller: 'aabb' } as const
  const off = (id: string) => ({
    type: 'remotes' as const,
    remotes: [{ ...phone, connected: false }, bruno].filter((r) => r.id !== id),
  })
  const it = playing()
  assert.deepEqual(it.receive({ type: 'left', controller: 'ccdd' }), {
    say: [],
  })
  assert.deepEqual(it.receive(off('')), { say: [] })
  assert.deepEqual(it.receive(off('aabb')).act, { do: 'close' })
  assert.deepEqual(playing().receive(gone).act, { do: 'close' })
  assert.deepEqual(it.stopped(), {
    say: [{ type: 'viewing', attendees: [] }, HERE],
  })
  assert.deepEqual(it.report(minute), [])
})

void test('a connection that comes back finds what plays', () => {
  const it = playing()
  const stale = it.over({ type: 'pause' })
  it.closed()
  assert.deepEqual(it.receive(stale), { say: [] })
  assert.deepEqual(
    it.receive({ type: 'opened', id: 'cc', remotes: [phone, bruno] }).say,
    [{ type: 'viewing', attendees: ['iara'] }, PLAYER, ASK],
  )
})

void test('a key of the remote is the same as the one of the TV, once for each press', () => {
  const it = opened()
  const key = { type: 'key', key: 'ok' } as const
  assert.deepEqual(it.receive({ ...key, action: 'down' }).act, {
    do: 'key',
    key: 'ok',
  })
  assert.deepEqual(it.receive({ ...key, action: 'up' }), { say: [] })
})
