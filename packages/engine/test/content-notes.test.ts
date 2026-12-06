// Notas de conteúdo (#638): what Does the Dog Die says of one film, theme by
// theme of `config/content_notes.toml`, by the Gatilho's vote rule. Display
// only: no Fato, no Evidence.
import { expect, test } from 'vite-plus/test'
import { contentNotes } from '../src/index.ts'
import { useFixture } from './fixture.ts'
import { OFFLINE, RECORDED } from './sources/support.ts'

test('each theme comes out yes, no or unclear with its votes, in the file’s order', async () => {
  const fixture = useFixture()

  // As Horas Lentas: "a dog dies" 12 yes and 2 no, "there are jump scares"
  // 0 yes and 9 no; nothing else.
  const notes = await fixture.ok(contentNotes({ film: 'tt9000104' }), RECORDED)

  expect(notes.film).toBe('tt9000104')
  expect(notes.source).toEqual({
    name: 'Does the Dog Die',
    attribution: 'Powered by DoesTheDogDie.com',
    date: '2026-11-20',
  })
  expect(notes.line).toBeNull()
  expect(notes.warnings).toEqual([])
  expect(notes.notes[0]).toEqual({
    topic: 'a dog dies',
    label: 'um cachorro morre',
    state: 'yes',
    yes: 12,
    no: 2,
  })
  const jumpScares = notes.notes.find((n) => n.label === 'sustos')
  expect(jumpScares).toEqual({
    topic: 'there are jump scares',
    label: 'sustos',
    state: 'no',
    yes: 0,
    no: 9,
  })
  const rest = notes.notes.filter(
    (n) => n !== notes.notes[0] && n !== jumpScares,
  )
  expect(rest.length).toBeGreaterThanOrEqual(8)
  for (const note of rest)
    expect(note).toMatchObject({ state: 'unclear', yes: 0, no: 0 })
})

test('too few votes or a tie is unclear, with the votes', async () => {
  const fixture = useFixture()

  // Cidade de Vidro: 2 yes. Noite de Estreia: 3 yes and 3 no.
  const few = await fixture.ok(contentNotes({ film: 'tt9000103' }), RECORDED)
  const tie = await fixture.ok(contentNotes({ film: 'tt9000203' }), RECORDED)

  expect(few.notes[0]).toMatchObject({ state: 'unclear', yes: 2, no: 0 })
  expect(tie.notes[0]).toMatchObject({ state: 'unclear', yes: 3, no: 3 })
})

test('a film Does the Dog Die does not know is all unclear, with a line', async () => {
  const fixture = useFixture()

  const notes = await fixture.ok(contentNotes({ film: 'tt9000102' }), RECORDED)

  expect(notes.source).toBeNull()
  expect(notes.line).toBe('O Does the Dog Die não conhece este filme.')
  expect(notes.warnings).toEqual([])
  for (const note of notes.notes)
    expect(note).toMatchObject({ state: 'unclear', yes: 0, no: 0 })
})

test('without the key, no source and a warning', async () => {
  const fixture = useFixture()

  const notes = await fixture.ok(contentNotes({ film: 'tt9000104' }), OFFLINE)

  expect(notes.source).toBeNull()
  expect(notes.line).toBeNull()
  expect(notes.warnings).toEqual([
    'Does the Dog Die sem chave de API (defina FILMES_DDD_CHAVE); as notas de conteúdo ficam sem informação',
  ])
  for (const note of notes.notes) expect(note.state).toBe('unclear')
})

test('a film out of the Catálogo is unknown_target', async () => {
  const fixture = useFixture()

  const outcome = await fixture.run(
    contentNotes({ film: 'tt0000000' }),
    RECORDED,
  )

  expect(outcome).toMatchObject({
    exitCode: 1,
    output: { error: { code: 'unknown_target' } },
  })
})
