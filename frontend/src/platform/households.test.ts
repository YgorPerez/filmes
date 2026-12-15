import { makeEngine } from '@filmes/engine'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import * as engines from './engine'
import * as forms from './form-post'
import { serveHouseholdLogin } from './households'

const origin = 'https://finder.example'
const casa = 'casa-do-bruno'
const owner = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}
const password = 'uma senha da fixture'
const saved = '/casas/casa-do-bruno?feito=acesso'

function householdRequests(fixture: Fixture, ip: string) {
  const engine = makeEngine(fixture.vars)
  onTestFinished(engine.dispose)
  const app = vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  const identity = vi.spyOn(forms, 'identity')
  onTestFinished(() => {
    app.mockRestore()
    identity.mockRestore()
  })
  return async (action: 'salvar' | 'entrar', senha: string, client = ip) => {
    identity.mockResolvedValueOnce({
      origin,
      owner: action === 'salvar' ? owner : null,
    })
    const request = new Request(origin + '/api/casa/' + action, {
      method: 'POST',
      headers: { origin, 'x-forwarded-for': client },
      body: new URLSearchParams({ casa, identificador: 'sala-bruno', senha }),
    })
    const response = await serveHouseholdLogin(request, action)
    expect(response.status).toBe(303)
    return response.headers.get('location')
  }
}

test('a Dono can reset Casa credentials while shared sign-in is throttled on the same IP', async () => {
  const post = householdRequests(useFixture(), '192.0.2.1')
  expect(await post('salvar', password)).toBe(saved)
  for (let i = 0; i < 10; i++)
    expect(await post('entrar', 'senha incorreta')).toBe('/perfis?erro=entrada')
  expect(await post('entrar', password)).toBe('/perfis?erro=limite')
  const replacement = 'outra senha da fixture'
  expect(await post('salvar', replacement)).toBe(saved)
  expect(await post('entrar', replacement)).toBe('/perfis?erro=limite')
  expect(await post('entrar', replacement, '192.0.2.2')).toBe('/perfis')
})

test('successful Casa sign-ins do not consume the failed login allowance', async () => {
  const post = householdRequests(useFixture(), '192.0.2.3')
  expect(await post('salvar', password)).toBe(saved)
  for (let i = 0; i < 11; i++)
    expect(await post('entrar', password)).toBe('/perfis')
})
