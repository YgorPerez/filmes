// @vitest-environment happy-dom
// A guest on the Link da Sessão (#399): "Não estou na lista" and the page
// that brings her Letterboxd or Trakt.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { GuestImport, GuestJoin } from './guest-link'
import { GUEST_IMPORT, GUEST_JOIN } from './guest-link.copy'

afterEach(cleanup)

const ACTION = '/participar/importar/enviar?sessao=s&chave=k&presente=marina'

it('posts her name with the link, folded until a refusal opens it', () => {
  const { container, rerender } = render(
    <GuestJoin session="s" token="k" owner="Bruno" />,
  )
  const fold = container.querySelector('details')!
  expect(fold.open).toBe(false)
  const form = container.querySelector('form')!
  expect(form.getAttribute('action')).toBe('/participar/entrar')
  const data = new FormData(form)
  expect([data.get('sessao'), data.get('chave')]).toEqual(['s', 'k'])
  expect(screen.getByText(/Bruno pode tirar você da lista/u)).toBeTruthy()

  rerender(<GuestJoin session="s" token="k" owner={null} refusal="existe" />)
  expect(container.querySelector('details')!.open).toBe(true)
  const name = screen.getByRole('textbox', { name: /Seu nome/u })
  expect(name.getAttribute('aria-invalid')).toBe('true')
  expect(
    document.getElementById(name.getAttribute('aria-describedby')!)
      ?.textContent,
  ).toBe(GUEST_JOIN.refusals.existe)
  expect(screen.getByText(/Quem abriu a Sessão pode tirar/u)).toBeTruthy()
})

it("says a Presente's name is on the list above, by her name (#1099)", () => {
  render(
    <GuestJoin
      session="s"
      token="k"
      owner="Bruno"
      refusal="presente"
      present="fasubi"
    />,
  )
  expect(
    screen.getByText('Fasubi já está na lista: toque no nome acima.'),
  ).toBeTruthy()
})

it('gives a guest her Letterboxd, Trakt and file forms, with the refusal under its own', () => {
  const { container } = render(
    <GuestImport guest action={ACTION} back="/participar" refusal="usuario" />,
  )
  const forms = [...container.querySelectorAll('form')]
  expect(forms.map((f) => new FormData(f).get('acao'))).toEqual([
    'rss',
    'trakt',
    'arquivo',
  ])
  expect(forms.every((f) => f.getAttribute('action') === ACTION)).toBe(true)
  expect(forms[2]!.getAttribute('enctype')).toBe('multipart/form-data')
  const letterboxd = screen.getByRole('textbox', {
    name: new RegExp(GUEST_IMPORT.letterboxd.user, 'u'),
  })
  expect(letterboxd.getAttribute('aria-invalid')).toBe('true')
  expect(
    screen
      .getByRole('textbox', { name: new RegExp(GUEST_IMPORT.trakt.user, 'u') })
      .getAttribute('aria-invalid'),
  ).toBeNull()
})

it('says what came in, and that the page is not for someone the Dono invited', () => {
  const { rerender } = render(
    <GuestImport
      guest
      action={ACTION}
      back="/participar"
      done={{ notice: 'novo', ratings: 1, seen: 2 }}
    />,
  )
  expect(screen.getByRole('status').textContent).toBe(
    'Pronto: entraram 1 nota e 2 filmes vistos. A lista da noite foi refeita com o seu gosto.',
  )
  rerender(<GuestImport guest={false} action={ACTION} back="/participar" />)
  expect(screen.getByText(GUEST_IMPORT.notGuest)).toBeTruthy()
  expect(screen.queryByRole('textbox')).toBeNull()
})
