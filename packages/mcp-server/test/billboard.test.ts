import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { loveHelena } from '../../engine/test/recommendation/support.ts'
import { connect } from './connect.ts'
import { RECORDINGS } from '../../engine/test/sources/support.ts'
import { childBirthYearSet } from '@filmes/engine'

describe('billboard', () => {
  describe('billboard', () => {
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
  })

  describe('answer_billboard', () => {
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

    test('a text that is not from the Cartaz is invalid_usage', async () => {
      const { ok, error } = await connect(useFixture())
      const session = (await ok('recommend', { attendees: ['dono'] })).session
        .id

      const output = await error('answer_billboard', { session, text: 'oi' })

      assert.equal(output.error.code, 'invalid_usage')
    })
  })

  describe('verify_answer', () => {
    test('gives the lines the Session does not hold', async () => {
      const fixture = useFixture()
      await loveHelena(fixture)
      const { ok } = await connect(fixture)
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
        await ok('verify_answer', {
          session: session.id,
          text: start + invalid,
        }),
        {
          valid: false,
          invalidLines: [invalid],
        },
      )
    })
  })
})

describe('watch providers', () => {
  const TMDB = {
    FILMES_TMDB_CHAVE: 'chave-de-teste',
    FILMES_GRAVACOES: RECORDINGS,
  }

  interface Film {
    readonly id: string
    readonly watchProviders?: {
      readonly link: string | null
      readonly flatrate: ReadonlyArray<{ readonly name: string }>
      readonly rent: ReadonlyArray<{ readonly name: string }>
    }
  }

  const byFilm = (films: ReadonlyArray<Film>) =>
    new Map(films.map((film) => [film.id, film.watchProviders]))

  describe('where to watch', () => {
    test('each film of the Recomendação carries them too, and no film TMDB does not know', async () => {
      const fixture = useFixture()
      await loveHelena(fixture)
      const { ok } = await connect(fixture, null, TMDB)

      const recommendation = await ok('recommend', { attendees: ['dono'] })

      const providers = byFilm(recommendation.films)
      assert.deepEqual(
        providers.get('tt9000104')?.rent.map((p) => p.name),
        ['Google Play Filmes', 'Apple TV'],
      )
      const unknown = (recommendation.films as ReadonlyArray<Film>).filter(
        (f) => !['tt9000104', 'tt9000105', 'tt9000203'].includes(f.id),
      )
      assert.ok(unknown.length > 0)
      for (const film of unknown) assert.equal('watchProviders' in film, false)
    })
  })

  describe('só o que temos (#496)', () => {
    test('recommend with onlyOurs keeps only what the services have', async () => {
      const { ok } = await connect(useFixture(), null, TMDB)

      const recommendation = await ok('recommend', {
        attendees: ['dono'],
        onlyOurs: { services: [8] },
      })

      assert.deepEqual(
        (recommendation.films as ReadonlyArray<Film>).map((f) => f.id),
        ['tt9000104'],
      )
      assert.deepEqual(recommendation.constraints.only_ours.services, [8])
    })
  })
})

describe('child age', () => {
  test('person shows the age, and recommend applies it', async () => {
    const fixture = useFixture()
    await fixture.ok(childBirthYearSet({ person: 'teo', birthYear: 2016 }))
    const c = await connect(fixture)

    const view = await c.ok('person', { action: 'view', person: 'teo' })
    assert.equal(view.birthYear, 2016)
    assert.equal(view.childAge, 9)

    const auto = await c.ok('recommend', {
      attendees: ['dono', 'teo'],
      count: 3,
    })
    assert.equal(auto.constraints.child.age, 9)
    assert.ok(auto.constraints.child.removed > 0)

    const off = await c.ok('recommend', {
      attendees: ['dono', 'teo'],
      count: 3,
      child: false,
      request: 'hoje sem limite',
    })
    assert.equal(off.constraints.child.off, true)
  })
})
