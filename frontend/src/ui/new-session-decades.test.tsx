// @vitest-environment happy-dom
import { cleanup, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { copy, goTo, posted, show } from './new-session.fixture'
import { REQUEST_STEPS } from './request-step-events'

afterEach(cleanup)

{
  // The "Nova Sessão" form as the Dono fills it: what it posts is what the
  // server reads (`parseSessionRequest`, the same reader the route uses).
  // Here stay the cases no story plays: the Restrições and the drafts a
  // story does not set up. The twelve steps of #1531 are in
  // `new-session-steps.test`. What the form shows and posts as it opens is in `new-session.stories`.

  describe('the Nova Sessão form, what it posts, fourth part', () => {
    it('takes decades in or out, the Galeria’s three-state chips, and three taps back to normal (#1506, #1556, #1579)', async () => {
      const { user, form } = show()
      // In Gênero e época (#1531), out of the Limites.
      await goTo(user, 'genero')
      const box = document.getElementById('passo-genero') as HTMLElement
      const step = within(box)
      const chip = (name: string) =>
        step.getByRole('button', { name: new RegExp(`^${name}(?![0-9])`, 'u') })
      // No "Tanto faz" on the step (#1579).
      expect(step.queryByRole('button', { name: REQUEST_STEPS.any })).toBeNull()

      await user.click(chip('anos 80'))
      await user.click(chip('anos 90'))
      // A second tap excludes, as in Explorar's Mais filtros.
      await user.click(chip('anos 2000'))
      await user.click(chip('anos 2000'))
      expect(chip('anos 2000').getAttribute('data-state')).toBe('exclude')
      expect(posted(form)).toMatchObject({
        ok: {
          filters: {
            include: { decades: [1980, 1990] },
            exclude: { decades: [2000] },
          },
        },
      })
      await goTo(user, 'resumo')
      expect(
        screen.getByRole('button', {
          name: /^Gênero: anos 80 e 90 · sem anos 2000/,
        }),
      ).toBeTruthy()

      // A year typed clears the decades; a decade chosen clears the years.
      await goTo(user, 'genero')
      await user.type(step.getByLabelText(copy.since, { exact: false }), '1975')
      expect(chip('anos 80').getAttribute('data-state')).toBe('none')
      expect(posted(form)).toMatchObject({ ok: { since: 1975 } })
      expect(
        (posted(form) as { ok: { filters?: unknown } }).ok.filters,
      ).toBeUndefined()
      await user.click(chip('anos 70'))
      expect(
        (step.getByLabelText(copy.since, { exact: false }) as HTMLInputElement)
          .value,
      ).toBe('')
      expect(posted(form)).toMatchObject({
        ok: { filters: { include: { decades: [1970] } } },
      })

      // Three taps bring a chip back to normal.
      await user.click(chip('Drama'))
      for (const name of ['Drama', 'Drama', 'anos 70', 'anos 70'])
        await user.click(chip(name))
      expect(
        (posted(form) as { ok: { filters?: unknown } }).ok.filters,
      ).toBeUndefined()
    })
  })
}
