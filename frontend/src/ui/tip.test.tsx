// @vitest-environment jsdom
// The Dica's page (#1179): three steps of links, then the film with its
// Motivo, "Outra" carrying the films already given, "Quero ver" and the
// Nova Sessão with the film as the Parecido.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { TipScreen } from './tip'
import {
  TIP_DONE,
  TIP_FILM,
  TIP_MOOD,
  TIP_NONE,
  TIP_START,
  TIP_WHERE,
} from './tip.fixture'

afterEach(cleanup)

const href = (name: string | RegExp) =>
  screen.getByRole('link', { name }).getAttribute('href')

it('each step is a link that adds its choice to the address', () => {
  render(<TipScreen page={TIP_START} />)
  expect(screen.getByText('1 de 3')).toBeTruthy()
  expect(href('Filme')).toBe('/dica?tipo=filme')
  cleanup()

  render(<TipScreen page={TIP_MOOD} />)
  expect(href('Tanto faz')).toBe('/dica?tipo=filme&clima=tanto-faz')
  expect(href('pra pensar')).toBe('/dica?tipo=filme&clima=pra+pensar')
  cleanup()

  render(<TipScreen page={TIP_WHERE} />)
  expect(href('No que a Casa do Bruno tem')).toBe(
    '/dica?tipo=filme&clima=leve&onde=casa%3Acasa-do-bruno',
  )
  expect(href('Netflix')).toBe('/dica?tipo=filme&clima=leve&onde=8')
  expect(href('Começar de novo')).toBe('/dica')
})

it('the film comes with its Motivo, her lines and the three actions', () => {
  render(<TipScreen page={TIP_FILM} />)

  expect(href('As Horas Lentas')).toBe('/filme/tt9000101')
  expect(screen.getByText('Porque você gosta de Helena Prado')).toBeTruthy()
  expect(screen.getByText('está na sua lista do filmes')).toBeTruthy()
  expect(screen.getByText(/Filme · leve · Casa do Bruno/)).toBeTruthy()
  expect(href('Outra')).toBe(
    '/dica?tipo=filme&clima=leve&onde=casa%3Acasa-do-bruno&fora=tt9000101',
  )
  expect(href('Abrir uma Sessão com este')).toBe(
    '/sessoes/nova?parecido=tt9000101',
  )
  const want = screen.getByRole('button', { name: 'Quero ver' })
  expect(want.closest('form')?.getAttribute('action')).toBe(
    '/filme/tt9000101/acao',
  )
})

it('says why no film came, before and after "Outra"', () => {
  render(<TipScreen page={TIP_NONE} />)
  expect(screen.getByText('Nenhum filme passou')).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'Outra' })).toBeNull()
  cleanup()

  render(<TipScreen page={TIP_DONE} />)
  expect(screen.getByText('Acabaram as dicas de hoje')).toBeTruthy()
})
