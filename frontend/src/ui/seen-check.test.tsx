// @vitest-environment happy-dom
// Quem já viu? (#543): a poster grid per Presente with few Notas, one tap
// per film and an optional Nota, posted as a plain form.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it } from 'vite-plus/test'
import { LinkSeenCheck, SeenCheck } from './seen-check'
import { SEEN_CHECK, VOCE } from './seen-check.copy'
import { IARA, ROSA, TEO } from './seen-check.fixture'

afterEach(cleanup)

it("posts each Presente's marks with her slug, and a Nota only once marked", async () => {
  const user = userEvent.setup()
  render(<SeenCheck people={[TEO, IARA]} action="/sessoes/s/vistos" />)
  const form = screen.getByRole('form', { name: SEEN_CHECK.legend('Teo') })
  expect(form.getAttribute('action')).toBe('/sessoes/s/vistos')
  // Folded under her line until the Dono opens it.
  const fold = form.closest('details')!
  expect(fold.open).toBe(false)
  expect(fold.querySelector('summary')?.textContent).toBe(
    SEEN_CHECK.summary('Teo', 5),
  )
  expect(
    form.querySelector<HTMLInputElement>('input[name="presente"]')?.value,
  ).toBe('teo')
  expect(
    screen.getByRole('form', { name: SEEN_CHECK.legend('Iara') }),
  ).toBeTruthy()
  const farol = within(form).getByRole('checkbox', {
    name: 'O Farol de Areia (2012)',
  })
  expect(farol.getAttribute('name')).toBe('filme')
  expect(within(form).getByRole('checkbox', { name: 'Sem Ano' })).toBeTruthy()
  expect(within(form).queryByRole('radio')).toBeNull()
  // Nothing marked, nothing to send (#1425).
  const send = within(form).getByRole('button', { name: SEEN_CHECK.send })
  expect(send).toHaveProperty('disabled', true)

  await user.click(farol)
  expect(send).toHaveProperty('disabled', false)
  // The shared Escala de nota under the grid, "Sem nota" chosen (#1226).
  const scale = within(form).getByRole('group', {
    name: SEEN_CHECK.rating('O Farol de Areia (2012)'),
  })
  const none = within(scale).getByRole('radio', { name: SEEN_CHECK.noRating })
  expect(none.getAttribute('name')).toBe('nota-tt9000101')
  expect((none as HTMLInputElement).checked).toBe(true)
  expect(within(form).getByText(SEEN_CHECK.marked(1))).toBeTruthy()
  // The marked tile links to its Nota and says the one chosen (#1291).
  const toRating = within(form).getByRole('link', {
    name: SEEN_CHECK.tileRating(undefined),
  })
  expect(
    document
      .getElementById(toRating.getAttribute('href')!.slice(1))
      ?.contains(scale),
  ).toBe(true)
  await user.click(within(scale).getByRole('radio', { name: 'Nota 8' }))
  expect(toRating.textContent).toBe(SEEN_CHECK.tileRating('8'))
  await user.click(within(form).getByRole('checkbox', { name: /Maré Baixa/u }))
  expect(within(form).getByText(SEEN_CHECK.marked(2))).toBeTruthy()
  await user.click(farol)
  expect(within(form).getByText(SEEN_CHECK.marked(1))).toBeTruthy()
  expect(
    within(form).queryByRole('group', {
      name: SEEN_CHECK.rating('O Farol de Areia (2012)'),
    }),
  ).toBeNull()
})

it('on the link, her own grid carries the link and no name over it', () => {
  render(
    <SeenCheck
      people={[TEO]}
      action="/participar/vistos"
      fields={{ sessao: 's', chave: 'k' }}
      self
      failed
    />,
  )
  const form = screen.getByRole('form', { name: SEEN_CHECK.legend('Teo') })
  expect(
    form.querySelector<HTMLInputElement>('input[name="chave"]')?.value,
  ).toBe('k')
  expect(screen.getByText(SEEN_CHECK.showOwn(5))).toBeTruthy()
  // Open, the line says it folds (#1291).
  expect(screen.getByText(SEEN_CHECK.hideOwn(5))).toBeTruthy()
  // A failed post comes back open.
  expect(form.closest('details')?.open).toBe(true)
  expect(screen.getByText(SEEN_CHECK.lead([VOCE]))).toBeTruthy()
  expect(screen.getByText(SEEN_CHECK.failed)).toBeTruthy()
})

it('shows nothing when no one has films to mark', () => {
  const { container } = render(
    <SeenCheck people={[{ ...TEO, films: [] }]} action="/x" />,
  )
  expect(container.textContent).toBe('')
})

it('on the link, after Pronto, says the marks were kept instead of the grid', () => {
  const link = { sessao: 's', chave: 'k' }
  const { rerender } = render(
    <LinkSeenCheck person={TEO} link={link} answered="feito" left={2} />,
  )
  expect(screen.getByRole('status').textContent).toBe(SEEN_CHECK.done(2))
  expect(SEEN_CHECK.done(2)).toBe('2 filmes saíram: você já viu.')
  // The Cartaz's Pronto says it too, for anyone's marks (#1291).
  expect(SEEN_CHECK.done(2, false)).toBe('Já vistos salvos. 2 saíram da lista.')
  expect(screen.queryByRole('form')).toBeNull()
  rerender(<LinkSeenCheck person={TEO} link={link} answered="erro" />)
  expect(screen.getByText(SEEN_CHECK.failed)).toBeTruthy()
  expect(
    screen
      .getByRole('form', { name: SEEN_CHECK.legend('Teo') })
      .getAttribute('action'),
  ).toBe('/participar/vistos')
  rerender(<LinkSeenCheck person={null} link={link} />)
  expect(screen.queryByRole('form')).toBeNull()
})

it('on the Cartaz, folds every grid under one line (#1036)', () => {
  render(<SeenCheck people={[TEO, IARA]} action="/sessoes/s/vistos" />)
  const line = screen.getByText(SEEN_CHECK.folded(['Teo', 'Iara']))
  const fold = line.closest('details')!
  expect(fold.open).toBe(false)
  expect(
    fold.contains(screen.getByRole('form', { name: SEEN_CHECK.legend('Teo') })),
  ).toBe(true)
})

it('names the Dono who looks as “Você”, first (#1096)', () => {
  render(
    <SeenCheck people={[TEO, IARA]} action="/sessoes/s/vistos" viewer="iara" />,
  )
  expect(screen.getByText('Você e Teo têm filmes para marcar')).toBeTruthy()
  const own = screen.getByRole('form', { name: 'Filmes que você já viu' })
  expect(own.closest('details')?.querySelector('summary')?.textContent).toMatch(
    /^Você: \d+ filmes? para marcar$/u,
  )
  expect(
    own.querySelector<HTMLInputElement>('input[name="presente"]')?.value,
  ).toBe('iara')
  expect(
    screen.getByRole('form', { name: SEEN_CHECK.legend('Teo') }),
  ).toBeTruthy()
})

it('on a Cartaz with one Presente to ask, names her, never “cada um” (#1354)', () => {
  const { rerender } = render(
    <SeenCheck people={[TEO]} action="/sessoes/s/vistos" viewer="teo" />,
  )
  expect(screen.getByText(/^Toque nos filmes que você já viu\./u)).toBeTruthy()
  rerender(<SeenCheck people={[TEO]} action="/sessoes/s/vistos" />)
  expect(screen.getByText(/^Toque nos filmes que Teo já viu\./u)).toBeTruthy()
  rerender(<SeenCheck people={[TEO, IARA]} action="/sessoes/s/vistos" />)
  expect(screen.getByText(/que cada um já viu/u)).toBeTruthy()
})

it('folds two films of a saga into one cover that posts the whole saga, unchecked ones out (#1491)', async () => {
  const user = userEvent.setup()
  render(<SeenCheck people={[ROSA]} action="/sessoes/s/vistos" />)
  const form = screen.getByRole<HTMLFormElement>('form', {
    name: SEEN_CHECK.legend('Rosa'),
  })
  // Two films and one saga cover in place of Cais and Cais 4.
  expect(within(form).queryByRole('checkbox', { name: /^Cais/u })).toBeNull()
  const cover = within(form).getByRole('checkbox', {
    name: SEEN_CHECK.saga('Trilogia do Cais', 4),
  })
  expect(within(form).getAllByRole('checkbox')).toHaveLength(3)
  await user.click(cover)
  // The whole saga, checked; Cais 2, already seen, is not posted.
  const posted = () => new FormData(form).getAll('filme')
  expect(posted()).toEqual(['tt9016501', 'tt9016503', 'tt9016504'])
  expect(within(form).getByText(SEEN_CHECK.marked(3))).toBeTruthy()
  expect(
    within(form).getByRole('checkbox', { name: /Cais 2/u }),
  ).toHaveProperty('disabled', true)
  await user.click(within(form).getByRole('checkbox', { name: /Cais 3/u }))
  expect(posted()).toEqual(['tt9016501', 'tt9016504'])
  expect(
    within(form).getByRole('link', { name: SEEN_CHECK.sagaTile(2, 3) }),
  ).toBeTruthy()
  await user.click(
    within(form).getByRole('checkbox', { name: /O Farol de Areia/u }),
  )
  expect(posted()).toEqual(['tt9000101', 'tt9016501', 'tt9016504'])
  await user.click(cover)
  expect(posted()).toEqual(['tt9000101'])
})
