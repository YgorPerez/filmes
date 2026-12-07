// mcp/test/servidor.test.ts (the `cartaz` part), cartaz_responder.test.ts and
// verificar.test.ts, on the engine.

import assert from 'node:assert/strict'
import { personView } from '@filmes/engine'
import { describe, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { RECORDINGS } from '../../engine/test/sources/support.ts'
import { connect } from './connect.ts'

describe('billboard', () => {
  test('gives the Cartaz of the Session as data', async () => {
    const { ok } = await connect(useFixture())
    const recommendation = await ok('recommend', { attendees: ['dono'] })

    const output = await ok('billboard', { session: recommendation.session.id })

    assert.equal(output.session, recommendation.session.id)
    assert.equal(output.films, 5)
    assert.deepEqual(
      output.billboard.films.map((f: { id: string }) => f.id),
      recommendation.films.map((f: { id: string }) => f.id),
    )
    assert.equal(output.billboard.attendees[0].label, 'Você')
  })

  test('the Dono who opened the Session gets its link, while it is open (#396, #899)', async () => {
    const fixture = useFixture()
    const sessionLink = (session: string) =>
      `https://cinema.example/participar?sessao=${session}&chave=k`
    const bruno = await connect(fixture, 'bruno', {}, { sessionLink })
    const vera = await connect(fixture, 'vera', {}, { sessionLink })
    const opened = await bruno.ok('recommend', {
      attendees: ['dono', 'iara'],
    })
    const { session } = opened
    // recommend gives it too: the chat has no Cartaz screen (#899).
    assert.equal(opened.sessionLink, sessionLink(session.id))
    assert.match(opened.joinCode, /^[A-Z2-9]{6}$/u)

    const own = await bruno.ok('billboard', { session: session.id })
    assert.equal(own.sessionLink, sessionLink(session.id))
    // With the code to type instead of the link (#646).
    assert.match(own.joinCode, /^[A-Z2-9]{6}$/u)
    // Another Dono sees the Cartaz, not the link she did not issue.
    const other = await vera.ok('billboard', { session: session.id })
    assert.equal(other.sessionLink, undefined)
    assert.equal(other.joinCode, undefined)
    // Without the app (stdio), no link at all.
    const { ok } = await connect(fixture, 'bruno')
    assert.equal(
      (await ok('billboard', { session: session.id })).sessionLink,
      undefined,
    )

    await bruno.ok('record_feedback', { session: session.id, nothing: true })
    const told = await bruno.ok('billboard', { session: session.id })
    assert.equal(told.sessionLink, undefined)
    assert.equal(told.joinCode, undefined)
  })

  test('an unknown Session names no folder of the server', async () => {
    const { error } = await connect(useFixture())

    const { error: refused } = await error('billboard', {
      session: '2026-01-01-ninguem',
    })

    assert.equal(refused.code, 'unknown_session')
    assert.equal(
      refused.message,
      "não há Sessão '2026-01-01-ninguem' em sessions",
    )
  })

  test('a card carries the trailer link TMDB gives, and no other has one', async () => {
    const { ok } = await connect(useFixture(), null, {
      FILMES_TMDB_CHAVE: 'chave-de-teste',
      FILMES_GRAVACOES: RECORDINGS,
    })
    // Sal e Ferrugem (tt9000105) is among Bruno's first seven (#997).
    const recommendation = await ok('recommend', {
      attendees: ['dono'],
      count: 7,
    })

    const output = await ok('billboard', { session: recommendation.session.id })

    const trailers = output.billboard.films
      .filter((f: { trailer?: string }) => f.trailer !== undefined)
      .map((f: { id: string; trailer: string }) => [f.id, f.trailer])
    assert.deepEqual(trailers, [
      ['tt9000104', 'https://www.youtube.com/watch?v=hOrAsPtBr01'],
      ['tt9000105', 'https://www.youtube.com/watch?v=sAlTrUsTeN1'],
    ])
  })

  test('a film with no pt-BR synopsis carries the English one, marked English', async () => {
    const { ok } = await connect(useFixture(), null, {
      FILMES_TMDB_CHAVE: 'chave-de-teste',
      FILMES_GRAVACOES: RECORDINGS,
    })
    const recommendation = await ok('recommend', { attendees: ['dono'] })

    const output = await ok('billboard', { session: recommendation.session.id })

    const premiere = output.billboard.films.find(
      (f: { id: string }) => f.id === 'tt9000203',
    )
    assert.equal(
      premiere.synopsis,
      'On opening night, the power goes out in a small-town theater.',
    )
    assert.equal(premiere.synopsisLanguage, 'en')
  })

  test('with films, only those, in the given order, recorded as shown', async () => {
    const { ok } = await connect(useFixture())
    const recommendation = await ok('recommend', { attendees: ['dono'] })
    const [first, , third] = recommendation.films

    const output = await ok('billboard', {
      session: recommendation.session.id,
      films: [third.id, first.id],
    })

    assert.equal(output.films, 2)
    assert.deepEqual(
      output.billboard.films.map((f: { position: number; id: string }) => [
        f.position,
        f.id,
      ]),
      [
        [1, third.id],
        [2, first.id],
      ],
    )
    const feedback = await ok('record_feedback', {
      session: recommendation.session.id,
      film: first.id,
    })
    assert.equal(feedback.chosen.shownPosition, 2)
  })
})

describe('answer_billboard', () => {
  test('records the Já vi with a rating and asks to regenerate', async () => {
    const { ok, fixture } = await connect(useFixture())
    const recommendation = await ok('recommend', {
      attendees: ['dono', 'iara'],
    })
    const session = recommendation.session.id
    const [a, b, c] = recommendation.films.map((f: { id: string }) => f.id)
    const text =
      `Marquei aqui:\n#cartaz ${session} v1\nacrescentar: --algo leve\n` +
      `1 ${a} · já vi: iara=8\n2 ${b} · trocar\n3 ${c} · estrelas: 4 · comentário: -- bom\n`

    const output = await ok('answer_billboard', { session, text })

    assert.equal(output.regenerate, true)
    assert.deepEqual(
      output.dropped.map((d: { id: string; cause: string }) => [d.id, d.cause]),
      [
        [a, 'seen'],
        [b, 'swapped'],
      ],
    )
    assert.ok(!output.keep.includes(a) && output.keep.includes(c))
    assert.equal(output.addition, '--algo leve')
    assert.deepEqual(
      output.comments.map((x: { comment: string }) => x.comment),
      ['-- bom'],
    )
    const iara = await fixture.ok(personView('iara'))
    assert.ok(iara.seen.some((v) => v.film === a && v.rating === 4))

    const redone = await ok('recommend', {
      attendees: ['dono', 'iara'],
      session,
      keep: output.keep,
    })
    assert.ok(
      !redone.films.some((f: { id: string }) => f.id === a || f.id === b),
    )
  })

  test('a reply with painel: regenerates with that panel (#495)', async () => {
    const { ok } = await connect(useFixture())
    const first = await ok('recommend', { attendees: ['dono', 'iara'] })
    const session = first.session.id

    const reply = await ok('answer_billboard', {
      session,
      text: `#cartaz ${session} v1\npainel: popularity 5, era 4\n`,
    })
    assert.equal(reply.regenerate, true)
    assert.deepEqual(reply.panel, { popularity: 5, era: 4 })

    await ok('recommend', {
      attendees: ['dono', 'iara'],
      session,
      keep: reply.keep,
      panel: reply.panel,
    })
    const { billboard } = await ok('billboard', { session })
    assert.equal(billboard.version, 2)
    assert.deepEqual(billboard.panel, { popularity: 5, era: 4 })
  })

  test('refills with comments only when the redo includes them', async () => {
    const { ok } = await connect(useFixture())
    const request = { attendees: ['dono'], count: 3 }
    const first = await ok('recommend', request)
    const session = first.session.id
    const [swapped, kept] = first.films
    const reply = await ok('answer_billboard', {
      session,
      text: `#cartaz ${session} v1\n1 ${swapped.id} · trocar\n2 ${kept.id} · comentário: até 90 minutos\n`,
    })

    const redo = await ok('recommend', {
      ...request,
      session,
      keep: reply.keep,
      refillComments: reply.comments.map(
        (note: { comment: string }) => note.comment,
      ),
    })
    assert.ok(redo.films[0].runtimeMinutes <= 90)
    assert.equal(redo.films[1].id, kept.id)
    assert.ok(redo.films[1].runtimeMinutes > 90)

    const later = await ok('recommend', { ...request, session })
    assert.ok(later.films[0].runtimeMinutes > 90)
  })

  test('brings back a film a tag Restrição took out (#538)', async () => {
    const { ok } = await connect(useFixture())
    const request = { attendees: ['dono'], noSad: true }
    const first = await ok('recommend', request)
    const session = first.session.id
    const sad = 'tt9000601'

    const reply = await ok('answer_billboard', {
      session,
      text: `#cartaz ${session} v1\ntrazer: ${sad}\n`,
    })
    assert.deepEqual(reply.bringBack, [sad])
    assert.equal(reply.regenerate, true)

    const redone = await ok('recommend', {
      ...request,
      session,
      keep: reply.keep,
      bringBack: reply.bringBack,
    })
    assert.equal(redone.films.at(-1).id, sad)
    assert.equal(redone.films.length, first.films.length + 1)
  })

  test('a text that is not from the Cartaz is invalid_usage', async () => {
    const { ok, error } = await connect(useFixture())
    const session = (await ok('recommend', { attendees: ['dono'] })).session.id

    const output = await error('answer_billboard', { session, text: 'oi' })

    assert.equal(output.error.code, 'invalid_usage')
  })
})

describe('verify_answer', () => {
  test('gives the lines the Session does not hold', async () => {
    const { ok } = await connect(useFixture())
    const { session } = await ok('recommend', {
      attendees: ['dono', 'teo'],
      by: 'dono',
      count: 1,
    })
    const valid = '- **Teo:** sem fato *(fraca, palpite)*'
    const invalid = '- **Teo:** gosta muito da diretora *(forte, declarado)*'
    const start = 'Você e Teo.\n\n**1. As Horas Lentas** (2021, 1h44)\n'

    assert.deepEqual(
      await ok('verify_answer', { session: session.id, text: start + valid }),
      { valid: true, invalidLines: [] },
    )
    assert.deepEqual(
      await ok('verify_answer', { session: session.id, text: start + invalid }),
      { valid: false, invalidLines: [invalid] },
    )
  })
})
