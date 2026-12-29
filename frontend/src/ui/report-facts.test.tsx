// @vitest-environment happy-dom
import { render, screen } from '@testing-library/react'
import { expect, it } from 'vite-plus/test'
import { Steps } from './report-facts'

it('a file left before its picture says why in words, with its status and how long it had (#5013)', () => {
  render(
    <Steps
      steps={[
        {
          step: 'left_file',
          ago: 900,
          reason: 'refused',
          status: 403,
          duration: 6200,
          route: 'debrid',
        },
        { step: 'recovery', ago: 800, reason: 'next_file' },
        {
          step: 'left_file',
          ago: 700,
          reason: 'wrong_file',
          origin: 'wrong_language',
          wanted: ['ja', 'pt-BR'],
          advertised: ['ja'],
          actual: ['en'],
        },
      ]}
    />,
  )
  const [left, other, dubbed] = screen.getAllByRole('listitem')
  expect(left!.textContent).toContain('Arquivo deixado antes da imagem')
  expect(left!.textContent).toContain(
    'o link foi recusado · HTTP 403 · 6200 ms · debrid',
  )
  expect(other!.textContent).toContain('recovery')
  expect(dubbed!.textContent).toContain(
    'wrong_language · pedido: ja, pt-BR · anunciado: ja · no arquivo: en',
  )
})

it('says the speed that the device sent, and whether the file fits it (#5448)', () => {
  render(
    <Steps
      steps={[
        { step: 'network', ago: 900, reason: 'too_heavy', speed: 5_000_000 },
      ]}
    />,
  )
  const [step] = screen.getAllByRole('listitem').slice(-1)
  expect(step!.textContent).toContain('network')
  expect(step!.textContent).toContain('too_heavy · 40 Mb/s')
})
