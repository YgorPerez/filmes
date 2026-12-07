// The request that redoes a Session as its current version asked (#114):
// the app's Cartaz regenerates with it after a reply, adding `keep`. No
// Python twin (in the chat, Claude repeats the flags).

import { describe, expect, test } from 'vite-plus/test'
import {
  recommendSession,
  sessionRedoRequest,
  type RecommendSessionRequest,
} from '../../src/index.ts'
import { doc, useFixture } from '../fixture.ts'

const ASKED: RecommendSessionRequest = {
  attendees: ['dono', 'iara'],
  count: 3,
  rule: 'by',
  by: 'iara',
  moods: ['leve'],
  request: 'algo leve',
  maxDuration: 130,
  minDuration: 80,
  since: 1990,
  child: 7,
  language: 'pt',
  triggers: ['spider'],
  // Only the off is stored, since on is the default (#996).
  unseen: false,
  noSlow: true,
  noViolence: true,
  noSad: true,
  noMoods: ['tenso'],
  onlyMoods: ['pra rir'],
  tags: ['enemies to lovers'],
  onlyTags: ['enemies to lovers', 'funny'],
  minRating: 7.5,
  minVotes: 5000,
  similar: ['tt9000104'],
}

describe('sessionRedoRequest', () => {
  test('gives back what the current version asked, for the refazer to bring the rest', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(recommendSession(ASKED))
    const id = opened.session.id

    const request = await fixture.ok(sessionRedoRequest(id))

    // So many Restrições leave no film: with none, the count is the
    // configured one.
    expect(opened.films).toEqual([])
    expect(request).toEqual({
      attendees: ['bruno', 'iara'],
      session: id,
      rule: 'by',
      by: 'iara',
      moods: ['leve'],
      request: 'algo leve',
      maxDuration: 130,
      minDuration: 80,
      since: 1990,
      until: undefined,
      child: 7,
      language: 'pt',
      triggers: ['spider'],
      unseen: false,
      noSlow: true,
      noViolence: true,
      noSad: true,
      noMoods: ['tenso'],
      onlyMoods: ['pra rir'],
      tags: ['enemies to lovers'],
      onlyTags: ['enemies to lovers', 'funny'],
      minRating: 7.5,
      minVotes: 5000,
    })
    // Redone with it, the Session keeps every Restrição it had.
    const redone = await fixture.ok(recommendSession(request))
    expect(Object.keys(redone.constraints).toSorted()).toEqual(
      Object.keys({ ...opened.constraints, out_of_session: {} }).toSorted(),
    )
  })
})

describe('sessionRedoRequest', () => {
  test('leaves out what the version did not ask, and a Restrição that no longer exists', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      // With every film Bruno saw left in, a child's list still has some.
      recommendSession({ attendees: ['dono'], child: 0, unseen: false }),
    )
    const id = opened.session.id
    const file = doc('sessions', `${id}.md`)
    const text = fixture.docs.read(file)
    fixture.docs.write(
      file,
      text.replace(
        '  constraints:\n',
        '  constraints:\n  - {name: no_repeat}\n',
      ),
    )

    expect(opened.films.length).toBeGreaterThan(0)
    expect(await fixture.ok(sessionRedoRequest(id))).toEqual({
      attendees: ['bruno'],
      session: id,
      count: opened.films.length,
      moods: [],
      child: 0,
      unseen: false,
    })
  })

  test('an unknown Session is an error', async () => {
    const outcome = await useFixture().run(sessionRedoRequest('nenhuma'))
    expect(outcome.exitCode).not.toBe(0)
    expect(outcome.output).toMatchObject({ error: { code: 'unknown_session' } })
  })
})
