// The Recomendação's warnings on the Cartaz (#550, map #454): the version of
// the Session keeps the warnings of its Recomendação and the Cartaz shows
// them in its top strip, so a Veto the request lifted (#436), a Clima
// outside the vocabulary, a Clima of popularity in "só" or "nada de" and a
// source without its key no longer reach only the chat. The kept films that
// left and a short Parecido have their own place (`dropped`, the Falta).

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  billboard,
  parseYaml,
  personCreate,
  personVeto,
  recommendSession,
  yamlToJson,
  type RecommendSessionRequest,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { RECORDINGS } from '../sources/support.ts'

const LIFTED =
  'Lopo tem o Veto "nunca vê romance", mas o pedido é romântico: o Veto não vale nesta Recomendação'

const addRomanceVeto = async (fixture: Fixture) => {
  await fixture.ok(personCreate({ name: 'Lopo', slug: 'lopo' }))
  await fixture.ok(
    personVeto({
      person: 'lopo',
      text: 'nunca vê romance',
      target: 'Q1054574',
    }),
  )
}

const recommend = (fixture: Fixture, request: RecommendSessionRequest) =>
  fixture.ok(recommendSession(request))

const front = (fixture: Fixture, id: string) => {
  const text = readFileSync(join(fixture.data, 'sessions', `${id}.md`), 'utf8')
  return yamlToJson(
    parseYaml(text.slice(4, text.indexOf('\n---', 4))),
  ) as Record<string, any>
}

const cartazWarnings = async (fixture: Fixture, session: string) =>
  (await fixture.ok(billboard({ session }))).billboard.warnings ?? []

test('a Session whose request contradicts a Veto says so on the Cartaz', async () => {
  const fixture = useFixture()
  await addRomanceVeto(fixture)

  const out = await recommend(fixture, {
    attendees: ['dono', 'lopo'],
    moods: ['romântico'],
  })

  expect(front(fixture, out.session.id)['warnings']).toContain(LIFTED)
  expect(await cartazWarnings(fixture, out.session.id)).toContain(LIFTED)
})

test('a redo moves the warnings to the earlier version and keeps its own', async () => {
  const fixture = useFixture()
  await addRomanceVeto(fixture)
  const first = await recommend(fixture, {
    attendees: ['dono', 'lopo'],
    moods: ['romântico'],
  })
  const id = first.session.id

  await recommend(fixture, { attendees: ['dono', 'lopo'], session: id })

  const redone = front(fixture, id)
  expect(redone['versions'][0]['warnings']).toContain(LIFTED)
  expect(redone['warnings'] ?? []).not.toContain(LIFTED)
  expect(await cartazWarnings(fixture, id)).not.toContain(LIFTED)
})

test('each warning shows once, and Climas of popularity or outside the vocabulary are among them', async () => {
  const fixture = useFixture()

  const out = await recommend(fixture, {
    attendees: ['dono'],
    moods: ['inventado'],
    onlyMoods: ['inventado', 'conhecido'],
    noMoods: ['desconhecido'],
  })

  const said = out.warnings.filter((w) => w.startsWith("o Clima 'inventado'"))
  expect(said.length).toBeGreaterThan(1)
  const shown = await cartazWarnings(fixture, out.session.id)
  const unknown = shown.filter((w) => w.startsWith("o Clima 'inventado'"))
  expect(unknown).toHaveLength(1)
  expect(shown).toContain(
    "o Clima 'conhecido' só puxa a ordem e não tira filme.",
  )
  expect(shown.some((w) => w.includes("'desconhecido'"))).toBe(true)
  expect(new Set(shown).size).toBe(shown.length)
})

test('a short Parecido stays in the Falta, not among the warnings', async () => {
  const fixture = useFixture()

  const out = await recommend(fixture, {
    attendees: ['dono'],
    similar: ['tt9006701'],
    maxDuration: 90,
    count: 10,
  })

  expect(out.warnings).toContain(
    'só 4 parecidos com Escrever Cartas passaram nas Restrições',
  )
  const shown = await cartazWarnings(fixture, out.session.id)
  expect(shown.join(' ')).not.toContain('parecido')
})

test('a source without its key is a warning on the Cartaz', async () => {
  const fixture = useFixture()

  const out = await recommend(fixture, { attendees: ['dono'] })

  expect(await cartazWarnings(fixture, out.session.id)).toContain(
    'TMDB sem chave de API (defina FILMES_TMDB_CHAVE); os filmes saem sem capa, sem título em português e sem sinopse',
  )
})

test('with nothing to warn, the version stores no warnings', async () => {
  const fixture = useFixture()
  const keyed = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }
  const out = await fixture.ok(recommendSession({ attendees: ['dono'] }), keyed)

  expect(out.warnings).toEqual([])
  expect(front(fixture, out.session.id)).not.toHaveProperty('warnings')
  expect(await cartazWarnings(fixture, out.session.id)).toEqual([])
})

test('a kept film that left is in dropped, not among the warnings', async () => {
  const fixture = useFixture()
  const first = await recommend(fixture, { attendees: ['dono'] })
  const film = first.films[0]!
  await fixture.ok(
    personVeto({ person: 'dono', text: 'esse não', target: film.id }),
  )

  const redo = await recommend(fixture, {
    attendees: ['dono'],
    session: first.session.id,
    keep: [first.films.map((f) => f.id).join(',')],
  })

  expect(redo.warnings.join(' ')).toContain('apesar de mantido')
  const shown = await cartazWarnings(fixture, first.session.id)
  expect(shown.join(' ')).not.toContain('apesar de mantido')
})
