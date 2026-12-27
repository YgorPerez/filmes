import assert from 'node:assert/strict'
import { panelSliders, readMoods } from '@filmes/engine'
import { describe, test } from 'vite-plus/test'
import { MOODS, PANEL } from '../src/tools/recommendation.ts'
import { useFixture } from '../../engine/test/fixture.ts'
import { makeAnime } from '../../engine/test/make-anime.ts'
import { connect, failureText } from './connect.ts'

describe('recommend', () => {
  type Film = {
    id: string
    title: string
    new?: boolean
    filmLines: Array<{ text: string }>
  }

  const titles = (output: { films: Film[] }) => output.films.map((f) => f.title)

  describe('recommend', () => {
    test('the Painel in the schema is the engine panel, each step named (#503)', async () => {
      const { client, fixture } = await connect(useFixture())
      const { tools } = await client.listTools()
      const panel = tools.find((t) => t.name === 'recommend')!.inputSchema
        .properties!['panel'] as {
        properties: Record<string, { description: string }>
      }
      const sliders = await fixture.ok(panelSliders)

      assert.deepEqual(
        PANEL,
        sliders.map((s) => ({
          name: s.name,
          label: s.label,
          defaultStep: s.defaultStep,
          steps: s.steps.map((step) => step.label),
        })),
      )
      assert.deepEqual(
        Object.keys(panel.properties),
        sliders.map((s) => s.name),
      )
      assert.match(
        panel.properties['popularity']!.description,
        /4 desconhecido, 5 bem desconhecido/,
      )
    })

    test('a step out of 1 to 5 or a slider the Painel lacks is invalid_usage (#503)', async () => {
      const { error } = await connect(useFixture())

      for (const panel of [{ era: 6 }, { era: 0 }, { mood: 2 }]) {
        const refused = await error('recommend', { attendees: ['dono'], panel })
        assert.equal(refused.error.code, 'invalid_usage')
        assert.match(refused.error.message, /vai de 1 a 5|não tem a régua/)
      }
    })

    test('anime is only anime, of the kind asked, and a redo keeps it (#3190)', async () => {
      const { ok, fixture } = await connect(useFixture())
      const [show, film] = ['tt9050702', 'tt9000101'] as const
      makeAnime(fixture, show, film)
      const ids = (output: { films: Film[] }) => output.films.map((f) => f.id)
      const asked = { attendees: ['dono'], unseen: false }

      assert.deepEqual(ids(await ok('recommend', { ...asked, anime: true })), [
        film,
      ])
      const shows = await ok('recommend', {
        ...asked,
        anime: true,
        kind: 'show',
      })
      assert.deepEqual(ids(shows), [show])
      assert.equal(shows.shortfall.anime, true)
      const session = shows.session.id
      assert.deepEqual(ids(await ok('recommend', { ...asked, session })), [
        show,
      ])
      const edit = { session, moods: [], unseen: false }
      assert.deepEqual(ids(await ok('edit_session_request', edit)), [show])
      const off = { ...edit, anime: false, count: 3 }
      assert.ok(ids(await ok('edit_session_request', off)).length > 1)
    })

    test('the Climas in the description are the engine vocabulary', async () => {
      const { client, ok, fixture } = await connect(useFixture())
      const { tools } = await client.listTools()
      const moods = tools.find((t) => t.name === 'recommend')!.inputSchema
        .properties!['moods'] as { description: string }
      const vocabulary = moods.description
        .match(/vocabulário fixo: ([^.]+)\./)![1]!
        .split(', ')
      const engineMoods = await fixture.ok(readMoods)
      assert.deepEqual(vocabulary, MOODS)
      assert.deepEqual(
        engineMoods.map((m) => m.name),
        MOODS,
      )

      const output = await ok('recommend', {
        attendees: ['dono'],
        moods: [...vocabulary, ' épico ', '--sem-ja-visto'],
      })

      assert.deepEqual(output.moods, vocabulary)
      const [warning, dashed] = output.warnings
      assert.ok(warning.startsWith("o Clima 'épico' não está no vocabulário"))
      assert.ok(warning.endsWith(`Os Climas são ${vocabulary.join(', ')}.`))
      assert.ok(
        dashed.startsWith("o Clima '--sem-ja-visto' não está no vocabulário"),
      )
      // A Clima that looks like a flag asks for no Restrição: only the ones
      // on by default, "Só filmes que ninguém viu" (#996) and the Série na
      // ordem (#165).
      assert.deepEqual(Object.keys(output.constraints), [
        'unseen',
        'series_order',
      ])
      assert.ok(Array.isArray(output.films[0].filmLines))
    })

    test('removed lists the sad film with its tag, and exceptions brings it back (#537)', async () => {
      const { ok } = await connect(useFixture())

      const output = await ok('recommend', {
        attendees: ['dono'],
        count: 100,
        noSad: true,
      })
      assert.ok(
        output.removed.some(
          (r: { filmId: string; constraint: string; tag: string }) =>
            r.filmId === 'tt9000601' &&
            r.constraint === 'no_sad' &&
            r.tag === 'sad',
        ),
      )

      const back = await ok('recommend', {
        attendees: ['dono'],
        session: output.session.id,
        noSad: true,
        exceptions: ['tt9000601'],
      })
      assert.ok(titles(back).includes('Pequenos Milagres'))
    })
  })

  describe('recommend with similar (#67, #68)', () => {
    test('similar stays in the Session and noSimilar takes it off', async () => {
      const { ok } = await connect(useFixture())
      const first = await ok('recommend', {
        attendees: ['dono'],
        similar: ['tt9006702'],
      })
      const session = first.session.id

      const second = await ok('recommend', { attendees: ['dono'], session })
      const third = await ok('recommend', {
        attendees: ['dono'],
        session,
        noSimilar: true,
      })

      assert.deepEqual(second.constraints.similar.films, ['tt9006702'])
      assert.equal(second.films[0].id, 'tt9006713')
      assert.equal(third.constraints.similar, undefined)
    })
  })

  describe('recommend with the Série na ordem (#165)', () => {
    test('a mode outside the three is refused before the engine', async () => {
      const { call } = await connect(useFixture())

      assert.match(
        failureText(
          await call('recommend', {
            attendees: ['teo'],
            seriesOrder: 'sometimes',
          }),
        ),
        /seriesOrder/,
      )
    })
  })
})

describe('ask request', () => {
  const ids = (output: { films: ReadonlyArray<{ id: string }> }) =>
    output.films.map((film) => film.id)

  test('recommend and billboard ask for a new request after two all-swapped versions', async () => {
    const { ok } = await connect(useFixture())
    const first = await ok('recommend', { attendees: ['dono'], count: 3 })
    const session = first.session.id
    assert.equal(first.askRequest, undefined)

    const second = await ok('recommend', {
      attendees: ['dono'],
      session,
      swap: ids(first),
    })
    assert.equal(second.askRequest, undefined)
    const third = await ok('recommend', {
      attendees: ['dono'],
      session,
      swap: ids(second),
    })

    assert.equal(third.askRequest, true)
    const shown = await ok('billboard', { session })
    assert.equal(shown.askRequest, true)
  })
})

describe('programs', () => {
  const FRIDAY = {
    name: 'Sexta curta',
    maxDuration: 110,
    language: 'pt',
  }

  describe('a personal Programa', () => {
    test('another Dono does not see it', async () => {
      const fixture = useFixture()
      const bruno = await connect(fixture, 'bruno')
      await bruno.ok('person', { action: 'program_save', program: FRIDAY })
      const vera = await connect(fixture, 'vera')

      const failure = await vera.error('recommend', {
        attendees: ['dono'],
        program: 'Sexta curta',
      })

      assert.equal(failure.error.code, 'unknown_program')
    })

    test('a fixed one removed is hidden for him, until restored', async () => {
      const fixture = useFixture()
      const { ok, error } = await connect(fixture, 'bruno')
      const asked = { attendees: ['dono'], program: 'Encontro' }

      const removed = await ok('person', {
        action: 'program_remove',
        program: { name: 'encontro' },
      })
      const hidden = await error('recommend', asked)
      const vera = await connect(fixture, 'vera')
      await vera.ok('recommend', asked)
      const restored = await ok('person', { action: 'program_restore' })
      await ok('recommend', asked)

      assert.deepEqual(removed, { removed: 'Encontro' })
      assert.equal(hidden.error.code, 'unknown_program')
      assert.deepEqual(restored, { restored: ['Encontro'] })
    })
  })
})

describe('surprise', () => {
  test('draws a film of the list, then “Outro” draws another', async () => {
    const connected = await connect(useFixture())
    const opened = await connected.ok('recommend', {
      attendees: ['dono', 'quim'],
    })
    const session: string = opened.session.id
    const films: string[] = opened.films.map((f: { id: string }) => f.id)

    const first = await connected.ok('surprise', { session })
    assert.ok(films.includes(first.draw.film))
    assert.equal(first.draw.left, films.length - 1)
    const again = await connected.ok('surprise', { session })
    assert.deepEqual(again, first)

    const other = await connected.ok('surprise', {
      session,
      after: [first.draw.film],
    })
    assert.notEqual(other.draw.film, first.draw.film)
    assert.ok(films.includes(other.draw.film))

    const done = await connected.ok('surprise', { session, after: films })
    assert.deepEqual(done, { draw: null })
  })

  test('a Dono who is not among the Presentes is refused', async () => {
    const fixture = useFixture()
    const bruno = await connect(fixture)
    const opened = await bruno.ok('recommend', { attendees: ['dono', 'quim'] })
    const vera = await connect(fixture, 'vera')

    const refused = await vera.error('surprise', { session: opened.session.id })

    assert.equal(refused.error.code, 'invalid_usage')
  })
})

describe('tip', () => {
  test('gives a film with her lines, then “Outra” gives another', async () => {
    const connected = await connect(useFixture())

    const first = await connected.ok('tip', {})
    const again = await connected.ok('tip', {})
    const other = await connected.ok('tip', { after: [first.film.id] })

    assert.equal(first.person, 'bruno')
    assert.match(first.film.id, /^tt\d+$/)
    assert.ok(Array.isArray(first.film.reasons))
    assert.equal(typeof first.film.leftOut, 'number')
    assert.deepEqual(again, first)
    assert.notEqual(other.film.id, first.film.id)
    assert.equal(other.left, first.left - 1)
  })

  test('an anime, when she asks for one (#3189)', async () => {
    const fixture = useFixture()
    makeAnime(fixture, 'tt9050701')
    const connected = await connect(fixture, 'iara')

    const out = await connected.ok('tip', { kind: 'show', anime: true })

    assert.equal(out.film.id, 'tt9050701')
    assert.equal(out.film.anime, true)
    assert.equal(out.left, 0)
  })

  test('a Casa with no Serviço and no Coleção has no Dica', async () => {
    const connected = await connect(useFixture())

    const none = await connected.ok('tip', { household: 'casa-do-bruno' })
    const refused = await connected.error('tip', { mood: 'azul' })

    assert.equal(none.film, null)
    assert.equal(none.left, 0)
    assert.equal(refused.error.code, 'invalid_usage')
  })
})

describe('shelves', () => {
  test("gives the logged-in Pessoa's shelves, Para você first", async () => {
    const c = await connect(useFixture(), 'bruno')

    const out = await c.ok('shelves', {})

    assert.equal(out.person, 'bruno')
    assert.equal(out.shelves[0].key, 'for_you')
    assert.equal(out.shelves[0].title, 'Para você')
    assert.equal(out.shelves[0].films.length, 12)
    const [first] = out.shelves[0].films
    assert.deepEqual(Object.keys(first).sort(), [
      'filmLines',
      'id',
      'leftOut',
      'predicted',
      'reasons',
      'title',
      'year',
    ])
    assert.ok(
      out.shelves.some(
        (s: { key: string; mood?: string }) =>
          s.key === 'mood' && s.mood === 'tenso',
      ),
    )
  })

  test('names another Pessoa', async () => {
    const c = await connect(useFixture(), 'bruno')

    const out = await c.ok('shelves', { person: 'teo' })

    assert.equal(out.person, 'teo')
  })
})
