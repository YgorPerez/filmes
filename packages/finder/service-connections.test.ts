import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  asksPassword,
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
  counted: 0,
  waiting: [],
  syncing: false,
  syncedAt: null,
  failed: false,
  waitUntil: null,
  slow: false,
  endsAt: null,
  endsSoon: false,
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

void test('before Trakt, she reads that a show hidden there may come as Larguei', () => {
  assert.match(
    CONSENTS.trakt.does[0].items.join('\n'),
    /escondeu do progresso no Trakt pode entrar aqui como Larguei/,
  )
})

void test('before AniList, she reads what the Finder never touches there (#4198)', () => {
  const [, , sends] = CONSENTS.anilist.does
  assert.match(sends.items.join('\n'), /anotações.* ficam como estão/)
  assert.match(sends.items.join('\n'), /desmarcado no meio continua contado/)
  assert.match(CONSENTS.anilist.leaving, /remova o Finder/)
})

void test('only Kitsu takes a password here, and says where it goes and what stays there (#4200)', () => {
  assert.deepEqual(
    [asksPassword('kitsu'), asksPassword('trakt'), asksPassword('simkl')],
    [true, false, false],
  )
  const { warning } = SERVICES_WORDS.password
  assert.match(warning('Kitsu'), /passa uma vez pelo servidor do Finder/)
  const all = CONSENTS.kitsu.does.flatMap(({ items }) => items).join('\n')
  assert.doesNotMatch(all, /nunca passa/)
  assert.match(all, /sai dessa conta se forem os últimos/)
  assert.match(all, /do meio continua contado/)
  // What the other two say stays true.
  for (const service of ['trakt', 'simkl'] as const)
    assert.match(JSON.stringify(CONSENTS[service]), /senha nunca passa/)
  // Four failures, each with its own words.
  const { senha, tentativas, fila, indisponivel } = SERVICES_WORDS.errors
  const said = [senha, tentativas, fila, indisponivel].map((of) => of('Kitsu'))
  assert.equal(new Set(said).size, 4)
})

void test('the screen looks again while a sync or an undo goes on', () => {
  const undo = { until: 1, changes: 2, checks: true, running: true, stayed: 0 }
  assert.equal(isBusy(VIEW), false)
  assert.equal(isBusy({ ...VIEW, syncing: true }), true)
  assert.equal(isBusy({ ...VIEW, undo }), true)
  assert.equal(isBusy({ ...VIEW, undo: { ...undo, running: false } }), false)
  // Nothing goes on before that time.
  assert.equal(isBusy({ ...VIEW, undo, waitUntil: 5 }), false)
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
