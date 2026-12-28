import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CONSENTS,
  isBusy,
  SERVICES_WORDS,
  waitingWords,
  type ServiceView,
} from './service-connections.ts'

const VIEW: ServiceView = {
  service: 'simkl',
  way: 'both',
  connected: true,
  remains: false,
  titles: 0,
  own: 0,
  waiting: [],
  syncing: false,
  syncedAt: null,
  failed: false,
  waitUntil: null,
  endsAt: null,
  stopped: null,
  undo: null,
}

void test('the yes is to what is read, kept on the server and sent, on every service (#4196)', () => {
  for (const { does } of Object.values(CONSENTS)) {
    assert.deepEqual(
      does.map(({ title }) => /O Finder (\S+)/.exec(title)?.[1]),
      ['lê', 'guarda', 'envia'],
    )
    assert.match(does[1].title, /servidor/)
  }
})

void test('the screen looks again while a sync or an undo goes on', () => {
  const undo = { until: 1, changes: 2, checks: true, running: true }
  assert.equal(isBusy(VIEW), false)
  assert.equal(isBusy({ ...VIEW, syncing: true }), true)
  assert.equal(isBusy({ ...VIEW, undo }), true)
  assert.equal(isBusy({ ...VIEW, undo: { ...undo, running: false } }), false)
  // The access ended with an undo half done: nothing goes on.
  assert.equal(isBusy({ ...VIEW, connected: false, undo }), false)
})

void test('a title with no place says what it is and why it waits', () => {
  const title = {
    key: 'simkl:501',
    kind: 'show',
    name: 'Vila Serena',
    year: 2019,
    number: '501',
    page: null,
    title: null,
    reason: 'no_episode',
    episodes: 2,
  } as const
  assert.deepEqual(waitingWords('simkl', title), {
    name: 'Vila Serena',
    line: 'Vila Serena (2019) · 2 episódios',
    why: 'O Catálogo não tem um episódio com esse número.',
  })
  const hidden = waitingWords('simkl', {
    ...title,
    kind: 'film',
    name: null,
    reason: 'unknown_entry',
    episodes: 0,
  })
  assert.equal(hidden.line, 'Filme 501 do Simkl (2019)')
  assert.equal(
    hidden.why,
    `Nenhuma fonte diz qual título daqui é este. ${SERVICES_WORDS.waiting.hidden}`,
  )
})
