import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'vite-plus/test'
import { doc, useFixture, type Fixture } from '../../engine/test/fixture.ts'
import { loveHelena } from '../../engine/test/recommendation/support.ts'
import { connect } from './connect.ts'
import { RECORDINGS } from '../../engine/test/sources/support.ts'
import { childBirthYearSet, signIn } from '@filmes/engine'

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

  describe('the reasons with their numbers (#3827)', () => {
    type Reasons = {
      person: string
      reasons: { text: string; against?: true }[]
      leftOut: number
    }
    type Film = {
      id: string
      position: number
      title: string
      reasons?: Reasons[]
      lines?: { text: string; people: string[]; source?: string }[]
      filmLines?: { text: string; source?: string }[]
      coverage: { withoutFact: string[] }
    }
    const NAMES: Record<string, string> = { bruno: 'Você', iara: 'Iara' }

    const night = async (fixture: Fixture) => {
      await loveHelena(fixture)
      const bruno = await connect(fixture, 'bruno')
      const out = await bruno.ok('recommend', {
        attendees: ['bruno', 'iara'],
        count: 5,
      })
      return { bruno, out, session: out.session.id as string }
    }

    /** The answer the instructions ask for, every reason quoted. */
    const answerOf = (films: Film[], names = NAMES) =>
      films
        .map(({ position, title, reasons = [], filmLines = [] }) =>
          [
            `### ${position}. ${title}`,
            '',
            ...reasons.flatMap(({ person, reasons: hers }) =>
              hers.map(
                ({ text, against }) =>
                  `- **${names[person]}:** ${text}${against ? ' *(pesa contra)*' : ''}`,
              ),
            ),
            ...filmLines.map(
              ({ text, source }) =>
                `- **Filme:** ${text}${source ? ` (${source})` : ''}`,
            ),
            '',
            '---',
          ].join('\n'),
        )
        .join('\n\n')

    test('each tool gives at most three a side, with how many are left out, and no Força', async () => {
      const { bruno, out, session } = await night(useFixture())
      const { billboard } = await bruno.ok('billboard', { session })
      const redone = await bruno.ok('edit_attendees', {
        session,
        attendees: ['bruno', 'iara'],
      })
      const tip = await bruno.ok('tip', {})
      const { shelves } = await bruno.ok('shelves', {})

      const films: Film[] = [...out.films, ...billboard.films, ...redone.films]
      const all = [
        ...films.flatMap((film) => film.reasons ?? []),
        tip.film as Reasons,
        ...shelves.flatMap((shelf: { films: Reasons[] }) => shelf.films),
      ]
      assert.ok(all.some(({ reasons }) => reasons.length > 0))
      for (const { reasons, leftOut } of all) {
        const against = reasons.filter(
          (r: { against?: true }) => r.against,
        ).length
        assert.ok(against <= 3 && reasons.length - against <= 3)
        assert.ok(leftOut >= 0)
      }
      for (const given of [films, tip, shelves])
        assert.doesNotMatch(JSON.stringify(given), /"strength"/u)
    })

    test('past three a side, a Presente’s reasons are counted, not given', async () => {
      const fixture = useFixture()
      const { bruno, session } = await night(fixture)
      const file = doc('sessions', `${session}.md`)
      const [first] = /^ {5}- Motivo: .*$/mu.exec(fixture.docs.read(file))!
      const five = [1, 2, 3, 4, 5].map((n) =>
        first.replace('- Motivo: ', `- Motivo: ${n}x `),
      )
      fixture.docs.write(
        file,
        fixture.docs.read(file).replace(first, five.join('\n')),
      )

      const { billboard } = await bruno.ok('billboard', { session })

      const cut = (billboard.films as Film[])
        .flatMap((film) => film.reasons ?? [])
        .find(({ reasons }) => reasons.some(({ text }) => text.includes('1x ')))
      assert.equal(cut?.reasons.filter(({ against }) => !against).length, 3)
      assert.ok(cut.leftOut >= 2)
    })

    test('a Conta that may not see the Session gets no reason from it', async () => {
      const fixture = useFixture()
      const { session } = await night(fixture)
      const ana = await fixture.ok(
        signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
      )
      assert.ok(ana.kind === 'account')
      const as = await connect(
        fixture,
        ana.login.person,
        {},
        { account: ana.account },
      )

      for (const [tool, input] of [
        ['billboard', { session }],
        ['verify_answer', { session, text: 'oi' }],
        ['edit_attendees', { session, attendees: ['dono'] }],
      ] as const)
        assert.equal(
          (await as.error(tool, input)).error.code,
          'unknown_session',
        )
      for (const tool of ['tip', 'shelves'])
        assert.equal(
          (await as.error(tool, { person: 'bruno' })).error.code,
          'unknown_person',
        )
    })

    test('verify_answer takes every reason as the tools give it, and none under another name or with another number', async () => {
      const { bruno, out, session } = await night(useFixture())
      const { billboard } = await bruno.ok('billboard', { session })
      const verify = (text: string) =>
        bruno.ok('verify_answer', { session, text })

      for (const films of [out.films, billboard.films] as Film[][]) {
        const text = answerOf(films)
        assert.match(text, /\*\*Você:\*\* Você deu/u)
        assert.match(text, /\*\*Iara:\*\*/u)
        assert.deepEqual(await verify(text), { valid: true, invalidLines: [] })
      }
      const swapped = answerOf(out.films, { bruno: 'Iara', iara: 'Você' })
      assert.equal((await verify(swapped)).valid, false)
      const changed = answerOf(out.films).replace(
        /(Você deu (?:nota a )?)(\d+)/u,
        (_whole, lead: string, n: string) => `${lead}${Number(n) + 1}`,
      )
      assert.equal((await verify(changed)).invalidLines.length, 1)
    })

    test('a Session saved before them gives its lines, and an answer from them is valid', async () => {
      const fixture = useFixture()
      const { bruno, session } = await night(fixture)
      const file = doc('sessions', `${session}.md`)
      fixture.docs.write(
        file,
        fixture.docs
          .read(file)
          .split('\n')
          .filter((line) => !line.startsWith('     - Motivo: '))
          .join('\n'),
      )
      const { billboard } = await bruno.ok('billboard', { session })
      const films = billboard.films as Film[]
      assert.ok(films.every(({ reasons }) => reasons === undefined))
      const quoted = films.flatMap(({ position, title, lines = [] }) => [
        `### ${position}. ${title}`,
        '',
        ...lines.map(
          ({ text, people, source }) =>
            `- **${people.map((slug) => NAMES[slug]).join(' e ')}:** ${text}${source ? ` (${source})` : ''}`,
        ),
        '',
        '---',
      ])
      assert.ok(quoted.some((line) => line.startsWith('- **')))
      assert.deepEqual(
        await bruno.ok('verify_answer', { session, text: quoted.join('\n') }),
        { valid: true, invalidLines: [] },
      )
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

  const knownToTmdb = (id: string) => {
    const lookup = join(RECORDINGS, 'tmdb', `find-${id}-pt-BR.json`)
    if (!existsSync(lookup)) return false
    const result = JSON.parse(readFileSync(lookup, 'utf8'))
    assert.ok(result && typeof result === 'object' && 'movie_results' in result)
    assert.ok(Array.isArray(result.movie_results))
    return result.movie_results.length > 0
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
      let unknown = 0
      for (const film of recommendation.films as ReadonlyArray<Film>) {
        const known = knownToTmdb(film.id)
        if (!known) unknown++
        assert.equal('watchProviders' in film, known, film.id)
      }
      assert.ok(unknown > 0)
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
