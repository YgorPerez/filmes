// The join code (#646): an open Session's six characters, typed on
// `/participar` from a TV browser or a borrowed phone instead of the link.

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Random } from 'effect'
import { describe, expect, test } from 'vite-plus/test'
import {
  deleteSession,
  parseYaml,
  recommendSession,
  recordFeedback,
  sessionByCode,
  sessionJoinCode,
  yamlToJson,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const file = (fixture: Fixture, id: string) =>
  join(fixture.data, 'sessions', `${id}.md`)

const frontOf = (fixture: Fixture, id: string) => {
  const text = readFileSync(file(fixture, id), 'utf8')
  return yamlToJson(parseYaml(text.slice(4, text.indexOf('\n---', 4)))) as {
    join_code?: string
  }
}

/** Opens a Session; with `seed`, every random draw is the seed's. */
const open = async (fixture: Fixture, attendees: string[], seed?: number) => {
  const opening = recommendSession({ attendees, count: 2 })
  const out = await fixture.ok(
    seed === undefined ? opening : opening.pipe(Random.withSeed(seed)),
  )
  return out.session.id
}

const codeOf = (fixture: Fixture, id: string) => {
  const code = frontOf(fixture, id).join_code
  if (code === undefined) throw new Error(`no join code in ${id}`)
  return code
}

describe('the join code', () => {
  test('an opened Session gets six characters that do not look alike', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['dono', 'iara'])

    expect(codeOf(fixture, id)).toMatch(
      /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/u,
    )
  })

  test('is unique among the open Sessions, even when the draw repeats', async () => {
    const fixture = useFixture()
    const first = await open(fixture, ['dono', 'iara'], 7)
    const second = await open(fixture, ['dono', 'teo'], 7)

    expect(codeOf(fixture, second)).not.toBe(codeOf(fixture, first))
  })

  test('resolves to its open Session, whatever the case and spacing', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['dono', 'iara'])
    const code = codeOf(fixture, id)
    const typed = ` ${code.slice(0, 3).toLowerCase()} ${code.slice(3)} `

    expect(await fixture.ok(sessionByCode(typed))).toEqual({
      status: 'open',
      session: id,
    })
  })

  test('a code no Session has does not resolve', async () => {
    const fixture = useFixture()
    await open(fixture, ['dono', 'iara'])

    expect(await fixture.ok(sessionByCode('ZZZZZZ'))).toEqual({
      status: 'unknown',
    })
    expect(await fixture.ok(sessionByCode('um código'))).toEqual({
      status: 'unknown',
    })
  })

  test('a told Session no longer resolves, and says it was told', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['dono', 'iara'])
    const code = codeOf(fixture, id)
    await fixture.ok(recordFeedback({ session: id, film: null }))

    expect(await fixture.ok(sessionByCode(code))).toEqual({ status: 'told' })
  })

  test('a deleted Session frees its code', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['dono', 'iara'])
    const code = codeOf(fixture, id)
    await fixture.ok(
      deleteSession({ session: id, mode: 'erase' }),
      {},
      {
        owner: 'bruno',
      },
    )

    expect(await fixture.ok(sessionByCode(code))).toEqual({ status: 'unknown' })
  })

  test('an open Session from before the code gets one on demand, once', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['dono', 'iara'])
    const path = file(fixture, id)
    writeFileSync(
      path,
      readFileSync(path, 'utf8').replace(/^join_code: .*\n/mu, ''),
    )

    const code = await fixture.ok(sessionJoinCode(id))

    expect(code).toMatch(/^[A-Z2-9]{6}$/u)
    expect(codeOf(fixture, id)).toBe(code)
    expect(await fixture.ok(sessionJoinCode(id))).toBe(code)
    expect(await fixture.ok(sessionByCode(code ?? ''))).toEqual({
      status: 'open',
      session: id,
    })
  })

  test('every draw stays within the alphabet', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['dono', 'iara'])
    const path = file(fixture, id)
    for (let seed = 1; seed <= 30; seed++) {
      writeFileSync(
        path,
        readFileSync(path, 'utf8').replace(/^join_code: .*\n/mu, ''),
      )
      const code = await fixture.ok(
        sessionJoinCode(id).pipe(Random.withSeed(seed)),
      )
      expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/u)
    }
  })

  test('a told Session gives no code', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['dono', 'iara'])
    await fixture.ok(recordFeedback({ session: id, film: null }))

    expect(await fixture.ok(sessionJoinCode(id))).toBeNull()
  })
})
