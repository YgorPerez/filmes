import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { GuestResponse, Invitation } from './invitation.ts'
import { deckAnswers, inviteDrafts, MOST_DRAFTS } from './invite-drafts.ts'

// A participant's answers in the invite's voting, kept on the device until
// she sends them (#5006).

const KEY = 'k'.repeat(43)
const film = (id: string) => ({
  position: 0,
  id,
  title: 'Título ' + id,
  new: false,
  card: null,
  mine: null,
})
/** The invite's voting for `person`, with the titles in the order dealt. */
const deck = (
  titles: string,
  { session = 's1', person = 'iara', more = '', version = 1 } = {},
): Invitation => ({
  path: `/participar/votar?sessao=${session}&chave=${KEY}&presente=${person}${more}`,
  step: '/votar',
  names: [],
  selected: 'Iara',
  version,
  films: titles.split(' ').map(film),
})

/** What the device keeps, and the app opened on it, as many times as asked. */
function device() {
  let kept: unknown = {}
  const failures: unknown[] = []
  let broken = false
  const answer = async <T>(value: () => T) => {
    if (broken) throw new Error('offline')
    return value()
  }
  return {
    failures,
    text: () => JSON.stringify(kept),
    breaks: (now: boolean) => {
      broken = now
    },
    async launch() {
      const drafts = inviteDrafts({
        read: () => answer(() => structuredClone(kept)),
        write: (memory) =>
          answer(() => {
            kept = structuredClone(memory)
          }),
        failed: (error) => failures.push(error),
      })
      await drafts.ready()
      return drafts
    },
  }
}
type Drafts = Awaited<ReturnType<ReturnType<typeof device>['launch']>>

/** She answers the next titles of `view`, as the screen does. */
function answer(drafts: Drafts, view: Invitation, votes: string) {
  const { films, answers } = drafts.open(view)
  const given = [...answers]
  for (const vote of votes.split(' ')) {
    given.push({ film: films[given.length]!.id, vote: vote as 'want' })
    drafts.keep(view, films, given)
  }
}
/** What the voting opens on: the answered titles, then the ones to come. */
function shown(drafts: Drafts, view: Invitation) {
  const { films, answers } = drafts.open(view)
  assert.deepEqual(
    answers.map((a) => a.film),
    films.slice(0, answers.length).map((f) => f.id),
  )
  return [
    answers.map((a) => `${a.film}=${a.vote}`).join(' '),
    films
      .slice(answers.length)
      .map((f) => f.id)
      .join(' '),
  ]
}
const settled = () => new Promise(setImmediate)

void test('every answer, a não too, is there after the invite closes and after the app does', async () => {
  const phone = device()
  const drafts = await phone.launch()
  answer(drafts, deck('a b c d'), 'want no love-willing')
  const back = ['a=want b=no c=love-willing', 'd']
  assert.deepEqual(shown(drafts, deck('a b c d')), back)
  await settled()
  assert.deepEqual(shown(await phone.launch(), deck('a b c d')), back)
})

void test('each answer stays on its title when one comes, leaves or moves', async () => {
  const phone = device()
  const drafts = await phone.launch()
  answer(drafts, deck('a b c d'), 'want no like')
  for (const [titles, answered, next] of [
    ['new a b c d', 'a=want b=no c=like', 'new d'],
    ['a new c d', 'a=want c=like', 'new d'],
    ['d c b a', 'a=want b=no c=like', 'd'],
  ] as const)
    assert.deepEqual(shown(drafts, deck(titles, { version: 2 })), [
      answered,
      next,
    ])
})

void test('a shorter deck does not erase the answers it has no title for', async () => {
  const drafts = await device().launch()
  answer(drafts, deck('a b c'), 'want no love')
  answer(drafts, deck('b new', { version: 2 }), 'willing')
  assert.deepEqual(shown(drafts, deck('a b c new', { version: 3 })), [
    'a=want c=love b=no new=willing',
    '',
  ])
})

void test('another Sessão, another participant and Mudar votos see none of it', async () => {
  const drafts = await device().launch()
  answer(drafts, deck('a b'), 'want')
  for (const other of [
    { session: 's2' },
    { person: 'teo' },
    { more: '&mudar=1' },
  ])
    assert.deepEqual(shown(drafts, deck('a b', other)), ['', 'a b'])
  answer(drafts, deck('a b', { person: 'teo' }), 'no no')
  assert.deepEqual(shown(drafts, deck('a b')), ['a=want', 'b'])
  // Nobody chosen yet: there is no one to keep it for.
  const nobody = deck('a b', { person: '' })
  answer(drafts, nobody, 'no')
  assert.deepEqual(shown(drafts, nobody), ['', 'a b'])
})

void test('sending clears her draft, and only hers; a refusal or no answer does not', async () => {
  const phone = device()
  const drafts = await phone.launch()
  const view = deck('a b')
  answer(drafts, view, 'want no')
  answer(drafts, deck('a b', { person: 'teo' }), 'like')
  const vote = { path: view.path, action: 'vote', answers: [], version: 1 }
  const kept = ['a=want b=no', '']
  const says = (response: GuestResponse) => drafts.sending(async () => response)
  assert.deepEqual(await says({ error: 'A lista mudou.' })(vote), {
    error: 'A lista mudou.',
  })
  assert.deepEqual(shown(drafts, view), kept)
  await assert.rejects(
    drafts.sending(async () => {
      throw new Error('offline')
    })(vote),
  )
  await says({ view })({ path: view.path, action: 'practice' })
  assert.deepEqual(shown(drafts, view), kept)
  await says({ view })(vote)
  assert.deepEqual(shown(drafts, view), ['', 'a b'])
  assert.deepEqual(shown(drafts, deck('a b', { person: 'teo' })), [
    'a=like',
    'b',
  ])
  await settled()
  assert.deepEqual(shown(await phone.launch(), view), ['', 'a b'])
})

void test('starting over clears it, with the titles this deck lacks', async () => {
  const drafts = await device().launch()
  answer(drafts, deck('a b'), 'want no')
  drafts.clear(deck('b'))
  assert.deepEqual(shown(drafts, deck('a b')), ['', 'a b'])
})

void test('an answer taken back goes from the draft', async () => {
  const drafts = await device().launch()
  answer(drafts, deck('a b'), 'want no')
  const { films, answers } = drafts.open(deck('a b'))
  drafts.keep(deck('a b'), films, answers.slice(0, -1))
  assert.deepEqual(shown(drafts, deck('a b')), ['a=want', 'b'])
})

void test('the server gets the answers in the order it dealt the titles', async () => {
  const drafts = await device().launch()
  answer(drafts, deck('a b'), 'want no')
  const moved = deck('new b a', { version: 2 })
  answer(drafts, moved, 'love')
  assert.deepEqual(deckAnswers(moved.films, drafts.open(moved).answers), [
    { film: 'new', vote: 'love' },
    { film: 'b', vote: 'no' },
    { film: 'a', vote: 'want' },
  ])
})

void test('the device keeps the last drafts written, with no key, name or title', async () => {
  const phone = device()
  const drafts = await phone.launch()
  for (let n = 0; n <= MOST_DRAFTS; n++) {
    answer(drafts, deck('a b', { session: 's' + n }), 'want')
    // Written again, the first is not the oldest.
    if (n === 1) answer(drafts, deck('a b', { session: 's0' }), 'no')
  }
  await settled()
  const again = await phone.launch()
  const first = (session: string) => shown(again, deck('a b', { session }))[0]
  assert.equal(first('s0'), 'a=want b=no')
  assert.equal(first('s1'), '')
  assert.equal(first('s' + MOST_DRAFTS), 'a=want')
  for (const secret of [KEY, 'Iara', 'Título', 'participar'])
    assert.equal(phone.text().includes(secret), false, secret)
})

void test('a device that keeps nothing says why, and she votes on', async () => {
  const phone = device()
  const before = await phone.launch()
  answer(before, deck('a b c'), 'want no')
  await settled()
  phone.breaks(true)
  const drafts = await phone.launch()
  assert.equal(phone.failures.length, 1)
  answer(drafts, deck('a b c', { session: 's2' }), 'love')
  assert.deepEqual(shown(drafts, deck('a b c', { session: 's2' })), [
    'a=love',
    'b c',
  ])
  // What it could not read is not lost to what she did meanwhile.
  phone.breaks(false)
  await drafts.ready()
  assert.deepEqual(shown(drafts, deck('a b c')), ['a=want b=no', 'c'])
  await settled()
  const again = await phone.launch()
  assert.equal(shown(again, deck('a b c'))[0], 'a=want b=no')
  assert.equal(shown(again, deck('a b c', { session: 's2' }))[0], 'a=love')
  phone.breaks(true)
  answer(again, deck('a b c'), 'like')
  await settled()
  assert.equal(phone.failures.length, 2)
  assert.equal(shown(again, deck('a b c'))[0], 'a=want b=no c=like')
})

void test('what the device kept and nobody can read is no draft', async () => {
  for (const kept of [
    null,
    'text',
    { drafts: 1 },
    { drafts: [1, ['x'], ['filmes-votos:s1:iara', '{no']] },
    { drafts: [['filmes-votos:s1:iara', '{"a":"maybe","b":{"vote":7}}']] },
  ]) {
    const drafts = inviteDrafts({
      read: async () => kept,
      write: async () => undefined,
      failed: (error) => assert.fail(String(error)),
    })
    await drafts.ready()
    assert.deepEqual(shown(drafts, deck('a b')), ['', 'a b'])
  }
})

void test('the page of the invite waits for what the device kept', async () => {
  let read!: (kept: unknown) => void
  const drafts = inviteDrafts({
    read: () => new Promise((done) => (read = done)),
    write: async () => undefined,
    failed: (error) => assert.fail(String(error)),
  })
  let came = false
  const page = drafts
    .sending(async () => ({ view: deck('a b') }))({ path: 'x' })
    .then(() => (came = true))
  await settled()
  assert.equal(came, false)
  read({ drafts: [['filmes-votos:s1:iara', '{"a":"want"}']] })
  await page
  assert.equal(shown(drafts, deck('a b'))[0], 'a=want')
})

void test('leaving this device, or her Conta on it, takes every draft away', async () => {
  for (const [action, body, gone] of [
    ['sair', undefined, true],
    ['conta', { op: 'sair' }, true],
    ['conta', { op: 'ler' }, false],
    ['perfis', undefined, false],
  ] as const) {
    const phone = device()
    const drafts = await phone.launch()
    answer(drafts, deck('a b'), 'want')
    await drafts.leaving(async () => ({}))(action, body)
    const now = gone ? '' : 'a=want'
    assert.equal(shown(drafts, deck('a b'))[0], now, action)
    await settled()
    assert.equal(shown(await phone.launch(), deck('a b'))[0], now, action)
  }
})
