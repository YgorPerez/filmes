// Where `/voltar` goes on to (#3678): a page of this site alone.
import { expect, it } from 'vite-plus/test'
import { ownDestination, ownProfilePath } from './own-profile-path'

it('goes on to the page it names, whole', () => {
  const page = '/sessoes/2026-11-20-1/contar?de=aviso#nota'
  const way = new URL(ownProfilePath(page), 'https://finder.example')
  expect(ownDestination(way.searchParams.get('ir'))).toBe(page)
})

it.each([
  'https://elsewhere.example/',
  '//elsewhere.example/',
  '/\\elsewhere.example/',
  '/\t/elsewhere.example/',
  '/.//elsewhere.example/',
  'javascript:alert(1)',
  '/voltar?ir=/voltar',
  '/x/../auth/google',
  '/auth/logout',
  '/api/casa/pin',
  '/oauth/authorize?client_id=x',
  '',
  null,
])('goes to Início instead of %s', (value) => {
  expect(ownDestination(value)).toBe('/')
})
