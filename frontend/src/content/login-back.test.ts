// The way back of a login (#1175): only a title's own page.
import { expect, it } from 'vite-plus/test'
import { googleLoginPath, loginBack, signInPath } from './login-back'

it('takes a film’s or a series’ page, and nothing else', () => {
  expect(loginBack('/filme/tt9000101')).toBe('/filme/tt9000101')
  expect(loginBack('/serie/tt9050701')).toBe('/serie/tt9050701')
  for (const other of [
    undefined,
    7,
    '',
    '/',
    '/operacoes',
    '/filme/x',
    '/filme/tt1/acao',
    '/filme/tt1?a=b',
    '//evil.example/filme/tt1',
    'https://evil.example/filme/tt1',
    '/filme/tt1\n/x',
  ])
    expect(loginBack(other)).toBeUndefined()
})

it('writes the way back into Entrar and into the login', () => {
  expect(signInPath('/filme/tt1')).toBe('/entrar?voltar=%2Ffilme%2Ftt1')
  expect(googleLoginPath('/filme/tt1')).toBe(
    '/auth/google?voltar=%2Ffilme%2Ftt1',
  )
  expect(googleLoginPath()).toBe('/auth/google')
})
