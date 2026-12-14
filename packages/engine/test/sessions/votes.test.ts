import { describe, expect, test } from 'vite-plus/test'
import {
  castVotes,
  parseYaml,
  readSession,
  personView,
  recommendSession,
  recordFeedback,
  votedBy,
  latestVotes,
  newSinceVote,
  yamlToJson,
  type CastVotes,
  type CastVotesRequest,
  type SessionRecommendation,
  billboardModel,
  matchAmong,
  mostYes,
  nextDeck,
  sessionTonight,
  turnDone,
  turnSize,
  votingRanOut,
  answerPairwise,
  consult,
  decidePairwise,
  pairwiseAnswers,
  pairwiseQuestions,
  personRate,
  rebuild,
  recommend,
} from '../../src/index.ts'
import { doc, useFixture, type Fixture } from '../fixture.ts'
import { weightsWith } from '../recommendation/support.ts'

// Votes

// The Votos of the group swipe (#182): each Presente says yes or no to the
// films of the screen through the Link da Sessão. A no is a Trocar from
// that Presente; there is no Ordem (#1529; the turns are in
// vote-loop.test.ts). Votos are no Fato and never touch taste.

const open = async (fixture: Fixture) => {
  const out = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara'] }),
  )
  const attendees: string[] = front(fixture, out.session.id).attendees
  return {
    id: out.session.id,
    f: out.films.map((film) => film.id),
    attendees,
  }
}

const vote = async (
  fixture: Fixture,
  request: CastVotesRequest,
): Promise<CastVotes> =>
  JSON.parse(JSON.stringify(await fixture.ok(castVotes(request)))) as CastVotes

const redo = async (
  fixture: Fixture,
  session: string,
  keep: readonly string[],
) =>
  JSON.parse(
    JSON.stringify(
      await fixture.ok(
        recommendSession({
          session,
          attendees: ['dono', 'iara'],
          keep: [keep.join(',')],
        }),
      ),
    ),
  ) as SessionRecommendation

const front = (fixture: Fixture, id: string) => {
  const text = fixture.docs.read(doc('sessions', `${id}.md`))
  return yamlToJson(
    parseYaml(text.slice(4, text.indexOf('\n---', 4))),
  ) as Record<string, any>
}

describe('castVotes', () => {
  test('a Presente’s Votos add up over the Session, and no Ordem moves the films (#1529)', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    const first = await vote(fixture, {
      session: id,
      person: 'iara',
      version: 1,
      votes: [
        { film: f[3]!, vote: 'yes' },
        { film: f[0]!, vote: 'yes' },
      ],
    })
    expect(first.regenerate).toBe(false)
    await vote(fixture, {
      session: id,
      person: 'iara',
      version: 1,
      votes: [{ film: f[2]!, vote: 'yes' }],
    })
    const latest = await vote(fixture, {
      session: id,
      person: 'iara',
      version: 1,
      votes: [{ film: f[4]!, vote: 'no' }],
    })
    const redone = await redo(fixture, id, latest.keep)

    const { frontmatter } = await fixture.ok(readSession(id))
    expect([...latestVotes(frontmatter, 'iara')]).toEqual([
      [f[3], 'yes'],
      [f[0], 'yes'],
      [f[2], 'yes'],
      [f[4], 'no'],
    ])
    expect(redone.films.slice(0, 4).map((film) => film.id)).toEqual(
      f.slice(0, 4),
    )
  })
})

describe('castVotes', () => {
  test('yes votes keep the current order without a new version', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    const out = await vote(fixture, {
      session: id,
      person: 'iara',
      version: 1,
      votes: f.toReversed().map((film) => ({ film, vote: 'yes' })),
    })

    expect(out.regenerate).toBe(false)
    expect(out.keep).toEqual(f)
    expect(front(fixture, id).versions).toBeUndefined()
  })
})

describe('castVotes', () => {
  test('a no swaps the film and the rest stays, in screen order', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)

    const out = await vote(fixture, {
      session: id,
      person: 'iara',
      version: 1,
      votes: [
        { film: f[1]!, vote: 'no' },
        { film: f[3]!, vote: 'yes' },
      ],
    })

    expect(out.regenerate).toBe(true)
    expect(out.keep).toEqual([f[0], f[2], f[3], f[4]])
    expect(out.dropped).toEqual([
      expect.objectContaining({ id: f[1], position: 2, cause: 'swapped' }),
    ])
    expect(front(fixture, id).swapped).toEqual([f[1]])
    expect(front(fixture, id).votes).toEqual([
      {
        person: 'iara',
        film: f[1],
        vote: 'no',
        date: '2026-11-20',
      },
      { person: 'iara', film: f[3], vote: 'yes', date: '2026-11-20' },
    ])
  })
})

describe('castVotes', () => {
  test('a vote on a film no longer on the screen is skipped with a warning', async () => {
    const fixture = useFixture()
    const { id, f, attendees } = await open(fixture)
    const owner = attendees.find((p) => p !== 'iara')!
    const first = await vote(fixture, {
      session: id,
      person: owner,
      version: 1,
      votes: [{ film: f[0]!, vote: 'no' }],
    })
    await redo(fixture, id, first.keep)

    const out = await vote(fixture, {
      session: id,
      person: 'iara',
      version: 1,
      votes: [
        { film: f[0]!, vote: 'no' },
        { film: f[2]!, vote: 'no' },
      ],
    })

    expect(out.currentVersion).toBe(2)
    expect(out.dropped.map((d) => d.id)).toEqual([f[2]])
    expect(out.warnings).toEqual([
      `voto em ${f[0]} ignorado: o filme não está mais na tela da versão 2`,
    ])
  })
})

describe('castVotes', () => {
  test('a no still swaps the film after a Presente voted yes on it', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    const ask = (v: 'yes' | 'no') =>
      vote(fixture, {
        session: id,
        person: 'iara',
        version: 1,
        votes: [{ film: f[2]!, vote: v }],
      })
    await ask('yes')
    const latest = await ask('no')
    expect(latest.dropped).toEqual([
      expect.objectContaining({ id: f[2], position: 3, cause: 'swapped' }),
    ])
    expect(front(fixture, id).swapped).toEqual([f[2]])
  })

  test('only a Presente of the current version votes', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)

    const out = await fixture.run(
      castVotes({
        session: id,
        person: 'rosa',
        version: 1,
        votes: [{ film: f[0]!, vote: 'no' }],
      }),
    )

    expect(out.exitCode).toBe(2)
    expect(front(fixture, id).votes).toBeUndefined()
  })

  test('a closed Session takes no vote', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    await fixture.ok(recordFeedback({ session: id, film: f[0]! }))

    const out = await fixture.run(
      castVotes({
        session: id,
        person: 'iara',
        version: 1,
        votes: [{ film: f[1]!, vote: 'no' }],
      }),
    )

    expect(out.output).toMatchObject({ error: { code: 'closed_session' } })
  })
})

describe('castVotes', () => {
  test('votes are no Fato: the Presente’s taste does not change', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    const before = await fixture.ok(personView('iara'))

    await vote(fixture, {
      session: id,
      person: 'iara',
      version: 1,
      votes: [
        { film: f[0]!, vote: 'yes' },
        { film: f[1]!, vote: 'no' },
      ],
    })

    expect(await fixture.ok(personView('iara'))).toEqual(before)
  })

  test('a Nunca mais is her no and a film Veto on her at once (#400)', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)

    const out = await vote(fixture, {
      session: id,
      person: 'iara',
      version: 1,
      votes: [
        { film: f[0]!, vote: 'yes' },
        { film: f[2]!, vote: 'yes' },
      ],
      never: [f[2]!],
    })

    expect(out.regenerate).toBe(true)
    expect(out.dropped).toEqual([
      expect.objectContaining({ id: f[2], cause: 'swapped' }),
    ])
    expect(out.vetoes).toEqual([
      expect.objectContaining({ person: 'iara', film: f[2], new: true }),
    ])
    const { frontmatter } = await fixture.ok(readSession(id))
    expect(latestVotes(frontmatter, 'iara').get(f[2]!)).toBe('no')
    const iara = await fixture.ok(personView('iara'))
    expect(iara.vetoes).toEqual([
      expect.objectContaining({ text: 'nunca mais', target: f[2] }),
    ])
  })

  test('a second Nunca mais keeps her first Veto; a reveria or a film off the screen gets none (#400)', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    const request = {
      session: id,
      person: 'iara',
      version: 1,
      votes: [],
      never: [f[2]!, f[1]!, 'tt0000000'],
      rewatch: [f[1]!],
    }
    await vote(fixture, request)

    const again = await vote(fixture, request)

    expect(again.vetoes).toEqual([
      expect.objectContaining({ person: 'iara', film: f[2], new: false }),
    ])
    expect(again.warnings).toContainEqual(expect.stringContaining('tt0000000'))
    const iara = await fixture.ok(personView('iara'))
    expect(iara.vetoes).toEqual([
      expect.objectContaining({ text: 'nunca mais', target: f[2] }),
    ])
  })

  test('a version the Session does not have, or an unknown Session, is invalid usage', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    const ask = (session: string, version: number) =>
      fixture.run(
        castVotes({
          session,
          person: 'iara',
          version,
          votes: [{ film: f[0]!, vote: 'no' }],
        }),
      )

    expect((await ask(id, 2)).output).toMatchObject({
      error: {
        code: 'invalid_usage',
        message: `a Sessão ${id} não tem a versão 2`,
      },
    })
    expect((await ask('2026-01-01-ninguem', 1)).exitCode).not.toBe(0)
    expect(front(fixture, id).votes).toBeUndefined()
  })
})

describe('castVotes', () => {
  test('votedBy says which films a Presente voted on in any version', async () => {
    const fixture = useFixture()
    const { id, f, attendees } = await open(fixture)
    const owner = attendees.find((p) => p !== 'iara')!
    const first = await vote(fixture, {
      session: id,
      person: 'iara',
      version: 1,
      votes: [
        { film: f[0]!, vote: 'yes' },
        { film: f[1]!, vote: 'no' },
      ],
    })
    await redo(fixture, id, first.keep)
    await vote(fixture, {
      session: id,
      person: owner,
      version: 2,
      votes: [{ film: f[2]!, vote: 'yes' }],
    })

    const { frontmatter } = await fixture.ok(readSession(id))
    expect([...votedBy(frontmatter, 'iara')]).toEqual([f[0], f[1]])
    expect([...votedBy(frontmatter, owner)]).toEqual([f[2]])
  })

  test('latestVotes is a Presente’s latest Voto on each film, over her submissions', async () => {
    const fixture = useFixture()
    const { id, f } = await open(fixture)
    await vote(fixture, {
      session: id,
      person: 'iara',
      version: 1,
      votes: [
        { film: f[0]!, vote: 'yes' },
        { film: f[1]!, vote: 'yes' },
      ],
    })
    await vote(fixture, {
      session: id,
      person: 'iara',
      version: 1,
      votes: [
        { film: f[0]!, vote: 'yes' },
        { film: f[2]!, vote: 'yes' },
      ],
    })

    const { frontmatter } = await fixture.ok(readSession(id))
    expect([...latestVotes(frontmatter, 'iara')]).toEqual([
      [f[0], 'yes'],
      [f[1], 'yes'],
      [f[2], 'yes'],
    ])
    expect(latestVotes(frontmatter, 'ninguem').size).toBe(0)
  })

  test('newSinceVote is what came in after a Presente’s last Voto; nothing before her first', async () => {
    const fixture = useFixture()
    const { id, f, attendees } = await open(fixture)
    const owner = attendees.find((p) => p !== 'iara')!
    const first = await vote(fixture, {
      session: id,
      person: 'iara',
      version: 1,
      votes: [{ film: f[1]!, vote: 'no' }],
    })
    const second = await redo(fixture, id, first.keep)
    const came = second.films
      .map((film) => film.id)
      .filter((x) => !f.includes(x))
    expect(came).toHaveLength(1)

    const read = async () => (await fixture.ok(readSession(id))).frontmatter
    // Iara voted on version 1: the film that came in with version 2 is new
    // to her. The Dono has not voted yet, so nothing is new to her.
    expect([...newSinceVote(await read(), 'iara')]).toEqual(came)
    expect(newSinceVote(await read(), owner).size).toBe(0)

    // Once she votes on version 2, it is no longer new.
    await vote(fixture, {
      session: id,
      person: 'iara',
      version: 2,
      votes: [{ film: came[0]!, vote: 'yes' }],
    })
    expect(newSinceVote(await read(), 'iara').size).toBe(0)
  })

  test('two Presentes’ no in the same version are both swapped; votes off the screen write nothing but still redo', async () => {
    const fixture = useFixture()
    const { id, f, attendees } = await open(fixture)
    const owner = attendees.find((p) => p !== 'iara')!
    const no = (person: string, film: string) =>
      vote(fixture, {
        session: id,
        person,
        version: 1,
        votes: [{ film, vote: 'no' }],
      })
    await no('iara', f[3]!)
    await no(owner, f[1]!)
    const before = front(fixture, id)

    const off = await no('iara', 'tt0000001')

    expect(before.swapped).toEqual([f[1], f[3]].toSorted())
    expect(front(fixture, id)).toEqual(before)
    // Nobody redid the Session after those no: this post does.
    expect(off.regenerate).toBe(true)
    expect(off.keep).toEqual([f[0], f[2], f[4]])
  })
})

// Vote loop

// The voting loop (#1529): each Presente is dealt a turn of the list's
// size, which starts with the films the others said yes to and is filled
// with films nobody voted on, in the screen's order. Her turn ends once she
// answered every film and gave a yes; with only nãos she gets more. It
// loops until the match; with no match when the films run out, the film
// with the most yes wins. There is no Ordem.

const voteLoopOpen = async (
  fixture: Fixture,
  attendees = ['dono', 'iara', 'teo'],
  count?: number,
) => {
  const out = await fixture.ok(
    recommendSession({ attendees, ...(count !== undefined && { count }) }),
  )
  const model = await fixture.ok(billboardModel({ session: out.session.id }))
  return {
    id: out.session.id,
    f: out.films.map((film) => film.id),
    owner: model.attendees.find((p) => p.slug !== 'iara' && p.slug !== 'teo')!
      .slug,
  }
}

const voteLoopVote = (
  fixture: Fixture,
  session: string,
  person: string,
  yes: ReadonlyArray<string>,
  no: ReadonlyArray<string> = [],
  deck?: ReadonlyArray<string>,
): Promise<CastVotes> =>
  fixture.ok(
    castVotes({
      session,
      person,
      version: 1,
      votes: [
        ...yes.map((film) => ({ film, vote: 'yes' as const })),
        ...no.map((film) => ({ film, vote: 'no' as const })),
      ],
      ...(deck !== undefined && { deck }),
    }),
  )

const frontOf = async (fixture: Fixture, id: string) =>
  (await fixture.ok(readSession(id))).frontmatter

const ids = (deck: ReadonlyArray<{ readonly id: string }>) =>
  deck.map((film) => film.id)

describe('the voting loop', () => {
  test('a turn has the size of the list asked', async () => {
    const fixture = useFixture()
    const five = await voteLoopOpen(fixture)
    expect(turnSize(await frontOf(fixture, five.id))).toBe(5)
    const three = await voteLoopOpen(fixture, ['dono', 'iara'], 3)
    expect(turnSize(await frontOf(fixture, three.id))).toBe(3)
  })

  test('the first deck is the screen; the next one starts with the others’ yes', async () => {
    const fixture = useFixture()
    const { id, f } = await voteLoopOpen(fixture)
    expect(ids(nextDeck(await frontOf(fixture, id), 'teo'))).toEqual(f)

    await voteLoopVote(fixture, id, 'iara', [f[1]!, f[3]!])
    const front = await frontOf(fixture, id)
    const deck = nextDeck(front, 'teo')
    expect(ids(deck)).toEqual([f[1], f[3], f[0], f[2], f[4]])
    expect(deck.map((film) => film.yes)).toEqual([
      ['iara'],
      ['iara'],
      [],
      [],
      [],
    ])
    // Her own next round: only what she has not voted on.
    expect(ids(nextDeck(front, 'iara'))).toEqual([f[0], f[2], f[4]])
  })

  test('a não takes the film out of every deck, and the redo fills the turn', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await voteLoopOpen(fixture)
    const out = await voteLoopVote(fixture, id, 'iara', [f[1]!], [f[0]!])
    const redone = await fixture.ok(
      recommendSession({
        session: id,
        attendees: [owner, 'iara', 'teo'],
        keep: [out.keep.join(',')],
      }),
    )
    const fresh = redone.films
      .map((film) => film.id)
      .find((x) => !f.includes(x))
    const deck = ids(nextDeck(await frontOf(fixture, id), 'teo'))
    expect(deck).toHaveLength(5)
    expect(deck[0]).toBe(f[1])
    expect(deck).not.toContain(f[0])
    expect(deck).toContain(fresh)
  })
})

describe('the voting loop, the end of a turn', () => {
  test('her turn ends with every film answered and a yes; only nãos ask for more', async () => {
    const fixture = useFixture()
    const { id, f } = await voteLoopOpen(fixture)
    const deck = f.slice(0, 2)
    const nos = await voteLoopVote(fixture, id, 'iara', [], deck, deck)
    expect(nos.turnDone).toBe(false)
    const half = await voteLoopVote(
      fixture,
      id,
      'teo',
      [f[2]!],
      [],
      f.slice(2, 4),
    )
    expect(half.turnDone).toBe(false)
    const done = await voteLoopVote(
      fixture,
      id,
      'teo',
      [f[3]!],
      [],
      f.slice(2, 4),
    )
    expect(done.turnDone).toBe(true)

    expect(turnDone([], { votes: [] })).toBe(false)
    expect(
      turnDone([f[0]!], {
        votes: [{ film: f[0]!, vote: 'yes' }],
        seen: [f[0]!],
      }),
    ).toBe(false)
  })

  test('it loops until a film has every Presente’s yes: the match', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await voteLoopOpen(fixture)
    expect((await voteLoopVote(fixture, id, 'iara', [f[2]!])).match).toBeNull()
    expect((await voteLoopVote(fixture, id, 'teo', [f[2]!])).match).toBeNull()
    expect(ids(nextDeck(await frontOf(fixture, id), owner))[0]).toBe(f[2])

    const last = await voteLoopVote(fixture, id, owner, [f[2]!])
    expect(last.match?.film).toBe(f[2])
    expect(nextDeck(await frontOf(fixture, id), 'iara')).toEqual([])
  })
})

describe('the voting loop, when it ends', () => {
  test('with no match when the films run out, the most yes wins, a tie by the screen', async () => {
    const fixture = useFixture()
    const { id, f, owner } = await voteLoopOpen(fixture)
    await voteLoopVote(fixture, id, 'iara', f)
    await voteLoopVote(fixture, id, 'teo', [f[0]!, f[1]!], f.slice(2))
    const front = await frontOf(fixture, id)

    // The Dono is away from the phone: the two here ran out.
    expect(votingRanOut(front, ['iara', 'teo'])).toBe(true)
    expect(votingRanOut(front)).toBe(false)
    expect(ids(nextDeck(front, owner))).toEqual([f[0], f[1]])
    expect(mostYes(front, ['iara', 'teo'])?.id).toBe(f[0])

    const tonight = await fixture.ok(sessionTonight(id))
    expect(tonight?.film).toBe(f[0])
  })

  test('the match of the Presentes here is the first film all of them said yes to', async () => {
    const fixture = useFixture()
    const { id, f } = await voteLoopOpen(fixture)
    await voteLoopVote(fixture, id, 'iara', [f[1]!, f[3]!])
    await voteLoopVote(fixture, id, 'teo', [f[3]!, f[1]!])
    const front = await frontOf(fixture, id)
    // The Dono is away: the two here agree on f[1], the first of the screen.
    expect(matchAmong(front, ['iara', 'teo'])).toBe(f[1])
    expect(matchAmong(front, ['iara', 'teo', 'dono'])).toBeUndefined()
    expect(matchAmong(front, [])).toBeUndefined()
  })

  test('the suggestion is the film with the most yes, not the first with one', async () => {
    const fixture = useFixture()
    const { id, f } = await voteLoopOpen(fixture)
    await voteLoopVote(fixture, id, 'iara', [f[0]!, f[3]!])
    await voteLoopVote(fixture, id, 'teo', [f[3]!])

    expect((await fixture.ok(sessionTonight(id)))?.film).toBe(f[3])
  })
})

// Pairwise

// Perguntas par a par [pairwise questions] (#181): a Presente answers "which
// of the two did you like more?" through the Link da Sessão. The pairs come
// from the films she has no Já visto for, by the entropy of their MovieLens
// ratings times the log of how many there are (Rashid et al. 2002), then by
// IMDb votes; the answers wait in the Session until the Dono records them
// (the chosen film a weak Nota, the other a Já visto) or discards them.

const pairwiseOpen = async (fixture: Fixture) =>
  (
    await fixture.ok(
      recommendSession({ attendees: ['dono', 'teo', 'quim'], count: 2 }),
      {},
      { owner: 'bruno' },
    )
  ).session.id

const pairwiseIds = (
  pairs: ReadonlyArray<readonly [{ id: string }, { id: string }]>,
) => pairs.map(([a, b]) => [a.id, b.id])

const rows = async (fixture: Fixture, sql: string) =>
  (await fixture.ok(consult(sql))).rows

describe('pairwise film eligibility', () => {
  test('asks about the most informative films the Presente has not seen, adults never', async () => {
    const fixture = useFixture()
    const session = await pairwiseOpen(fixture)

    const teo = await fixture.ok(pairwiseQuestions({ session, person: 'teo' }))
    expect(teo.answered).toBe(0)
    expect(await fixture.ok(pairwiseAnswers(session))).toEqual([])
    // `[pairwise] pairs` of `config/weights.toml`.
    expect(teo.pairs).toHaveLength(10)
    expect(pairwiseIds(teo.pairs).slice(0, 4)).toEqual([
      ['tt9000201', 'tt9000101'],
      ['tt9000702', 'tt9000105'],
      ['tt9000601', 'tt9000202'],
      // Past the MovieLens films, by IMDb votes.
      ['tt9000701', 'tt9000103'],
    ])
    const asked = pairwiseIds(teo.pairs).flat()
    expect(new Set(asked).size).toBe(asked.length)
    expect(asked).not.toContain('tt9000301')
    expect(teo.pairs[0]![0]).toEqual({
      id: 'tt9000201',
      title: 'Ponte Aérea',
      year: 2016,
    })

    const quim = await fixture.ok(
      pairwiseQuestions({ session, person: 'quim' }),
    )
    expect(pairwiseIds(quim.pairs)[0]).toEqual(['tt9000101', 'tt9000702'])
    for (const seen of ['tt9000201', 'tt9000102', 'tt9000501', 'tt9000401'])
      expect(pairwiseIds(quim.pairs).flat()).not.toContain(seen)
  })

  test('never asks about a Série de TV, however many votes it has (#507)', async () => {
    const fixture = useFixture()
    const session = await pairwiseOpen(fixture)

    const teo = await fixture.ok(
      pairwiseQuestions({ session, person: 'teo' }),
      weightsWith(fixture, 'pairs = 10', 'pairs = 40'),
    )

    const asked = pairwiseIds(teo.pairs).flat()
    expect(asked.length).toBeGreaterThan(20)
    for (const show of ['tt9050701', 'tt9050702', 'tt9050703'])
      expect(asked).not.toContain(show)
  })
})

describe('pairwise question count', () => {
  test('asks as many pairs as `[pairwise] pairs` says', async () => {
    const fixture = useFixture()
    const session = await pairwiseOpen(fixture)

    const teo = await fixture.ok(
      pairwiseQuestions({ session, person: 'teo' }),
      weightsWith(fixture, 'pairs = 10', 'pairs = 3'),
    )
    expect(pairwiseIds(teo.pairs)).toEqual([
      ['tt9000201', 'tt9000101'],
      ['tt9000702', 'tt9000105'],
      ['tt9000601', 'tt9000202'],
    ])
  })
})

describe('pairwiseQuestions', () => {
  test('only for a Presente with fewer Notas than `min_ratings`: a guest or someone new', async () => {
    const fixture = useFixture()
    const session = await pairwiseOpen(fixture)
    const fewer = weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 5')
    const asked = async (person: string) =>
      (await fixture.ok(pairwiseQuestions({ session, person }), fewer)).pairs

    // Bruno has 11 Notas, his own scale; Quim has 4 and Teo none.
    expect(await asked('bruno')).toEqual([])
    expect(await asked('quim')).toHaveLength(10)
    expect(await asked('teo')).toHaveLength(10)
  })

  test('only for a Presente of an open Session', async () => {
    const fixture = useFixture()
    const session = await pairwiseOpen(fixture)

    const stranger = await fixture.run(
      pairwiseQuestions({ session, person: 'vera' }),
    )
    expect(stranger.exitCode).not.toBe(0)

    await fixture.ok(
      recordFeedback({ session, film: null }),
      {},
      { owner: 'bruno' },
    )
    const closed = await fixture.run(
      pairwiseQuestions({ session, person: 'teo' }),
    )
    expect(closed.output).toMatchObject({ error: { code: 'closed_session' } })
  })
})

describe('answerPairwise', () => {
  test('keeps each answer in the Session and moves to the next pair', async () => {
    const fixture = useFixture()
    const session = await pairwiseOpen(fixture)

    expect(
      await fixture.ok(
        answerPairwise({
          session,
          person: 'teo',
          films: ['tt9000201', 'tt9000101'],
          choice: 'tt9000101',
        }),
      ),
    ).toEqual({ answered: 1 })
    await fixture.ok(
      answerPairwise({
        session,
        person: 'teo',
        films: ['tt9000702', 'tt9000105'],
        choice: null,
      }),
    )

    const next = await fixture.ok(pairwiseQuestions({ session, person: 'teo' }))
    expect(next.answered).toBe(2)
    expect(next.pairs).toHaveLength(10 - 2)
    expect(pairwiseIds(next.pairs)[0]).toEqual(['tt9000601', 'tt9000202'])
    // Another Presente's questions do not move.
    const quim = await fixture.ok(
      pairwiseQuestions({ session, person: 'quim' }),
    )
    expect(quim.answered).toBe(0)
    // Nothing is taste yet: no Nota, no Já visto.
    expect(
      await rows(
        fixture,
        "SELECT filme_id FROM ja_vistos WHERE pessoa = 'teo'",
      ),
    ).toEqual([])
  })
})

describe('answerPairwise', () => {
  test('refuses a pair it did not ask and a choice outside the pair', async () => {
    const fixture = useFixture()
    const session = await pairwiseOpen(fixture)
    const answer = (films: readonly [string, string], choice: string | null) =>
      fixture.run(answerPairwise({ session, person: 'teo', films, choice }))

    for (const refused of [
      await answer(['tt9000201', 'tt9000702'], 'tt9000201'),
      await answer(['tt9000201', 'tt9000101'], 'tt9000702'),
    ])
      expect(refused.output).toMatchObject({
        error: { code: 'invalid_usage' },
      })
    expect((await answer(['tt9000101', 'tt9000201'], null)).exitCode).toBe(0)
    expect(
      (await answer(['tt9000201', 'tt9000101'], 'tt9000201')).output,
    ).toMatchObject({ error: { code: 'invalid_usage' } })
  })
})

/** A Session where Teo answered three pairs and Quim one. */
const answered = async (fixture: Fixture) => {
  const session = await pairwiseOpen(fixture)
  for (const [films, choice] of [
    [['tt9000201', 'tt9000101'], 'tt9000101'],
    [['tt9000702', 'tt9000105'], null],
    [['tt9000601', 'tt9000202'], 'tt9000601'],
  ] as const)
    await fixture.ok(answerPairwise({ session, person: 'teo', films, choice }))
  await fixture.ok(
    answerPairwise({
      session,
      person: 'quim',
      films: ['tt9000101', 'tt9000702'],
      choice: 'tt9000702',
    }),
  )
  return session
}

/** The Dono records Teo's answers. */
const decideTeo = (fixture: Fixture, session: string) =>
  fixture.ok(
    decidePairwise({ session, person: 'teo', record: true }),
    {},
    { owner: 'bruno' },
  )

describe('decidePairwise', () => {
  test('lists the answers that wait for the Dono, by Presente', async () => {
    const fixture = useFixture()
    const session = await answered(fixture)

    expect(await fixture.ok(pairwiseAnswers(session))).toEqual([
      {
        person: 'teo',
        name: 'Teo',
        groups: [],
        answers: [
          {
            chosen: {
              id: 'tt9000101',
              title: 'O Farol de Areia',
              year: 2012,
            },
            other: { id: 'tt9000201', title: 'Ponte Aérea', year: 2016 },
          },
          {
            chosen: {
              id: 'tt9000601',
              title: 'Pequenos Milagres',
              year: 2019,
            },
            other: { id: 'tt9000202', title: 'O Último Bonde', year: 2019 },
          },
        ],
        seen: [],
      },
      {
        person: 'quim',
        name: 'Quim',
        groups: [],
        answers: [
          {
            chosen: {
              id: 'tt9000702',
              title: 'A Última Estação',
              year: 2018,
            },
            other: { id: 'tt9000101', title: 'O Farol de Areia', year: 2012 },
          },
        ],
        seen: [],
      },
    ])
  })
})

describe('decidePairwise', () => {
  test("the Dono's yes makes the chosen film a weak Nota and the other a Já visto", async () => {
    const fixture = useFixture()
    const session = await answered(fixture)
    // Rated meanwhile: her own Nota stays the one that counts.
    await fixture.ok(
      personRate({
        person: 'teo',
        ratings: [{ film: 'tt9000202', rating: 10 }],
      }),
    )

    expect(await decideTeo(fixture, session)).toEqual({
      person: 'teo',
      added: 3,
    })
    const source = `perguntas par a par ${session}`
    expect(
      await rows(
        fixture,
        `SELECT j.filme_id, n.nota, j.fonte FROM ja_vistos j
         LEFT JOIN notas n ON n.fato_id = j.fato_id
         WHERE j.pessoa = 'teo' ORDER BY j.filme_id`,
      ),
    ).toEqual([
      ['tt9000101', 3.5, source],
      ['tt9000201', null, source],
      ['tt9000202', 5, 'notas no site'],
      ['tt9000601', 3.5, source],
    ])
    // Only Quim's answers still wait; Teo's count as asked.
    expect(
      (await fixture.ok(pairwiseAnswers(session))).map((a) => a.person),
    ).toEqual(['quim'])
    expect(
      (await fixture.ok(pairwiseQuestions({ session, person: 'teo' })))
        .answered,
    ).toBe(3)
    // Nothing waits any more: deciding again writes nothing.
    expect(await decideTeo(fixture, session)).toEqual({
      person: 'teo',
      added: 0,
    })

    // The Nota reaches other films with weak Força, through the director.
    // (The answered films themselves carry the Já visto, strong against.)
    const { films } = await fixture.ok(
      recommend({ attendees: ['teo'], count: 50 }),
    )
    const fromAnswers = films.flatMap((film) =>
      (film.evidence['teo'] ?? []).filter(
        (e) => e.source === source && e.contribution > 0,
      ),
    )
    expect(fromAnswers.length).toBeGreaterThan(0)
    for (const evidence of fromAnswers) expect(evidence.strength).toBe('weak')
  })
})

describe('decidePairwise', () => {
  test('a Nota from an answer stays weak in favour, whatever its percentile', async () => {
    const fixture = useFixture()
    const session = await answered(fixture)
    // Six low Notas: on her own scale (minimum 5), a 3,5 is her top 20%,
    // moderate in favour; an answer only says which of two she liked more.
    await fixture.ok(
      personRate({
        person: 'teo',
        ratings: [
          { film: 'tt9000301', rating: 2 },
          { film: 'tt9000302', rating: 2 },
          { film: 'tt9000303', rating: 3 },
          { film: 'tt9000401', rating: 3 },
          { film: 'tt9000402', rating: 4 },
          { film: 'tt9000403', rating: 4 },
        ],
      }),
    )
    await decideTeo(fixture, session)
    // From her file: the Nota keeps its mark, whatever the Fonte says.
    await fixture.ok(rebuild)

    const source = `perguntas par a par ${session}`
    const { films } = await fixture.ok(
      recommend({ attendees: ['teo'], count: 50 }),
      weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 5'),
    )
    const evidence = films.flatMap((film) => film.evidence['teo'] ?? [])
    // The seeds on other films; the answered films carry the Já visto.
    const seeds = evidence.filter(
      (e) => e.source === source && e.text !== 'já viu',
    )
    expect(seeds.length).toBeGreaterThan(0)
    for (const seed of seeds) {
      expect(seed.strength).toBe('weak')
      expect(seed.contribution).toBeGreaterThan(0)
    }
    // Nor is it a Nota alta for the aggregated metadata: those lines name
    // her own top Notas, never an answered film.
    const high = evidence.filter((e) => e.text.includes('nota alta'))
    expect(high.length).toBeGreaterThan(0)
    for (const line of high) {
      expect(line.text).not.toContain('O Farol de Areia')
      expect(line.text).not.toContain('Pequenos Milagres')
    }
  })
})

describe('decidePairwise', () => {
  test('a Nota from an answer stays out of her scale: her other Notas read the same', async () => {
    const fixture = useFixture()
    const session = await answered(fixture)
    // Six Notas of her own (minimum 5): her 3 is her median, weak in
    // favour. The two answers' 3,5 would put it at her 37th percentile,
    // against the film.
    await fixture.ok(
      personRate({
        person: 'teo',
        ratings: [
          { film: 'tt9000301', rating: 4 },
          { film: 'tt9000302', rating: 4 },
          { film: 'tt9000303', rating: 6 },
          { film: 'tt9000401', rating: 6 },
          { film: 'tt9000402', rating: 8 },
          { film: 'tt9000403', rating: 8 },
        ],
      }),
    )
    await decideTeo(fixture, session)

    const { films } = await fixture.ok(
      recommend({ attendees: ['teo'], count: 50 }),
      weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 5'),
    )
    const threes = films.flatMap((film) =>
      (film.evidence['teo'] ?? []).filter((e) =>
        e.text.startsWith('deu 6 de 10 a'),
      ),
    )
    expect(threes.length).toBeGreaterThan(0)
    for (const seed of threes) {
      expect(seed.strength).toBe('weak')
      expect(seed.contribution).toBeGreaterThan(0)
    }
  })
})

describe('decidePairwise', () => {
  test('a Nota from an answer decays with age, like any Nota', async () => {
    const fixture = useFixture()
    const session = await answered(fixture)
    await decideTeo(fixture, session)

    const source = `perguntas par a par ${session}`
    const seeds = async (today?: string) =>
      new Map(
        (
          await fixture.ok(
            recommend({ attendees: ['teo'], count: 50 }),
            today === undefined ? {} : { FILMES_HOJE: today },
          )
        ).films.flatMap((film) =>
          (film.evidence['teo'] ?? [])
            .filter((e) => e.source === source && e.contribution > 0)
            .map((e) => [`${film.id} ${e.text}`, e] as const),
        ),
      )
    const now = await seeds()
    const later = await seeds('2036-11-20')
    expect(now.size).toBeGreaterThan(0)
    for (const [key, evidence] of now) {
      const aged = later.get(key)
      expect(aged?.strength).toBe('weak')
      expect(aged!.contribution).toBeLessThan(evidence.contribution)
    }
  })

  test("the Dono's no drops the answers and writes no taste", async () => {
    const fixture = useFixture()
    const session = await answered(fixture)

    expect(
      await fixture.ok(
        decidePairwise({ session, person: 'quim', record: false }),
        {},
        { owner: 'bruno' },
      ),
    ).toEqual({ person: 'quim', added: 0 })
    expect(
      (await fixture.ok(pairwiseAnswers(session))).map((a) => a.person),
    ).toEqual(['teo'])
    expect(
      await rows(
        fixture,
        "SELECT filme_id FROM ja_vistos WHERE pessoa = 'quim' AND fonte LIKE 'perguntas%'",
      ),
    ).toEqual([])
  })
})
