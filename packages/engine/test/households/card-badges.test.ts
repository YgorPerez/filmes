import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import {
  personState,
  personVeto,
  tvSession,
  tvShelves,
  tvWatched,
} from '../../src/index.ts'
import { type Fixture, useFixture } from '../fixture.ts'
import { loveHelena } from '../recommendation/support.ts'
import { asBruno, viewingFixture, VILA } from './support.ts'

// The badge of a card of the TV's Início (#3960): one at most, with a reason.
//
// Bruno and Iara have Evidence for As Horas Lentas and A Volta do Mar, and only he has it for Noite
// de Estreia; Teo has none for any title, and nobody has it for Vila Serena.

const HORAS = 'tt9000104'
const MAR = 'tt9000403'
const NOITE = 'tt9000203'
const ALL = ['bruno', 'iara', 'teo']

// A director alone no longer gives Evidence (#3823). Their explicit likes do.
async function groupFixture(f: Fixture) {
  for (const person of ['bruno', 'iara']) {
    await loveHelena(f, person)
    await f.ok(
      personState({
        person,
        text: 'adoro Rui Tavares',
        target: 'Q9000004',
        reaction: 'love',
      }),
    )
  }
  await f.ok(
    personState({
      person: 'bruno',
      text: 'adoro Otávio Lins',
      target: 'Q9000002',
      reaction: 'love',
    }),
  )
  return viewingFixture(f)
}

const PALME = 'Q179808'
const OSCAR = 'Q102427'

const award = (
  f: Fixture,
  film: string,
  predicate: 'premio' | 'indicacao',
  id: string,
) => {
  using db = new DatabaseSync(f.database)
  db.prepare('INSERT OR IGNORE INTO entidades (id, rotulo) VALUES (?, ?)').run(
    id,
    id,
  )
  db.prepare(
    `INSERT INTO arestas (fato_id, filme_id, predicado, entidade_id, fonte, data)
     VALUES (?, ?, ?, ?, 'Wikidata', '2026-11-20')`,
  ).run(['arestas:test', film, predicate, id].join(':'), film, predicate, id)
}

/** The badge of each card of the home of who chooses, by title. */
const badges = async (f: Fixture, token: string, attendees: string[]) => {
  const { shelves } = await f.ok(
    tvShelves(token, attendees[0]!, undefined, attendees),
  )
  return new Map(
    shelves.flatMap((row) => row.films).map((film) => [film.id, film]),
  )
}

test('in a group, a card names who has Evidence for the title, and nobody else', async () => {
  const { f, token } = await groupFixture(useFixture())
  const cards = await badges(f, token, ALL)
  expect(cards.get(HORAS)).toMatchObject({
    badge: { kind: 'group', text: 'Combina com Bruno e Iara' },
  })
  expect(cards.get(NOITE)).toMatchObject({
    badge: { kind: 'group', text: 'Combina com Bruno' },
  })
  expect(cards.get(VILA)).toBeDefined()
  expect(cards.get(VILA)).not.toHaveProperty('badge')
  for (const card of cards.values()) expect(card).not.toHaveProperty('evidence')
})

test("the group's own row has the badges too", async () => {
  const { f, token } = await groupFixture(useFixture())
  const { films } = await f.ok(tvSession(token, ALL))
  expect(films.find(({ id }) => id === HORAS)).toMatchObject({
    badge: { kind: 'group', text: 'Combina com Bruno e Iara' },
  })
})

test('a card names nobody who vetoed the title or gave it a Nota against', async () => {
  const { f, token } = await groupFixture(useFixture())
  await asBruno(f, personVeto({ person: 'iara', text: 'nunca', target: MAR }))
  await f.ok(tvWatched(token, HORAS, [{ person: 'iara', rating: 1 }]))
  const cards = await badges(f, token, ALL)
  for (const film of [MAR, HORAS])
    expect(cards.get(film)).toMatchObject({
      badge: { kind: 'group', text: 'Combina com Bruno' },
    })
})

test('with nobody it suits, a card says an award the Catálogo has: one won before one only nominated for', async () => {
  const f = useFixture()
  award(f, VILA, 'indicacao', PALME)
  award(f, VILA, 'premio', OSCAR)
  award(f, HORAS, 'premio', PALME)
  const { token } = await groupFixture(f)
  const together = await badges(f, token, ALL)
  expect(together.get(VILA)).toMatchObject({
    badge: { kind: 'award', text: 'Oscar de melhor filme' },
  })
  // Who it suits goes before its award.
  expect(together.get(HORAS)).toMatchObject({ badge: { kind: 'group' } })
  const alone = await badges(f, token, ['bruno'])
  expect(alone.get(HORAS)).toMatchObject({
    badge: { kind: 'award', text: 'Palma de Ouro' },
  })
  expect(alone.get(NOITE)).toBeDefined()
  expect(alone.get(NOITE)).not.toHaveProperty('badge')
})
