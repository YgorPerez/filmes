// The Lembrete [reminder] (#580, map #457): the day after a Session's last
// activity, each Presente without a reaction gets one, once per Session.

import { describe, expect, test } from 'vite-plus/test'
import {
  confirmTonight,
  deleteSession,
  dueNotifications,
  markNotified,
  recommendSession,
  recordFeedback,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const ON = (date: string) => ({ FILMES_HOJE: date })

const openOn = async (fixture: Fixture, date: string) => {
  const out = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara'] }),
    ON(date),
  )
  return out.session.id
}

const due = (fixture: Fixture, date: string) =>
  fixture.ok(dueNotifications('reminder'), ON(date))

describe('Lembrete', () => {
  test('a Session with no film reminds only its Donos, the next day', async () => {
    const fixture = useFixture()
    const id = await openOn(fixture, '2026-11-19')

    expect(await due(fixture, '2026-11-20')).toEqual([
      {
        kind: 'reminder',
        session: id,
        person: 'bruno',
        title: 'O que vocês viram ontem?',
        body: 'Conte como foi a Sessão',
        target: 'tell',
        tag: `reminder:${id}`,
      },
    ])
  })
  test('a told Session reminds each Presente without a reaction, with its film', async () => {
    const fixture = useFixture()
    const id = await openOn(fixture, '2026-11-19')
    await fixture.ok(
      recordFeedback({
        session: id,
        film: 'Pequenos Milagres',
        ratings: ['bruno=4'],
      }),
      ON('2026-11-19'),
    )

    expect(await due(fixture, '2026-11-20')).toEqual([
      {
        kind: 'reminder',
        session: id,
        person: 'iara',
        title: 'Como foi Pequenos Milagres?',
        body: 'Dá a nota em 1 toque',
        target: 'quickReaction',
        tag: `reminder:${id}`,
      },
    ])
  })

  test('tonight’s film reminds every Presente, until three days after', async () => {
    const fixture = useFixture()
    const out = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'] }),
      ON('2026-11-15'),
    )
    const film = out.films[0]!
    await fixture.ok(
      confirmTonight({ session: out.session.id, film: film.id }),
      ON('2026-11-17'),
      { owner: 'bruno' },
    )

    expect(await due(fixture, '2026-11-17')).toEqual([])
    const reminders = await due(fixture, '2026-11-20')
    expect(reminders.map((r) => [r.person, r.title, r.target])).toEqual([
      ['bruno', `Como foi ${film.title}?`, 'quickReaction'],
      ['iara', `Como foi ${film.title}?`, 'quickReaction'],
    ])
    expect(await due(fixture, '2026-11-21')).toEqual([])
  })

  test('a Presente is reminded once per Session, ever', async () => {
    const fixture = useFixture()
    const id = await openOn(fixture, '2026-11-19')
    await fixture.ok(
      markNotified({
        kind: 'reminder',
        session: id,
        person: 'bruno',
        date: '2026-11-20',
      }),
    )

    expect(await due(fixture, '2026-11-20')).toEqual([])
    expect(await due(fixture, '2026-11-21')).toEqual([])
  })

  test('a Session of five days ago is not due', async () => {
    const fixture = useFixture()
    await openOn(fixture, '2026-11-15')

    expect(await due(fixture, '2026-11-20')).toEqual([])
  })

  test('a deleted Session and "não vimos nada" are not due', async () => {
    const fixture = useFixture()
    const kept = await openOn(fixture, '2026-11-19')
    await fixture.ok(
      recordFeedback({
        session: kept,
        film: 'Pequenos Milagres',
        ratings: ['bruno=4'],
      }),
      ON('2026-11-19'),
    )
    await fixture.ok(
      deleteSession({ session: kept, mode: 'keep_taste' }),
      ON('2026-11-19'),
      { owner: 'bruno' },
    )
    const nothing = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'] }),
      ON('2026-11-19'),
    )
    await fixture.ok(
      recordFeedback({ session: nothing.session.id, film: null }),
      ON('2026-11-19'),
    )

    expect(await due(fixture, '2026-11-20')).toEqual([])
  })

  test('an unknown kind is invalid usage', async () => {
    const fixture = useFixture()
    const outcome = await fixture.run(dueNotifications('poke'))

    expect(outcome).toMatchObject({
      exitCode: 2,
      output: { error: { code: 'invalid_usage' } },
    })
  })
})
