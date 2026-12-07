// The Guia de início [setup guide] of the home (#143, map #140): which of
// its steps a Dono has done, and the steps she skipped, kept in her file
// (`skipped_setup:`) so the skip holds on every device.
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  readPerson,
  savePerson,
  setupGuide,
  skipSetupStep,
} from '../../src/index.ts'
import { doc, useFixture } from '../fixture.ts'
import { weightsWith } from '../recommendation/support.ts'

const file = (slug: string) => doc('people', `${slug}.md`)

const VERA = { owner: 'vera' }

const stepsOf = (guide: {
  steps: readonly { step: string; done: boolean; skipped: boolean }[]
}) => Object.fromEntries(guide.steps.map((s) => [s.step, s]))

describe('the steps a Dono skipped', () => {
  test('are read from skipped_setup and written back after imports', async () => {
    const fixture = useFixture()
    const text = fixture.docs.read(file('vera'))
    fixture.docs.write(
      file('vera'),
      text.replace('---\n', '---\nskipped_setup: [connector, import]\n'),
    )

    const vera = await fixture.ok(readPerson(file('vera')))
    expect(vera.skippedSetup).toEqual(['connector', 'import'])

    await fixture.ok(savePerson(vera))
    const written = fixture.docs.read(file('vera'))
    expect(written).toContain(
      'imports: []\nskipped_setup: [connector, import]\n',
    )
    expect(await fixture.ok(readPerson(file('vera')))).toEqual(vera)
  })

  test('an unknown step in the file is invalid data', async () => {
    const fixture = useFixture()
    const text = fixture.docs.read(file('vera'))
    fixture.docs.write(
      file('vera'),
      text.replace('---\n', '---\nskipped_setup: [tour]\n'),
    )

    const outcome = await fixture.run(readPerson(file('vera')))
    expect(outcome).toMatchObject({
      exitCode: 1,
      output: { error: { code: 'invalid_data' } },
    })
  })

  test('a Pessoa who skipped nothing has no skipped_setup key', async () => {
    const fixture = useFixture()
    const bruno = await fixture.ok(readPerson(file('bruno')))
    expect(bruno.skippedSetup).toEqual([])
    await fixture.ok(savePerson(bruno))
    expect(fixture.docs.read(file('bruno'))).not.toContain('skipped_setup')
  })
})

describe('the setup guide', () => {
  test('Meu gosto is done with `min_ratings` Notas; the connector comes from the caller', async () => {
    const fixture = useFixture()

    const bruno = await fixture.ok(
      setupGuide({ person: 'bruno', connected: true }),
    )

    expect(bruno.person).toBe('bruno')
    expect(bruno.steps.map((s) => s.step)).toEqual([
      'taste',
      'import',
      'connector',
    ])
    // Every Pessoa of the fixture is below 20: Meu gosto waits, and the
    // guide calls her to the rating mode (#571).
    expect(stepsOf(bruno)).toEqual({
      taste: { step: 'taste', done: false, skipped: false },
      import: { step: 'import', done: false, skipped: false },
      connector: { step: 'connector', done: true, skipped: false },
    })
    expect(bruno.complete).toBe(false)
    // The count of her scale, toward the one goal every screen shows (#923).
    expect(bruno.ratings).toBe(11)
    expect(bruno.needed).toBe(20)
    expect(bruno.fewRatings).toBe(true)
  })

  test('Meu gosto is done, with no call to the rating mode, from `min_ratings` Notas on (#571, #923)', async () => {
    const fixture = useFixture()
    const bruno = await fixture.ok(
      setupGuide({ person: 'bruno', connected: false }),
      weightsWith(fixture, 'min_ratings = 20', 'min_ratings = 11'),
    )
    expect(bruno.needed).toBe(11)
    expect(stepsOf(bruno).taste?.done).toBe(true)
    expect(bruno.fewRatings).toBe(false)
  })

  test('a Dono with no Notas and no import has every step pending', async () => {
    const fixture = useFixture()

    const vera = await fixture.ok(
      setupGuide({ person: 'dono', connected: false }),
      {},
      VERA,
    )

    expect(vera.person).toBe('vera')
    expect(vera.steps.every((s) => !s.done && !s.skipped)).toBe(true)
    expect(vera.complete).toBe(false)
    expect(vera.ratings).toBe(0)
    expect(vera.fewRatings).toBe(true)
  })
})

describe('the setup guide', () => {
  test('one import does both Meu gosto and the import', async () => {
    const fixture = useFixture()
    const text = fixture.docs.read(file('vera'))
    fixture.docs.write(
      file('vera'),
      text.replace(
        'imports: []',
        'imports:\n- {kind: trakt, file: imports/vera/trakt-1.zip, date: 2026-11-20}',
      ),
    )

    const vera = await fixture.ok(
      setupGuide({ person: 'vera', connected: true }),
    )

    expect(vera.steps.every((s) => s.done)).toBe(true)
    expect(vera.complete).toBe(true)
  })

  test('with no database, the Notas count as none', async () => {
    const fixture = useFixture()

    const bruno = await fixture.ok(
      setupGuide({ person: 'bruno', connected: false }),
      { FILMES_BANCO: join(fixture.root, 'missing.sqlite') },
    )

    expect(stepsOf(bruno).taste?.done).toBe(false)
    expect(bruno.ratings).toBe(0)
  })
})

describe('skipping a step', () => {
  test('keeps it in her file, and the guide counts it as out of the way', async () => {
    const fixture = useFixture()

    const skipped = await fixture.ok(
      skipSetupStep({ person: 'dono', step: 'import' }),
      {},
      VERA,
    )

    expect(skipped).toEqual({ person: 'vera', step: 'import', new: true })
    expect(fixture.docs.read(file('vera'))).toContain('skipped_setup: [import]')
    const guide = await fixture.ok(
      setupGuide({ person: 'vera', connected: false }),
    )
    expect(stepsOf(guide).import).toEqual({
      step: 'import',
      done: false,
      skipped: true,
    })
  })

  test('twice is the same, and every step skipped completes the guide', async () => {
    const fixture = useFixture()
    for (const step of ['taste', 'import', 'connector'] as const)
      await fixture.ok(skipSetupStep({ person: 'vera', step }))

    const again = await fixture.ok(
      skipSetupStep({ person: 'vera', step: 'taste' }),
    )

    expect(again.new).toBe(false)
    expect(fixture.docs.read(file('vera'))).toContain(
      'skipped_setup: [taste, import, connector]',
    )
    const guide = await fixture.ok(
      setupGuide({ person: 'vera', connected: false }),
    )
    expect(guide.complete).toBe(true)
  })
})
