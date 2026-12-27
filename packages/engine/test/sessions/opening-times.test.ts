import { join } from 'node:path'
import { Effect, References } from 'effect'
import { describe, expect, onTestFinished, test } from 'vite-plus/test'
import {
  createPerson,
  Fetch,
  makeEngine,
  type OpeningTimes,
  prepareSession,
  recommendSession,
  reloadPeople,
  type TraktConnection,
  type Vars,
} from '../../src/index.ts'
import { type Fixture, ROOT, useFixture } from '../fixture.ts'
import { heldSource } from './prepare-support.ts'

// The record of each open and preparation of a new Session (#4541), as the
// edge that listens gets it.

const REQUEST = {
  attendees: ['dono', 'iara'],
  request: 'algo leve',
  moods: ['novo'],
}

const RANKING = ['candidates', 'signals', 'order', 'wording']

/** An engine over the fixture for as long as the test, and what it said of
 * each open and preparation, in the order they ended. */
const listening = (
  fixture: Fixture,
  vars: Vars = {},
  trakt?: TraktConnection,
) => {
  const engine = makeEngine(
    { ...fixture.vars, ...vars },
    trakt ? { trakt } : {},
  )
  onTestFinished(() => engine.dispose())
  const records: OpeningTimes[] = []
  const options = {
    owner: 'bruno',
    onOpening: (times: OpeningTimes) => void records.push(times),
  }
  return { engine, records, options }
}

const stagesOf = (record: OpeningTimes | undefined) =>
  record?.stages.map(({ stage }) => stage)

const OMDB = { FILMES_OMDB_CHAVE: 'omdb-key' }

describe('the times of opening a Session', () => {
  test('an open says each stage it went through, and they make up the total', async () => {
    const { engine, records, options } = listening(useFixture())

    const opened = await engine.run(recommendSession(REQUEST), options)

    expect(opened.exitCode).toBe(0)
    expect(records).toHaveLength(1)
    const [record] = records
    expect(record).toMatchObject({
      kind: 'open',
      list: 'computed',
      ended: 'ok',
    })
    expect(stagesOf(record)).toEqual([
      'request',
      'trakt',
      'sharing',
      ...RANKING,
      'writing',
    ])
    const { stages, restMs, totalMs } = record!
    const times = [restMs, ...stages.flatMap((s) => [s.ms, s.sourceMs])]
    for (const time of times) expect(time).toBeGreaterThanOrEqual(0)
    expect(times.reduce((sum, time) => sum + time)).toBeCloseTo(totalMs, 6)
  })

  test('a preparation reads no Trakt and writes nothing, and the open after it takes its list', async () => {
    const { engine, records, options } = listening(useFixture())

    await engine.run(prepareSession(REQUEST), options)
    await engine.run(recommendSession(REQUEST), options)

    expect(records).toMatchObject([
      { kind: 'prepare', list: 'computed', ended: 'ok' },
      { kind: 'open', list: 'reused', ended: 'ok' },
    ])
    expect(stagesOf(records[0])).toEqual(['request', 'sharing', ...RANKING])
    expect(stagesOf(records[1])).toEqual([
      'request',
      'trakt',
      'sharing',
      'writing',
    ])
  })

  /** A preparation held at its first question to a source, and an open of
   * the same request that waits for it. */
  const openDuringPreparation = async (fixture: Fixture) => {
    const heard = listening(fixture, OMDB)
    const { engine, options } = heard
    const network = heldSource()
    const left = new AbortController()
    const preparing = engine.run(
      prepareSession(REQUEST).pipe(Effect.provideService(Fetch, network.fetch)),
      { ...options, signal: left.signal },
    )
    await network.asked
    // Without a turn given to others, it goes on until it has to wait.
    const opening = engine.run(
      recommendSession(REQUEST).pipe(
        Effect.provideService(Fetch, network.fetch),
        Effect.provideService(References.MaxOpsBeforeYield, Infinity),
      ),
      options,
    )
    return { ...heard, network, left, preparing, opening }
  }

  test('an open during the preparation waits for it, and does not say it computed the list', async () => {
    const { records, network, preparing, opening } =
      await openDuringPreparation(useFixture())
    network.release()
    await preparing

    expect((await opening).exitCode).toBe(0)
    expect(records.find(({ kind }) => kind === 'prepare')).toMatchObject({
      list: 'computed',
      ended: 'ok',
    })
    const opened = records.find(({ kind }) => kind === 'open')
    expect(opened).toMatchObject({ list: 'waited', ended: 'ok', sourceAsks: 0 })
    expect(stagesOf(opened)).toEqual([
      'request',
      'trakt',
      'sharing',
      'waiting',
      'writing',
    ])
  })

  test('a preparation interrupted leaves its record, and the open that waited computes', async () => {
    const { records, network, left, preparing, opening } =
      await openDuringPreparation(useFixture())
    left.abort()
    await preparing
    network.release()

    expect((await opening).exitCode).toBe(0)
    expect(records).toMatchObject([
      { kind: 'prepare', list: 'computed', ended: 'interrupted' },
      { kind: 'open', list: 'computed', ended: 'ok' },
    ])
    expect(stagesOf(records[1])).toEqual([
      'request',
      'trakt',
      'sharing',
      'waiting',
      ...RANKING,
      'writing',
    ])
  })

  test('a preparation refused while another computes says it computed none', async () => {
    const { engine, records, options, network, preparing, opening } =
      await openDuringPreparation(useFixture())

    await engine.run(prepareSession({ ...REQUEST, count: 2 }), options)

    expect(records).toMatchObject([
      { kind: 'prepare', list: 'none', ended: 'rate_limited' },
    ])
    expect(stagesOf(records[0])).toEqual(['request', 'sharing'])
    network.release()
    await Promise.all([preparing, opening])
  })

  test('the wait for a source is apart from the work, with how many were asked', async () => {
    const { engine, records, options } = listening(useFixture(), OMDB)
    const network = heldSource()
    network.release()

    await engine.run(
      recommendSession(REQUEST).pipe(
        Effect.provideService(Fetch, network.fetch),
      ),
      options,
    )

    const [record] = records
    expect(record?.sourceAsks).toBeGreaterThan(0)
    const waited = record?.stages.filter(({ sourceMs }) => sourceMs > 0)
    expect(waited?.map(({ stage }) => stage)).toEqual(['order'])
  })

  test("the wait for the Presentes' Trakt is the Trakt stage's", async () => {
    const { engine, records, options } = listening(
      useFixture(),
      { FILMES_GRAVACOES: join(ROOT, 'tests/fixture/gravacoes') },
      {
        clientId: 'fixture',
        accessToken: async (person) => (person === 'iara' ? 'token' : null),
      },
    )

    await engine.run(recommendSession(REQUEST), options)

    const trakt = records[0]?.stages.find(({ stage }) => stage === 'trakt')
    expect(trakt?.sourceMs).toBeGreaterThan(0)
    expect(trakt?.ms).toBeGreaterThan(0)
  })

  test("the wait for a Presente's Trakt token is no work of the stage, nor a question", async () => {
    const { engine, records, options } = listening(
      useFixture(),
      {},
      {
        clientId: 'fixture',
        // The app asks Trakt for another one when hers expired.
        accessToken: () =>
          new Promise((resolve) => setImmediate(resolve, null)),
      },
    )

    await engine.run(recommendSession(REQUEST), options)

    const trakt = records[0]?.stages.find(({ stage }) => stage === 'trakt')
    expect(trakt?.sourceMs).toBeGreaterThan(0)
    expect(records[0]?.sourceAsks).toBe(0)
  })

  test('a failure leaves the code alone, and the person gets the same error', async () => {
    const fixture = useFixture()
    const { engine, records, options } = listening(fixture)
    const asking = { attendees: ['Zenóbia Quaresma'] }

    const refused = await engine.run(recommendSession(asking), options)

    expect(refused).toEqual(
      await fixture.run(recommendSession(asking), undefined, {
        owner: 'bruno',
      }),
    )
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({
      kind: 'open',
      list: 'none',
      ended: 'unknown_person',
    })
  })

  test('a redo of an open Session leaves none', async () => {
    const { engine, records, options } = listening(useFixture())
    const opened = await engine.run(recommendSession(REQUEST), options)
    if (opened.exitCode !== 0) throw new Error('it did not open')
    records.length = 0

    const { id } = opened.output.session
    await engine.run(recommendSession({ ...REQUEST, session: id }), options)

    expect(records).toEqual([])
  })

  test('the measure changes nothing of the Recomendação', async () => {
    const [measured, unmeasured] = [useFixture(), useFixture()]
    const { engine, options } = listening(measured)

    expect(await engine.run(recommendSession(REQUEST), options)).toEqual(
      await unmeasured.run(recommendSession(REQUEST), undefined, {
        owner: 'bruno',
      }),
    )
  })

  test('a record has only the names it knows and numbers, whoever asked', async () => {
    const { engine, records, options } = listening(useFixture(), OMDB)
    for (const name of ['Zenóbia Quaresma', 'Astolfo Pindorama'])
      await engine.run(createPerson({ name }))
    await engine.run(reloadPeople)
    const asking = {
      attendees: ['zenobia-quaresma', 'astolfo-pindorama'],
      request: 'segredo da Zenóbia com o Astolfo',
    }
    const Error = 'a conta de Zenóbia Quaresma: https://example.org/chave'
    const refusing: typeof globalThis.fetch = async () =>
      new Response(JSON.stringify({ Response: 'False', Error }))
    const zenobia = { ...options, owner: 'zenobia-quaresma' }

    const network = heldSource()
    const left = new AbortController()
    const preparing = engine.run(
      prepareSession(asking).pipe(Effect.provideService(Fetch, network.fetch)),
      { ...zenobia, signal: left.signal },
    )
    await network.asked
    left.abort()
    await preparing
    const opened = await engine.run(
      recommendSession(asking).pipe(Effect.provideService(Fetch, refusing)),
      zenobia,
    )
    await engine.run(prepareSession(asking), zenobia)
    await engine.run(
      recommendSession({ ...asking, attendees: ['Zenóbia Desconhecida'] }),
      zenobia,
    )

    expect(opened).toMatchObject({ exitCode: 0 })
    expect(records[1]?.sourceAsks).toBeGreaterThan(0)
    expect(records.map(({ ended }) => ended)).toEqual([
      'interrupted',
      'ok',
      'ok',
      'unknown_person',
    ])
    // Every field and every word of the records is one of these.
    const words = JSON.stringify(records).match(/"[^"]*"/g) ?? []
    const known = [
      'kind list ended totalMs stages restMs sourceAsks stage ms sourceMs',
      'open prepare computed reused none ok interrupted unknown_person',
      'request trakt sharing candidates signals order wording writing',
    ].flatMap((line) => line.split(' ').map((word) => `"${word}"`))
    expect(words.filter((word) => !known.includes(word))).toEqual([])
    expect(JSON.stringify(records)).not.toMatch(
      /zen[óo]bia|quaresma|astolfo|pindorama|segredo|example/i,
    )
  })
})
