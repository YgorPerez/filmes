import { requestInput } from '#/content/session-input'
import { command } from '../../test/domain-command'
// `POST /sessoes/nova/contar` (#1634): the form counted as the Dono, JSON
// back, nothing written; another site's form or no Dono is refused.
import type { Outcome } from '@filmes/engine'
import { describe, expect, it, vi } from 'vite-plus/test'
import type { RequestCount } from '#/content/session-request'
import { sessionCountAction, type CountRun } from './session-count'

const ORIGIN = 'http://localhost'
const BRUNO = {
  person: 'bruno',
  name: 'Bruno',
  email: 'b@example.org',
  admin: false,
}

const post = (fields: [string, string][], origin = ORIGIN) => {
  const body = new URLSearchParams()
  for (const [name, value] of fields) body.append(name, value)
  return command(requestInput, {
    fields: body,
    headers: { origin },
  })
}

const counting = (outcome: Outcome<{ total: number }>) =>
  vi.fn<CountRun>(async () => outcome)

describe('sessionCountAction', () => {
  it('counts the Candidatos of the form as the Dono, with the duration', async () => {
    const count = counting({ exitCode: 0, output: { total: 42 } })

    const response = await sessionCountAction(
      post([
        ['presentes', 'bruno'],
        ['genero', 'Drama'],
        ['duracao', '100'],
      ]),
      BRUNO,
      count,
      ORIGIN,
    )

    expect(count).toHaveBeenCalledWith(
      { candidates: true, maxDuration: 100, include: { genres: ['Drama'] } },
      'bruno',
    )
    expect(response.value).toEqual({
      total: 42,
      uncounted: [],
      narrowing: ['tempo', 'genero'],
    })
  })

  it('counts a form the open would refuse, as far as it holds', async () => {
    const count = counting({ exitCode: 0, output: { total: 7 } })

    const response = await sessionCountAction(
      post([['genero', 'Drama']]),
      BRUNO,
      count,
      ORIGIN,
    )

    expect(count).toHaveBeenCalledWith(
      { candidates: true, include: { genres: ['Drama'] } },
      'bruno',
    )
    expect((response.value as RequestCount).total).toBe(7)
  })
})

describe('sessionCountAction refusals', () => {
  it('answers no total when the engine refuses', async () => {
    const count = counting({
      exitCode: 2,
      output: { error: { code: 'invalid_usage', message: 'Clima?' } },
    } as Outcome<never>)

    const response = await sessionCountAction(
      post([['presentes', 'bruno']]),
      BRUNO,
      count,
      ORIGIN,
    )

    expect((response.value as RequestCount).total).toBeNull()
  })

  it('refuses another site’s form, and sends no Dono to the login', async () => {
    const count = counting({ exitCode: 0, output: { total: 1 } })

    const foreign = await sessionCountAction(
      post([], 'https://outro'),
      BRUNO,
      count,
      ORIGIN,
    )
    const nobody = await sessionCountAction(post([]), null, count, ORIGIN)

    expect(foreign).toMatchObject({ status: 403 })
    expect(nobody).toMatchObject({ to: '/entrar' })
    expect(count).not.toHaveBeenCalled()
  })
})
