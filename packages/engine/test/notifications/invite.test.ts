// The Convite [invite] (#585, map #457): when a Dono opens a Session, or
// adds Presentes by Editar Presentes, each new Presente but the Dono who
// acts gets one push at once, to the Session link with her chosen.

import { describe, expect, test } from 'vite-plus/test'
import {
  dueNotifications,
  editSessionAttendees,
  recommendSession,
  recordFeedback,
  sendSessionInvites,
  subscribePush,
  type Notification,
  type NotificationSend,
  type PushOutcome,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const device = (endpoint: string) => ({
  endpoint,
  keys: { p256dh: `${endpoint}-key`, auth: `${endpoint}-auth` },
  device: 'Chrome no Android',
})

const pushService = (answers: Record<string, PushOutcome> = {}) => {
  const got: Array<{ notification: Notification; endpoint: string }> = []
  const send: NotificationSend = (notification, subscription) => {
    got.push({ notification, endpoint: subscription.endpoint })
    return Promise.resolve(answers[subscription.endpoint] ?? 'sent')
  }
  return { got, send }
}

const subscribeAll = async (fixture: Fixture, people: string[]) => {
  for (const person of people)
    await fixture.ok(subscribePush(person, device(`https://push/${person}`)))
}

const open = async (fixture: Fixture, attendees: string[]) =>
  (
    await fixture.ok(
      recommendSession({ attendees, count: 2 }),
      {},
      {
        owner: 'bruno',
      },
    )
  ).session.id

const invite = (
  fixture: Fixture,
  session: string,
  send: NotificationSend,
  owner = 'bruno',
) => fixture.ok(sendSessionInvites(session, send), {}, { owner })

describe('Convite', () => {
  test('opening a Session invites each other Presente with a browser, once', async () => {
    const fixture = useFixture()
    await subscribeAll(fixture, ['bruno', 'iara'])
    const session = await open(fixture, ['dono', 'iara', 'teo'])
    const service = pushService()

    expect(await invite(fixture, session, service.send)).toEqual({
      sent: 1,
      dropped: 0,
      failed: 0,
    })
    expect(service.got).toEqual([
      {
        endpoint: 'https://push/iara',
        notification: {
          kind: 'invite',
          session,
          person: 'iara',
          title: 'Bruno abriu uma Sessão com você',
          body: 'Vote nos filmes de hoje',
          target: 'sessionLink',
          tag: `invite:${session}`,
        },
      },
    ])

    // Teo subscribes later: the same call again sends Iara nothing more.
    await subscribeAll(fixture, ['teo'])
    service.got.length = 0
    await invite(fixture, session, service.send)
    expect(service.got.map((g) => g.notification.person)).toEqual(['teo'])
    await invite(fixture, session, service.send)
    expect(service.got).toHaveLength(1)
  })

  test('Editar Presentes invites only who came in, and a redo invites no one', async () => {
    const fixture = useFixture()
    await subscribeAll(fixture, ['bruno', 'iara', 'teo', 'rosa', 'vera'])
    const session = await open(fixture, ['dono', 'iara'])
    const service = pushService()
    await invite(fixture, session, service.send)
    expect(service.got.map((g) => g.notification.person)).toEqual(['iara'])

    // Vera, a Dono among the Presentes, adds Teo: Teo only, in her name.
    await fixture.ok(
      editSessionAttendees(session, ['dono', 'iara', 'vera']),
      {},
      { owner: 'bruno' },
    )
    await fixture.ok(
      editSessionAttendees(session, ['bruno', 'iara', 'vera', 'teo']),
      {},
      { owner: 'vera' },
    )
    service.got.length = 0
    await invite(fixture, session, service.send, 'vera')
    expect(
      service.got.map((g) => [g.notification.person, g.notification.title]),
    ).toEqual([['teo', 'Vera abriu uma Sessão com você']])

    // A redo with the same Presentes: no one is new.
    await fixture.ok(
      recommendSession({
        attendees: ['bruno', 'iara', 'vera', 'teo'],
        session,
      }),
      {},
      { owner: 'bruno' },
    )
    service.got.length = 0
    await invite(fixture, session, service.send)
    expect(service.got).toEqual([])
  })

  test('the Dono who opened is never invited, even when another acts', async () => {
    const fixture = useFixture()
    await subscribeAll(fixture, ['bruno', 'vera'])
    const session = await open(fixture, ['dono', 'vera'])
    const service = pushService()

    await invite(fixture, session, service.send, 'vera')
    expect(service.got).toEqual([])
  })

  test('a push that reached none of her browsers can go again', async () => {
    const fixture = useFixture()
    await subscribeAll(fixture, ['iara'])
    const session = await open(fixture, ['dono', 'iara'])
    const failing = pushService({ 'https://push/iara': 'failed' })

    expect(await invite(fixture, session, failing.send)).toEqual({
      sent: 0,
      dropped: 0,
      failed: 1,
    })
    const service = pushService()
    await invite(fixture, session, service.send)
    expect(service.got).toHaveLength(1)
  })

  test('with no Dono logged in, the one who opened it names the Convite', async () => {
    const fixture = useFixture()
    await subscribeAll(fixture, ['iara'])
    const session = await open(fixture, ['dono', 'iara'])
    const service = pushService()

    await fixture.ok(sendSessionInvites(session, service.send))
    expect(service.got.map((g) => g.notification.title)).toEqual([
      'Bruno abriu uma Sessão com você',
    ])
  })

  test('a told Session invites no one', async () => {
    const fixture = useFixture()
    await subscribeAll(fixture, ['iara'])
    const session = await open(fixture, ['dono', 'iara'])
    await fixture.ok(
      recordFeedback({ session, film: 'Pequenos Milagres', ratings: [] }),
    )
    const service = pushService()

    await invite(fixture, session, service.send)
    expect(service.got).toEqual([])
  })

  test('an unknown Session sends nothing and does not fail', async () => {
    const fixture = useFixture()
    const service = pushService()
    expect(await invite(fixture, 'nao-existe', service.send)).toBeNull()
    expect(service.got).toEqual([])
  })

  test('the daily run has no invite due', async () => {
    const fixture = useFixture()
    await open(fixture, ['dono', 'iara'])
    expect(await fixture.ok(dueNotifications('invite'))).toEqual([])
  })
})
