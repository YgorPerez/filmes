import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  waitingCount,
  waitingNotices,
  type WaitingNotices,
} from './waiting-notices.ts'
import { receiveFailures } from './failure-report.ts'
import type { PendingRating } from './pending-ratings.ts'

/** Whether Você has the mark. */
const waits = (notices: Pick<WaitingNotices, 'now'>) =>
  waitingCount(notices.now()) > 0

const PENDING: PendingRating = {
  id: 'a',
  title: 'O Farol de Areia',
  day: '20/11',
  mine: 9,
  current: 6,
}

type Body = Record<string, unknown>
type Account = {
  policy?: 'new' | 'shown' | 'closed'
  ratings?: PendingRating[]
  /** Her PIN has not been typed since the profiles were read. */
  locked?: boolean
}

/** The device and the site behind it. As on the TV, reading the profiles
 * (`roster`) leaves nobody chosen, and the Notas answer none until she is. */
function casa(people: Record<string, Account>) {
  const asked: string[] = []
  let chosen: string | undefined
  let offline = false
  const request = async (action: string, body: Body) => {
    const person = String(body['person'])
    asked.push([action, person, body['notice']].filter(Boolean).join(' '))
    const account = people[person]!
    if (action === 'relatorios') {
      if (offline || account.locked) throw new Error('offline')
      if (body['notice']) account.policy = body['notice'] as 'shown' | 'closed'
      if ('automatic' in body) account.policy = 'closed'
      return { reports: { automatic: true, notice: account.policy } }
    }
    if (chosen !== person || account.locked) return { choices: [] }
    account.ratings = account.ratings?.filter(({ id }) => id !== body['id'])
    return { choices: account.ratings ?? [] }
  }
  return {
    request,
    asked,
    roster: () => (chosen = undefined),
    network: (on: boolean) => (offline = !on),
    viewer: (person: string, alone = true) => ({
      person,
      alone,
      choose: async () => {
        chosen = person
      },
    }),
  }
}

const settled = () => new Promise((done) => setImmediate(done))

void test('what waits is of the profile in use, and changes with it (#3425)', async () => {
  const tv = casa({ ana: { policy: 'shown', ratings: [PENDING] }, bia: {} })
  const notices = waitingNotices(tv.request)
  const told: boolean[] = []
  notices.listen(() => told.push(waits(notices)))
  assert.equal(waits(notices), false)

  notices.follow(tv.viewer('ana'))
  await settled()
  assert.deepEqual(notices.now(), {
    failureNotice: 'shown',
    ratings: [PENDING],
  })
  assert.equal(waits(notices), true)

  notices.follow(tv.viewer('bia'))
  assert.equal(waits(notices), false, 'before the answer for Bia comes')
  await settled()
  assert.equal(waits(notices), false)
  assert.equal(told.at(-1), false)

  notices.follow(undefined)
  tv.asked.length = 0
  await notices.read()
  assert.deepEqual(tv.asked, [], 'with nobody watching nothing is asked')
})

void test('a late answer for the profile she left is dropped', async () => {
  const late = new Map<string, (answer: unknown) => void>()
  const notices = waitingNotices(
    (_, { person }) => new Promise((done) => late.set(String(person), done)),
  )
  const viewer = (person: string) => ({
    person,
    alone: false,
    choose: async () => undefined,
  })
  notices.follow(viewer('ana'))
  notices.follow(viewer('bia'))
  late.get('ana')!({ reports: { automatic: true, notice: 'new' } })
  await settled()
  assert.equal(waits(notices), false)
})

void test('reading it does not count as seeing the strip; the strip does', async () => {
  const people: Record<string, Account> = { ana: { policy: 'new' } }
  const tv = casa(people)
  const notices = waitingNotices(tv.request)
  notices.follow(tv.viewer('ana'))
  await settled()
  assert.equal(people['ana']!.policy, 'new')
  assert.equal(waits(notices), true)

  void notices.seen()
  await settled()
  assert.equal(people['ana']!.policy, 'shown')
  assert.equal(waits(notices), true, 'seen is not closed')

  notices.close()
  assert.equal(waits(notices), false, 'at once')
  await settled()
  assert.equal(people['ana']!.policy, 'closed')
  await notices.read()
  assert.equal(waits(notices), false)
})

void test('the last Nota settled takes the mark away', async () => {
  const tv = casa({ ana: { ratings: [PENDING, { ...PENDING, id: 'b' }] } })
  const notices = waitingNotices(tv.request)
  notices.follow(tv.viewer('ana'))
  await settled()
  await notices.decide(PENDING, true)
  assert.deepEqual(
    notices.now().ratings.map(({ id }) => id),
    ['b'],
  )
  assert.equal(waits(notices), true)
  await notices.decide({ ...PENDING, id: 'b' }, false)
  assert.equal(waits(notices), false)
})

void test('a group has the strip of who chooses, and no Notas', async () => {
  const tv = casa({ ana: { policy: 'shown', ratings: [PENDING] } })
  const notices = waitingNotices(tv.request)
  notices.follow(tv.viewer('ana', false))
  await settled()
  assert.deepEqual(notices.now(), { failureNotice: 'shown', ratings: [] })
})

void test('Você reads the profiles again, and her Notas still come', async () => {
  const tv = casa({ ana: { ratings: [PENDING] } })
  const notices = waitingNotices(tv.request)
  notices.follow(tv.viewer('ana'))
  await settled()
  tv.roster()
  await notices.read()
  assert.deepEqual(notices.now().ratings, [PENDING])
})

void test('a profile locked by its PIN, or no connection, keeps what was known', async () => {
  const people: Record<string, Account> = {
    ana: { policy: 'shown', ratings: [PENDING] },
  }
  const tv = casa(people)
  const notices = waitingNotices(tv.request)
  notices.follow(tv.viewer('ana'))
  await settled()

  tv.roster()
  people['ana']!.locked = true
  await notices.read()
  assert.deepEqual(notices.now(), {
    failureNotice: 'shown',
    ratings: [PENDING],
  })

  people['ana']!.locked = false
  people['ana']!.ratings = []
  await notices.read()
  assert.deepEqual(notices.now(), { failureNotice: 'shown', ratings: [] })

  tv.network(false)
  await notices.read()
  assert.deepEqual(notices.now(), { failureNotice: 'shown', ratings: [] })
})

void test('the switch of Relatórios de falha settles the strip too', async () => {
  const tv = casa({ ana: { policy: 'shown' } })
  const notices = waitingNotices(tv.request)
  notices.follow(tv.viewer('ana'))
  await settled()
  await notices.requestAndReread('relatorios', {
    person: 'ana',
    automatic: false,
  })
  await settled()
  assert.equal(waits(notices), false)
})

void test('a choice that failed leaves the Nota there, and leaves its reason', async () => {
  const told: unknown[] = []
  const stop = receiveFailures({
    leaves: async () => true,
    send: (failure, watchers) => told.push({ ...failure, watchers }),
  })
  const tv = casa({ ana: { ratings: [PENDING] } })
  const broken = Object.assign(new Error('O Farol de Areia'), {
    code: 'offline',
  })
  let fails = true
  const notices = waitingNotices((action, body) =>
    fails && 'id' in body ? Promise.reject(broken) : tv.request(action, body),
  )
  notices.follow(tv.viewer('ana'))
  await settled()
  assert.equal(await notices.decide(PENDING, true), false)
  assert.deepEqual(notices.now().ratings, [PENDING])
  assert.deepEqual(told, [
    {
      operation: 'action',
      error: broken,
      steps: [{ step: 'settle_rating', ago: 0, reason: 'offline' }],
      watchers: ['ana'],
    },
  ])
  fails = false
  assert.equal(await notices.decide(PENDING, true), true)
  assert.equal(waits(notices), false)
  stop()
})

void test('what another page settles is read again, and what it only reads is not', async () => {
  const tv = casa({ ana: { ratings: [PENDING] } })
  const notices = waitingNotices(tv.request)
  notices.follow(tv.viewer('ana'))
  await settled()
  tv.asked.length = 0
  await notices.requestAndReread('notas-pendentes', { person: 'ana' })
  await settled()
  assert.equal(tv.asked.length, 1)
  const { id, current } = PENDING
  await notices.requestAndReread('notas-pendentes', {
    person: 'ana',
    id,
    current,
    mine: true,
  })
  await settled()
  assert.equal(waits(notices), false)
})
