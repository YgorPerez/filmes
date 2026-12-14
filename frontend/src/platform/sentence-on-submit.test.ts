import { requestInput } from '#/content/session-input'
import { command } from '../../test/domain-command'
// Recomendar reads the sentence of Nova Sessão (#1071): a sentence "Ler"
// did not read goes into the request, under what the Dono set, and the
// Cartaz's note says what it read.
import { makeEngine } from '@filmes/engine'
import { expect, it, onTestFinished, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { Notes } from './notes'
import {
  sessionRequestAction,
  sessionsFromEngine,
  type Sessions,
} from './sessions'

const BRUNO = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}

const ORIGIN = 'http://localhost'

/** The form posted with `fields` to Recomendar: the request the Session
 * would open with, where the page went, and the note it carries. */
async function recommend(fixture: Fixture, fields: [string, string][]) {
  const engine = makeEngine(fixture.vars)
  onTestFinished(() => engine.dispose())
  const sessions = sessionsFromEngine(engine, 'bruno')
  const open = vi.fn<Sessions['open']>(async () => ({
    exitCode: 0,
    output: { id: '2026-11-20-bruno', warnings: [] },
  }))
  const body = new URLSearchParams()
  for (const [name, value] of fields) body.append(name, value)
  const notes = new Notes()
  const response = await sessionRequestAction(
    command(requestInput, {
      fields: body,
      headers: { origin: ORIGIN },
    }),
    BRUNO,
    { ...sessions, open },
    notes,
    ORIGIN,
  )
  const location = response.to ?? ''
  const token = new URL(location, ORIGIN).searchParams.get('nota')
  return {
    asked: open.mock.calls[0]?.[0],
    location,
    note: notes.recall(token ?? undefined),
  }
}

const SENTENCE = 'algo leve pra rir, até 1h40'

it('reads a sentence "Ler" did not read into the request, and notes what it read', async () => {
  const { asked, location, note } = await recommend(useFixture(), [
    ['presentes', 'bruno'],
    ['pedido', SENTENCE],
  ])
  expect(location).toMatch(/\/sessoes\/2026-11-20-bruno\?feito=aberta&nota=/)
  expect(asked).toMatchObject({
    attendees: ['bruno'],
    rule: 'default',
    request: SENTENCE,
    maxDuration: 100,
  })
  expect(asked?.moods).toEqual(expect.arrayContaining(['leve', 'pra rir']))
  expect(note?.reading?.understood.length).toBeGreaterThan(0)
})

it('lets what the Dono set win over the sentence, and joins the Climas', async () => {
  const { asked } = await recommend(useFixture(), [
    ['presentes', 'bruno'],
    ['climas', 'tenso'],
    ['duracao', '90'],
    ['pedido', SENTENCE],
  ])
  expect(asked?.maxDuration).toBe(90)
  expect(asked?.moods).toEqual(
    expect.arrayContaining(['tenso', 'leve', 'pra rir']),
  )
})

it('takes the Presentes the sentence names when nobody is checked', async () => {
  const { asked } = await recommend(useFixture(), [
    ['pedido', 'eu e a Iara, algo leve'],
  ])
  expect(asked?.attendees).toEqual(expect.arrayContaining(['bruno', 'iara']))
})

it('leaves a sentence "Ler" already read to the form', async () => {
  const { asked, note } = await recommend(useFixture(), [
    ['presentes', 'bruno'],
    ['pedido', SENTENCE],
    ['pedido-lido', SENTENCE],
  ])
  expect(asked).toEqual({
    attendees: ['bruno'],
    rule: 'default',
    moods: [],
    request: SENTENCE,
  })
  expect(note).toBeNull()
})

it('turns back a field the form refuses before reading the sentence', async () => {
  const { asked, location } = await recommend(useFixture(), [
    ['presentes', 'bruno'],
    ['duracao', '0'],
    ['pedido', SENTENCE],
  ])
  expect(location).toBe('/sessoes/nova?erro=duracao')
  expect(asked).toBeUndefined()
})

it('asks for the Presentes when neither the boxes nor the sentence name any', async () => {
  const { asked, location } = await recommend(useFixture(), [
    ['pedido', 'algo leve pra rir'],
  ])
  expect(location).toBe('/sessoes/nova?erro=presentes')
  expect(asked).toBeUndefined()
})

it('refuses "de fulano" when fulano is not among the Presentes the sentence names', async () => {
  const { asked, location } = await recommend(useFixture(), [
    ['regra', 'de'],
    ['de', 'teo'],
    ['pedido', 'eu e a Iara, algo leve'],
  ])
  expect(location).toBe('/sessoes/nova?erro=de')
  expect(asked).toBeUndefined()
})
