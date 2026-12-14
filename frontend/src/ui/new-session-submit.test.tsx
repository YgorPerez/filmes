// @vitest-environment happy-dom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { NewSession } from './new-session'
import { copy, goTo, night, OPTIONS, posted, show } from './new-session.fixture'
import { REQUEST_STEPS } from './request-step-events'

afterEach(cleanup)

{
  // The "Nova Sessão" form as the Dono fills it: what it posts is what the
  // server reads (`parseSessionRequest`, the same reader the route uses).
  // Here stay the cases no story plays: the Restrições and the drafts a
  // story does not set up. The twelve steps of #1531 are in
  // `new-session-steps.test`. What the form shows and posts as it opens is in `new-session.stories`.

  describe('the Nova Sessão form, what it posts', () => {
    it('asks for Séries de TV with the Série toggle (#512)', async () => {
      const { user, form } = show()
      await goTo(user, 'tipo')
      const kinds = screen.getByRole('radiogroup', { name: copy.kind })
      expect(
        within(kinds).getByRole<HTMLInputElement>('radio', {
          name: copy.kinds.filme,
        }).checked,
      ).toBe(true)
      // Two choices and nothing under them (#1579).
      expect(within(kinds).getAllByRole('radio')).toHaveLength(2)
      expect(
        within(
          document.getElementById('passo-tipo') as HTMLElement,
        ).queryByRole('button', { name: REQUEST_STEPS.any }),
      ).toBeNull()

      await user.click(
        within(kinds).getByRole('radio', { name: copy.kinds.serie }),
      )

      expect(posted(form)).toEqual({
        ok: { attendees: ['bruno'], rule: 'default', moods: [], kind: 'show' },
      })
    })
  })

  describe('the Nova Sessão form, what it posts, third part', () => {
    it('offers the Nota mínima from 7,5 to 9,5 and says it on the bar', async () => {
      const { user } = show()
      await goTo(user, 'limites')
      const select = screen.getByLabelText(copy.minRating)
      expect(
        within(select)
          .getAllByRole('option')
          .map((o) => o.textContent),
      ).toEqual([copy.minRatingNone, '7,5+', '8+', '8,5+', '9+', '9,5+'])

      await user.selectOptions(select, '8.5')

      // On the bar and on the summary's Limites line (#1480).
      await goTo(user, 'resumo')
      expect(night()).toContain('nota 8,5+')
      expect(
        screen.getByRole('button', { name: /^Limites: .*nota 8,5\+/ }),
      ).toBeTruthy()
    })
  })

  describe('the Nova Sessão form, what it posts, fifth part', () => {
    it('comes open with a Nota mínima or votes asked, and keeps an odd vote count', () => {
      render(
        <NewSession
          options={OPTIONS}
          draft={{
            fields: {
              attendees: ['bruno'],
              moods: [],
              minRating: 9,
              minVotes: 2500,
            },
            reading: null,
          }}
        />,
      )
      expect(screen.getByLabelText(copy.minRating)).toHaveProperty('value', '9')
      expect(screen.getByLabelText(copy.minVotes)).toHaveProperty(
        'value',
        '2500',
      )
    })
  })
}
