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
  for (const path of [
    '/servicos',
    '/servicos?servico=simkl',
    '/servicos?servico=simkl&app=1',
  ])
    expect(loginBack(path)).toBe(path)
  expect(loginBack('/servicos?servico=simkl&erro=x')).toBeUndefined()
  expect(loginBack('/para-ver?situacao=comecados')).toBe(
    '/para-ver?situacao=comecados',
  )
  expect(loginBack('/meu-gosto/conta?voltar=//bad')).toBeUndefined()
})

test('the login goes back to the title the app opened to cast, and to its point (#4030)', () => {
  const film = '/transmitir?titulo=tt9000101&ponto=50'
  const episode =
    '/transmitir?titulo=tt9000700&episodio=tt9000712&temporada=1&numero=2&ponto=0'
  for (const path of [film, episode, '/transmitir?titulo=tt9000101'])
    expect(loginBack(path)).toBe(path)
  for (const path of ['/transmitir', film + '&voltar=//bad', film + '#x'])
    expect(loginBack(path)).toBeUndefined()
})
