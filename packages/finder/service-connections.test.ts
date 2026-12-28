import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  appServiceErrorWords,
  asksPassword,
  CONSENTS,
  followCode,
  isBusy,
  serviceErrorOf,
  SERVICES_WORDS,
  shownServices,
  waitingWords,
  type ServiceView,
  type TvCodeAnswer,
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

void test('a service of a newer site is left out, and she is told to update (#4231)', () => {
  const services = [VIEW, { ...VIEW, service: 'novo' as 'simkl' }]
  assert.deepEqual(shownServices(services), { shown: [VIEW], newer: true })
  // One with a name here and no way yet: only what is there already.
  const later = { ...VIEW, service: 'letterboxd' as 'simkl' }
  assert.equal(shownServices([later]).newer, true)
  const file: ServiceView = {
    ...VIEW,
    service: 'myanimelist',
    way: 'file',
    connected: false,
  }
  assert.deepEqual(shownServices([VIEW, file]), {
    shown: [VIEW, file],
    newer: false,
  })
})

void test('what the device says of a refusal has words, whatever the site sent', () => {
  const refused = (message: string) =>
    Object.assign(new Error(message), { code: 'refused' })
  assert.equal(serviceErrorOf(refused('senha')), 'senha')
  assert.equal(serviceErrorOf(refused('busy')), 'devagar')
  // A code of a newer site.
  assert.equal(serviceErrorOf(refused('outra')), 'falha')
  // An older site has no such address.
  assert.equal(
    serviceErrorOf(Object.assign(new Error(''), { code: 'missing' })),
    'antigo',
  )
  assert.equal(
    serviceErrorOf(Object.assign(new Error(''), { code: 'pair' })),
    'conta',
  )
  assert.equal(serviceErrorOf(new Error('x')), 'offline')
  assert.equal(serviceErrorOf(null), 'offline')
  assert.match(appServiceErrorWords('senha', 'Kitsu'), /Kitsu/)
  assert.match(appServiceErrorWords('antigo', 'Kitsu'), /site/)
})

/** Follows a code over a clock that only `wait` moves. */
const following = async (
  answers: (TvCodeAnswer | Error)[],
  { left = 60_000, leaves = Infinity } = {},
) => {
  let time = 0
  const waits: number[] = []
  const end = await followCode(
    async () => {
      const answer = answers.shift() ?? {
        state: 'waiting' as const,
        every: 5000,
      }
      if (answer instanceof Error) throw answer
      return answer
    },
    { every: 5000, left },
    {
      now: () => time,
      here: () => time < leaves,
      wait: async (ms) => {
        waits.push(ms)
        time += ms
      },
    },
  )
  return { end, waits }
}

void test('the TV asks at the pace the service gives until she says yes, or the code ends', async () => {
  const waiting = { state: 'waiting', every: 5000 } as const
  const page = { child: false, services: [] }
  assert.deepEqual(
    await following([
      waiting,
      { state: 'waiting', every: 10_000 },
      new Error('lost on the way'),
      { state: 'connected', every: 10_000, page },
    ]),
    {
      end: { end: 'connected', page },
      waits: [5000, 5000, 10_000, 10_000],
    },
  )
  const over = { end: 'over' }
  assert.deepEqual(
    (await following([{ state: 'over', every: 5000 }])).end,
    over,
  )
  assert.deepEqual((await following([], { left: 12_000 })).end, over)
  const gone = Array.from({ length: 5 }, () => new Error('offline'))
  assert.deepEqual((await following(gone)).end, { end: 'lost' })
  // The site said no: her approval is over, and asking again changes nothing.
  const no = Object.assign(new Error('no'), { code: 'refused' })
  assert.deepEqual(await following([waiting, no]), {
    end: { end: 'ended' },
    waits: [5000, 5000],
  })
  // The proof of her PIN ran out: the code goes on for what is left of it.
  const locked = Object.assign(new Error('no'), { code: 'locked' })
  assert.deepEqual(await following([waiting, locked]), {
    end: { end: 'locked', left: 50_000 },
    waits: [5000, 5000],
  })
  // She left: nothing more is asked.
  assert.deepEqual(await following([], { leaves: 5000 }), {
    end: null,
    waits: [5000],
  })
})
