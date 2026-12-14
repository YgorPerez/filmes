// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it } from 'vite-plus/test'
import { NewSession } from './new-session'
import { DRAFT, goTo, OPTIONS } from './new-session.fixture'
import { REQUEST_STEPS } from './request-step-events'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

it('restores the request fields and the last step for this Conta after leaving the page', async () => {
  const user = userEvent.setup({ delay: null })
  const first = render(<NewSession options={OPTIONS} />)
  const sentence = document.querySelector<HTMLInputElement>('[name="pedido"]')
  if (!sentence) throw new Error('missing request sentence')
  await user.type(sentence, 'uma noite leve')
  await goTo(user, 'parecido')
  const saved = JSON.parse(
    localStorage.getItem('filmes-pedido:bruno') ?? '{}',
  ) as { step?: string }
  expect(saved.step).toBe('parecido')
  first.unmount()

  render(<NewSession options={OPTIONS} />)

  expect(
    await screen.findByRole('heading', {
      name: REQUEST_STEPS.steps.parecido.title,
    }),
  ).toBeTruthy()
  expect(
    document.querySelector<HTMLInputElement>('[name="pedido"]')?.value,
  ).toBe('uma noite leve')
  expect(localStorage.getItem('filmes-pedido:bruno')).toContain('parecido')
})

it('clears the saved request when opened with the Limpar link target', () => {
  localStorage.setItem(
    'filmes-pedido:bruno',
    JSON.stringify({
      controls: [{ name: 'pedido', value: 'uma noite leve' }],
      step: 'parecido',
    }),
  )

  render(<NewSession options={OPTIONS} clearDraft />)

  expect(localStorage.getItem('filmes-pedido:bruno')).toBeNull()
  expect(
    document.querySelector<HTMLInputElement>('[name="pedido"]')?.value,
  ).toBe('')
})

it('adds a Parecido entry shortcut to the saved request', () => {
  localStorage.setItem(
    'filmes-pedido:bruno',
    JSON.stringify({
      controls: [{ name: 'parecido', value: 'tt9000101' }],
      step: 'parecido',
    }),
  )

  render(<NewSession options={OPTIONS} similar="tt9000102" />)

  const form = document.querySelector<HTMLFormElement>(
    'form[action="/sessoes/nova/enviar"]',
  )
  expect(new FormData(form ?? undefined).get('parecido')).toBe(
    'tt9000101,tt9000102',
  )
})

it('replaces the saved request when started from Repetir', () => {
  localStorage.setItem(
    'filmes-pedido:bruno',
    JSON.stringify({
      controls: [{ name: 'pedido', value: 'pedido antigo' }],
      step: 'parecido',
    }),
  )

  render(<NewSession options={OPTIONS} draft={DRAFT} replaceDraft />)

  expect(localStorage.getItem('filmes-pedido:bruno')).not.toContain(
    'pedido antigo',
  )
})

it('leaves the saved request as it was when a note (`?nota=`) fills the form', () => {
  const stored = JSON.stringify({
    controls: [{ name: 'pedido', value: 'pedido guardado' }],
    step: 'parecido',
  })
  localStorage.setItem('filmes-pedido:bruno', stored)

  render(<NewSession options={OPTIONS} draft={DRAFT} note="n1" />)

  expect(localStorage.getItem('filmes-pedido:bruno')).toBe(stored)
})

it('saves what she typed when the page is left, with no step change', async () => {
  const user = userEvent.setup({ delay: null })
  render(<NewSession options={OPTIONS} />)
  const sentence = document.querySelector<HTMLInputElement>('[name="pedido"]')
  if (!sentence) throw new Error('missing request sentence')
  await user.type(sentence, 'algo tenso')

  window.dispatchEvent(new Event('pagehide'))

  expect(localStorage.getItem('filmes-pedido:bruno')).toContain('algo tenso')
})
