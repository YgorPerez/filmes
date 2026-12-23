import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { guideFields } from './request-guide.ts'
import { votingTransition } from './session-view.ts'
import { finderClient, pinAttempt } from './client.ts'
import { personalClient } from './personal.ts'
import {
  viewerSessions,
  afterFilm,
  readSessionScreen,
  askHint,
  casaSessions,
  personalSessions,
  sessionDay,
} from './session-access.ts'

void test('canceling a PIN or choosing again discards a late profile unlock', async () => {
  const attempt = pinAttempt('iara')
  const { calls, request } = recorder(() => ({ ok: true }))
  const client = finderClient(request)
  const pending = attempt.submit(
    client.unlock,
    '1234',
    () => {
      void casaSessions(client, 'iara').sessions()
    },
    () => assert.fail('canceled'),
  )
  attempt.cancel()
  await pending
  assert.equal(calls.length, 1)
})

void test('a paired phone follows the unlocked chooser on reads and writes, including a return to the account', async () => {
  const { request, calls } = recorder(({ body }) =>
    body?.path === 'perfil'
      ? { profile: { handle: 'bruno' }, lists: [] }
      : { same: true, ok: true, people: [] },
  )
  const account = personalClient(request)
  const select = (person: string) =>
    viewerSessions(account, finderClient(request), person, account)
  const other = await select('iara')
  await other.read('s1')
  await other.form('s1')
  await other.tell('s1', { film: 'tt1', answers: [] })
  assert.deepEqual(
    calls.slice(1).map(({ action, body }) => [action, body?.person]),
    [
      ['sessao-ler', 'iara'],
      ['sessao-contar', 'iara'],
      ['sessao-contar', 'iara'],
    ],
  )
  assert.equal((await select('bruno')).personal, true)
  assert.equal((await select('iara')).personal, false)
})

void test('the Casa reads and tells Contar como foi as the chosen profile (#2958)', async () => {
  const { request, calls } = recorder(() => ({ films: [], people: [] }))
  const access = casaSessions(finderClient(request), 'iara')
  await access.form('s1')
  const told = { film: 'tt1', answers: [{ person: 'iara', rating: 9 }] }
  await access.tell('s1', told)
  assert.deepEqual(calls, [
    {
      action: 'sessao-contar',
      body: { person: 'iara', session: 's1', form: true },
    },
    { action: 'sessao-contar', body: { person: 'iara', session: 's1', told } },
  ])
})

void test('only a completed film from the same profile offers Como foi', () => {
  const playback = { person: 'iara', film: 'tt1', position: 0, completed: true }
  assert.equal(afterFilm(playback, 'iara', 'tt1'), true)
  assert.equal(
    afterFilm({ ...playback, episodeId: 'tt2' }, 'iara', 'tt1'),
    false,
  )
  assert.equal(afterFilm(playback, 'bruno', 'tt1'), false)
  assert.equal(afterFilm(playback, 'iara', 'tt2'), false)
  assert.equal(
    afterFilm({ ...playback, completed: false }, 'iara', 'tt1'),
    false,
  )
})

type Call = { action: string; body?: Record<string, unknown> }

/** A request that records each call and answers from `answers`. */
function recorder(answers: (call: Call) => unknown) {
  const calls: Call[] = []
  const request = async (action: string, body?: Record<string, unknown>) => {
    calls.push({ action, body })
    return answers({ action, body })
  }
  return { calls, request }
}

void test('on the TV, the chosen profile reads and votes as the Casa (#2172)', async () => {
  const { calls, request } = recorder(({ action }) =>
    action === 'sessao-ler' ? { same: true } : { ok: true, match: null },
  )
  const access = casaSessions(finderClient(request), 'iara')
  assert.equal(access.personal, false)
  assert.equal(await access.read('s1', 'r1'), null)
  await access.vote('s1', 'tt1', 'no')
  assert.deepEqual(calls, [
    {
      action: 'sessao-ler',
      body: { session: 's1', revision: 'r1', person: 'iara' },
    },
    {
      action: 'sessao-votar',
      body: { session: 's1', person: 'iara', film: 'tt1', vote: 'no' },
    },
  ])
})

void test('on a phone with her Conta, she reads and votes as herself, and sees her Sessões and the Casa’s (#2172)', async () => {
  const { calls, request } = recorder(({ action, body }) => {
    if (action === 'sessoes')
      return {
        sessions: [
          { id: 's2', date: '2026-11-20' },
          { id: 's1', date: '2026-11-20' },
        ],
      }
    if (body?.path === 'sessoes')
      return { sessions: [{ id: 's1', date: '2026-11-20' }] }
    if (body?.path === 'sessao-pedir') return { ok: true, id: 's3' }
    if (body?.op === 'agir') return { ok: true, match: null }
    return { same: true }
  })
  const access = personalSessions(
    personalClient(request),
    finderClient(request),
  )
  assert.equal(access.personal, true)
  assert.deepEqual(
    (await access.sessions()).map((s) => s.id),
    ['s1', 's2'],
  )
  assert.equal(await access.read('s1', 'r1'), null)
  await access.vote('s1', 'tt1', 'yes')
  await access.confirmTonight('s1', 'tt1')
  assert.equal(await access.ask(['bruno', 'iara'], ' algo leve '), 's3')
  assert.deepEqual(
    calls.filter((c) => c.action === 'conta').map((c) => c.body),
    [
      { op: 'ler', path: 'sessoes' },
      { op: 'ler', path: 'sessao', query: { id: 's1', revisao: 'r1' } },
      {
        op: 'agir',
        path: 'sessao-votar',
        body: { session: 's1', film: 'tt1', vote: 'yes' },
      },
      {
        op: 'agir',
        path: 'sessao-hoje',
        body: { session: 's1', film: 'tt1' },
      },
      {
        op: 'agir',
        path: 'sessao-pedir',
        body: { attendees: ['bruno', 'iara'], request: 'algo leve' },
      },
    ],
  )
})

void test('on the Casa, Pedir filme opens the group’s Sessão with the Presentes (#2172)', async () => {
  const { request } = recorder(() => ({ films: [], session: 's9' }))
  const access = casaSessions(finderClient(request), 'iara')
  assert.equal(await access.ask(['iara', 'teo']), 's9')
})

void test('a refused Pedir filme names its field, on the Casa as in her Conta (#2956)', async () => {
  const { request } = recorder(() => ({ films: [], refused: 'anos' }))
  const access = casaSessions(finderClient(request), 'iara')
  await assert.rejects(access.ask(['iara', 'teo'], '', { desde: ['19'] }), {
    message: 'anos',
  })
})

void test('a listed Sessão says its day, and Pedir filme waits for enough Presentes (#2172)', () => {
  assert.equal(sessionDay({ id: 's1', date: '2026-12-18' }), 'Sessão de 18/12')
  assert.equal(sessionDay({ id: 's1', date: '' }), 'Sessão s1')
  // The Casa opens a Sessão for two or more (ADR 0014); her Conta, for one.
  assert.equal(askHint([], true), 'Escolha quem vai ver.')
  assert.equal(askHint(['iara'], true), null)
  assert.equal(askHint(['iara'], false), 'Escolha duas pessoas ou mais.')
  assert.equal(askHint(['iara', 'teo'], false), null)
})

void test('passing the remote changes only the shared vote, never the profile or confirmation', async () => {
  const { calls, request } = recorder(() => ({ ok: true, match: null }))
  const access = casaSessions(finderClient(request), 'bruno')
  for (const vote of [
    'love-want',
    'love-willing',
    'love',
    'like',
    'dislike',
    'hate',
  ] as const) {
    await access.sharedVote!('s1', 'iara', 'tt1', vote, 'answer')
    assert.deepEqual(calls.pop()?.body, {
      session: 's1',
      person: 'iara',
      film: 'tt1',
      vote,
      rated: true,
      shared: 'answer',
    })
  }
  await access.sharedVote!('s1', 'iara', 'tt1', 'want')
  assert.equal(calls[0]?.body?.vote, 'want')
  await access.read('s1', undefined, true)
  assert.equal(calls.pop()?.body?.shared, true)
  await access.vote('s1', 'tt2', 'no')
  assert.deepEqual(
    calls.map((c) => c.body?.person),
    ['iara', 'bruno'],
  )
  assert.equal(
    personalSessions(personalClient(request), finderClient(request)).sharedVote,
    undefined,
  )
})

void test('a TV already following a session reads named results when the shared turn appears', async () => {
  const matches = [{ id: 'a', namedVotes: { want: ['Iara'] } }, { id: 'b' }]
  const { calls, request } = recorder(({ body }) =>
    body?.shared ? { matches } : { shared: { choosing: true } },
  )
  const access = casaSessions(finderClient(request), 'iara')
  assert.deepEqual(
    (await readSessionScreen(access.read, 's1', 'previous'))?.matches,
    matches,
  )
  assert.deepEqual(calls[1]?.body, {
    session: 's1',
    person: 'iara',
    shared: true,
  })
})

void test('a normal profile update stays private until a shared card arrives', async () => {
  const sharedCard = { id: 'a', namedVotes: { willing: ['Bruno'] } }
  const { calls, request } = recorder(({ body }) => {
    if (body?.revision === 'first') return { revision: 'second' }
    if (body?.shared) return { sharedCard }
    return { shared: { at: 0, films: ['a'] } }
  })
  const { read } = casaSessions(finderClient(request), 'iara')
  assert.equal(
    (await readSessionScreen(read, 's1', 'first'))?.sharedCard,
    undefined,
  )
  assert.equal(calls.length, 1)
  assert.deepEqual(
    (await readSessionScreen(read, 's1', 'second'))?.sharedCard,
    sharedCard,
  )
})

void test('the remote cannot repeat a vote while saving or recovering a failed read', async () => {
  const { calls, request } = recorder(({ action }) => {
    if (action === 'sessao-votar') return { ok: true }
    if (calls.length === 2) throw new Error('offline')
    return { shared: { at: 1 } }
  })
  const access = casaSessions(finderClient(request), 'iara')
  const turn = votingTransition()
  const answer = () => access.sharedVote!('s1', 'iara', 'tt1', 'want', 'answer')
  const read = () => readSessionScreen(access.read, 's1', undefined, true)
  const first = turn.run(read, answer)
  await turn.run(read, answer)
  await assert.rejects(first)
  await turn.run(read, answer)
  assert.equal((await turn.run(read))?.shared?.at, 1)
  assert.deepEqual(
    calls.map((c) => c.action),
    ['sessao-votar', 'sessao-ler', 'sessao-ler'],
  )
})

for (const committed of [false, true]) {
  void test(`a failed start reads the current turn before retrying (committed: ${committed})`, async () => {
    const { calls, request } = recorder(({ action }) => {
      if (action === 'sessao-votar' && calls.length === 1)
        throw new Error('offline')
      return committed
        ? { shared: { person: 'iara' } }
        : { canShareVoting: true }
    })
    const access = casaSessions(finderClient(request), 'bruno')
    const turn = votingTransition()
    const start = () => access.sharedVote!('s1', 'iara', '', 'yes', 'start')
    const read = () => readSessionScreen(access.read, 's1', undefined, true)
    await assert.rejects(turn.run(read, start))
    await turn.run(read, start)
    const latest = await turn.run(read)
    assert.equal(latest?.shared?.person, committed ? 'iara' : undefined)
    if (latest?.canShareVoting) await turn.run(read, start)
    assert.deepEqual(
      calls.map((c) => c.action),
      [
        'sessao-votar',
        'sessao-ler',
        ...(committed ? [] : ['sessao-votar', 'sessao-ler']),
      ],
    )
  })
}

void test('the remote keeps the displayed attendees, words and guided choices together (#2357)', async () => {
  const { calls, request } = recorder(() => ({ session: 'nova', films: [] }))
  const access = casaSessions(finderClient(request), 'iara')
  const guide = guideFields({
    regra: [{ value: 'de:iara', label: 'De Iara' }],
    parecido: [
      { value: 'tt1', label: 'Um' },
      { value: 'tt2', label: 'Dois' },
    ],
    servico: [{ value: '9', label: 'Canal' }],
    duracao: [{ value: '120', label: '120' }],
    climas: [],
  })
  const attendees = ['bruno', 'iara']
  await access.ask(attendees, ' algo leve ', guide)
  assert.deepEqual(calls, [
    {
      action: 'sessao',
      body: {
        attendees,
        request: 'algo leve',
        guide: {
          regra: ['de'],
          de: ['iara'],
          parecido: ['tt1,tt2'],
          servico: ['9'],
          'so-o-que-temos': ['sim'],
          duracao: ['120'],
        },
      },
    },
  ])
})

void test('a failed Cartaz edit retries the same draft and only the Casa supplies a profile (#2359)', async () => {
  const draft = {
    session: 's1',
    version: 1,
    moods: ['leve'],
    marks: {
      tt1: { swap: false, ratings: { iara: 8 } },
      tt2: { swap: true, ratings: {} },
    },
  }
  const { calls, request } = recorder(() => {
    if (calls.length === 1) throw Error('connection dropped')
    return { ok: true }
  })
  const client = finderClient(request)
  const tv = casaSessions(client, 'bruno')
  await assert.rejects(tv.edit(draft))
  await tv.edit(draft)
  const phone = personalSessions(personalClient(request), client)
  await phone.edit(draft)
  assert.deepEqual(calls[0], {
    action: 'sessao-editar',
    body: { ...draft, person: 'bruno' },
  })
  assert.deepEqual(calls[1], calls[0])
  assert.deepEqual(calls[2], {
    action: 'conta',
    body: { op: 'agir', path: 'sessao-editar', body: draft },
  })
})

void test('Editar o pedido reads the current request, and a refusal says its field on both (#2980)', async () => {
  const asked = { version: 3, fields: { duracao: ['120'] }, labels: {} }
  const { request, calls } = recorder(({ body }) => {
    const act = (body?.body ?? body) as { form?: true }
    return act.form ? { ok: true, ...asked } : { error: 'anos' }
  })
  const client = finderClient(request)
  const tv = casaSessions(client, 'bruno')
  const phone = personalSessions(personalClient(request), client)
  const change = {
    session: 's1',
    version: 3,
    whole: true as const,
    guide: { desde: ['99'] },
  }
  for (const access of [tv, phone]) {
    const { version, fields } = await access.asked('s1')
    assert.deepEqual({ version, fields, labels: {} }, asked)
    await assert.rejects(access.edit(change), { message: 'anos' })
  }
  assert.deepEqual(calls[0], {
    action: 'sessao-editar',
    body: { session: 's1', person: 'bruno', form: true },
  })
})
