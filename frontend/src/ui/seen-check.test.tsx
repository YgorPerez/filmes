// @vitest-environment happy-dom
// Quem já viu? (#543) on the Link da Sessão: her poster grid, one tap per
// film and its Nota (#1542), posted as a plain form with the link.
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it } from 'vite-plus/test'
import { LinkSeenCheck } from './seen-check'
import { SEEN_CHECK, VOCE } from './seen-check.copy'
import { ROSA, TEO } from './seen-check.fixture'

afterEach(cleanup)

const LINK = { sessao: 's', chave: 'k' }

it('posts her marks with the link, each with its Nota, asked once marked (#1542)', async () => {
  const user = userEvent.setup()
  render(<LinkSeenCheck person={TEO} link={LINK} />)
  const form = screen.getByRole('form', { name: SEEN_CHECK.legend('Teo') })
  expect(form.getAttribute('action')).toBe('/participar/vistos')
  expect(
    form.querySelector<HTMLInputElement>('input[name="chave"]')?.value,
  ).toBe('k')
  expect(
    form.querySelector<HTMLInputElement>('input[name="presente"]')?.value,
  ).toBe('teo')
  // Folded under her line until she opens it.
  expect(form.closest('details')?.open).toBe(false)
  expect(screen.getByText(SEEN_CHECK.showOwn(5))).toBeTruthy()
  expect(screen.getByText(SEEN_CHECK.lead([VOCE]))).toBeTruthy()
  const farol = within(form).getByRole('checkbox', {
    name: 'O Farol de Areia (2012)',
  })
  expect(farol.getAttribute('name')).toBe('filme')
  expect(within(form).queryByRole('radio')).toBeNull()
  // Nothing marked, nothing to send (#1425).
  const send = within(form).getByRole('button', { name: SEEN_CHECK.send })
  expect(send).toHaveProperty('disabled', true)

  await user.click(farol)
  // Marked without a Nota is not marked yet: nothing to send (#1542).
  expect(send).toHaveProperty('disabled', true)
  expect(within(form).getByText(SEEN_CHECK.marked(0))).toBeTruthy()
  // The shared Escala de nota under the grid, with no "Sem nota" (#1226).
  const scale = within(form).getByRole('group', {
    name: SEEN_CHECK.rating('O Farol de Areia (2012)'),
  })
  expect(within(scale).queryByRole('radio', { name: 'Sem nota' })).toBeNull()
  expect(
    within(scale).getByRole('radio', { name: 'Nota 8' }).getAttribute('name'),
  ).toBe('nota-tt9000101')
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
  expect(within(form).getByText(SEEN_CHECK.marked(1))).toBeTruthy()
  expect(send).toHaveProperty('disabled', false)
  await user.click(within(form).getByRole('checkbox', { name: /Maré Baixa/u }))
  expect(within(form).getByText(SEEN_CHECK.marked(1))).toBeTruthy()
  await user.click(farol)
  expect(within(form).getByText(SEEN_CHECK.marked(0))).toBeTruthy()
  expect(
    within(form).queryByRole('group', {
      name: SEEN_CHECK.rating('O Farol de Areia (2012)'),
    }),
  ).toBeNull()
})

it('shows nothing when she has no films to mark', () => {
  const { container } = render(
    <LinkSeenCheck person={{ ...TEO, films: [] }} link={LINK} />,
  )
  expect(container.textContent).toBe('')
})

it('after Pronto, says the marks were kept instead of the grid', () => {
  const { rerender } = render(
    <LinkSeenCheck person={TEO} link={LINK} answered="feito" left={2} />,
  )
  expect(screen.getByRole('status').textContent).toBe(SEEN_CHECK.done(2))
  expect(SEEN_CHECK.done(2)).toBe('2 filmes saíram: você já viu.')
  expect(screen.queryByRole('form')).toBeNull()
  rerender(<LinkSeenCheck person={TEO} link={LINK} answered="erro" />)
  // A failed post comes back open.
  expect(screen.getAllByText(SEEN_CHECK.failed).length).toBeGreaterThan(0)
  const form = screen.getByRole('form', { name: SEEN_CHECK.legend('Teo') })
  expect(form.closest('details')?.open).toBe(true)
  expect(screen.getByText(SEEN_CHECK.hideOwn(5))).toBeTruthy()
  rerender(<LinkSeenCheck person={null} link={LINK} />)
  expect(screen.queryByRole('form')).toBeNull()
})

it('folds two films of a saga into one cover that posts the whole saga, unchecked ones out (#1491)', async () => {
  const user = userEvent.setup()
  render(<LinkSeenCheck person={ROSA} link={LINK} />)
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
  // The whole saga, checked; Cais 2, already seen, is not posted. A
  // saga's films go apart from the single ones, which need a Nota (#1542).
  const posted = () => [
    ...new FormData(form).getAll('filme'),
    ...new FormData(form).getAll('saga-filme'),
  ]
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
