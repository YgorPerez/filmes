// `config/tag_labels.toml` (#560): the pt-BR label of each Tag Genome tag a
// screen may show, or `hidden` for a tag that says nothing about the film.
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import { tagLabels } from '../src/index.ts'
import { useFixture, type Fixture } from './fixture.ts'

const errorOf = async (fixture: Fixture) => {
  const outcome = await fixture.run(tagLabels)
  if (outcome.exitCode === 0) throw new Error('expected an error')
  return outcome.output.error
}

describe('tag labels', () => {
  test('the committed file gives labels and hides tags', async () => {
    const { labels, hidden } = await useFixture().ok(tagLabels)

    expect(labels.get('dark comedy')).toBe('humor negro')
    expect(hidden.has('good')).toBe(true)
    expect(labels.has('good')).toBe(false)
    expect(labels.size).toBeGreaterThan(100)
  })

  test('the committed file has lower-case keys and one of label or hidden', async () => {
    const { labels, hidden } = await useFixture().ok(tagLabels)

    for (const tag of [...labels.keys(), ...hidden])
      expect(tag).toBe(tag.toLowerCase())
    for (const tag of hidden) expect(labels.has(tag)).toBe(false)
  })

  test('a key with an upper-case letter is invalid_config', async () => {
    const fixture = useFixture()
    writeFileSync(
      join(fixture.config, 'tag_labels.toml'),
      '["Dark comedy"]\nlabel = "comédia de humor negro"\n',
    )

    expect(await errorOf(fixture)).toEqual({
      code: 'invalid_config',
      message: expect.stringContaining('"Dark comedy"'),
    })
  })

  test.each([
    ['both', 'label = "bom"\nhidden = true'],
    ['neither', ''],
    ['hidden = false', 'hidden = false'],
  ])('an entry with %s is invalid_config', async (_, body) => {
    const fixture = useFixture()
    writeFileSync(join(fixture.config, 'tag_labels.toml'), `[good]\n${body}\n`)

    expect(await errorOf(fixture)).toEqual({
      code: 'invalid_config',
      message: expect.stringContaining('"good"'),
    })
  })

  test('no file gives no labels', async () => {
    const fixture = useFixture()
    rmSync(join(fixture.config, 'tag_labels.toml'))

    const { labels, hidden } = await fixture.ok(tagLabels)

    expect(labels.size + hidden.size).toBe(0)
  })
})
