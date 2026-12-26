import { describe, expect, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { householdRequests } from '../../test/finder'
import { loginBack } from '#/content/paths'

describe('Finder shared Casa login', () => {
  const password = 'uma senha da fixture'
  const saved = '/casas/casa-do-bruno?ajustes=tecnicos&feito=acesso'

  test('a Dono can reset Casa credentials while shared sign-in is throttled on the same IP', async () => {
    const post = householdRequests(useFixture(), '192.0.2.1')
    expect(await post('salvar', password)).toBe(saved)
    for (let i = 0; i < 10; i++)
      expect(await post('entrar', 'senha incorreta')).toBe(
        '/perfis?erro=entrada',
      )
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
})

test('Casa administration returns only to the personal Conta and PIN destinations', () => {
  expect(loginBack('/meu-gosto/conta')).toBe('/meu-gosto/conta')
  expect(loginBack('/meu-gosto/audio#pin')).toBe('/meu-gosto/audio#pin')
  expect(loginBack('/para-ver?situacao=comecados')).toBe(
    '/para-ver?situacao=comecados',
  )
  expect(loginBack('/meu-gosto/conta?voltar=//bad')).toBeUndefined()
})
