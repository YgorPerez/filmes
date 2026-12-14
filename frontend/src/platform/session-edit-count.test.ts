import { requestInput } from '#/content/session-input'
import { command } from '../../test/domain-command'
// `POST /sessoes/<id>/pedido/contar` (#1640): Editar o pedido's form
// counted as its save reads it, with the Session's kind, as the Dono;
// nothing written; another site's form or no Dono is refused.
import type { Outcome } from '@filmes/engine'
import { describe, expect, it, vi } from 'vite-plus/test'
import type { RequestCount } from '#/content/session-request'
import type { CountRun } from './session-count'
import { sessionEditCountAction, type KindRun } from './session-edit-count'

const ORIGIN = 'http://localhost'
const ID = '2026-11-20-bruno'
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

const counting = (total = 42) =>
  vi.fn<CountRun>(async () => ({ exitCode: 0, output: { total } }))
const kindOf = (outcome: Outcome<'film' | 'show'>) =>
  vi.fn<KindRun>(async () => outcome)

describe('sessionEditCountAction', () => {
  it('counts the edit form with the Session’s kind and the duration, as the Dono', async () => {
    const count = counting()
    const kind = kindOf({ exitCode: 0, output: 'show' })

    const response = await sessionEditCountAction(
      post([
        ['presentes-campo', 'sim'],
        ['presentes', 'bruno'],
        ['genero', 'Drama'],
        ['duracao', '100'],
      ]),
      ID,
      BRUNO,
      { count, kind },
      ORIGIN,
    )

    expect(kind).toHaveBeenCalledWith(ID, 'bruno')
    expect(count).toHaveBeenCalledWith(
      {
        candidates: true,
        kind: 'show',
        maxDuration: 100,
        include: { genres: ['Drama'] },
      },
      'bruno',
    )
    expect(response.value).toEqual({
      total: 42,
      uncounted: [],
      narrowing: ['tempo', 'genero'],
    })
  })

  it('counts an edit its save would refuse, as far as it holds', async () => {
    const count = counting(7)

    const response = await sessionEditCountAction(
      post([
        ['presentes-campo', 'sim'],
        ['genero', 'Drama'],
      ]),
      ID,
      BRUNO,
      { count, kind: kindOf({ exitCode: 0, output: 'film' }) },
      ORIGIN,
    )

    expect(count).toHaveBeenCalledWith(
      { candidates: true, include: { genres: ['Drama'] } },
      'bruno',
    )
    expect((response.value as RequestCount).total).toBe(7)
  })
})

describe('sessionEditCountAction refusals', () => {
  it('counts nothing for a Session she does not see', async () => {
    const count = counting()

    const response = await sessionEditCountAction(
      post([['genero', 'Drama']]),
      ID,
      BRUNO,
      {
        count,
        kind: kindOf({
          exitCode: 1,
          output: { error: { code: 'unknown_session', message: '?' } },
        } as Outcome<never>),
      },
      ORIGIN,
    )

    expect(count).not.toHaveBeenCalled()
    expect((response.value as RequestCount).total).toBeNull()
  })

  it('refuses another site’s form, and sends no Dono to the login', async () => {
    const count = counting()
    const kind = kindOf({ exitCode: 0, output: 'film' })

    const foreign = await sessionEditCountAction(
      post([], 'https://outro'),
      ID,
      BRUNO,
      { count, kind },
      ORIGIN,
    )
    const nobody = await sessionEditCountAction(
      post([]),
      ID,
      null,
      { count, kind },
      ORIGIN,
    )

    expect(foreign).toMatchObject({ status: 403 })
    expect(nobody).toMatchObject({ to: '/entrar' })
    expect(count).not.toHaveBeenCalled()
  })
})
