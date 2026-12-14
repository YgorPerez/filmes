// @vitest-environment happy-dom
import { cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { call, copy, posted, show, openAdjust } from './new-session.fixture'

afterEach(cleanup)

{
  // The "Nova Sessão" form as the Dono fills it: what it posts is what the
  // server reads (`parseSessionRequest`, the same reader the route uses).
  // Here stay the cases no story plays: the Restrições and the drafts a
  // story does not set up. The twelve steps of #1531 are in
  // `new-session-steps.test`. What the form shows and posts as it opens is in `new-session.stories`.

  describe('the Nova Sessão form, what it posts, second part', () => {
    it('posts the Presentes, the Regra, the Climas and every Restrição', async () => {
      const { user, form } = show()
      await call(user, 'Iara')
      await openAdjust(user)
      await user.click(
        screen.getByRole('radio', { name: copy.rules.de, hidden: true }),
      )
      await user.selectOptions(
        screen.getByRole('combobox', { name: /^De quem/, hidden: true }),
        'iara',
      )
      await user.click(
        screen.getByRole('button', { name: /^pra rir/u, hidden: true }),
      )
      await user.type(screen.getByLabelText(copy.count, { exact: false }), '3')
      await user.type(
        screen.getByLabelText(copy.words, { exact: false }),
        'só nós',
      )
      await user.type(
        screen.getByLabelText(copy.duration, { exact: false }),
        '100',
      )
      await user.type(
        screen.getByLabelText(copy.since, { exact: false }),
        '1980',
      )
      await user.type(
        screen.getByLabelText(copy.until, { exact: false }),
        '2000',
      )
      await user.type(
        screen.getByLabelText(copy.triggers, { exact: false }),
        'animal morre',
      )
      // On by default (#996): a tap turns it off, in the Limites step
      // (#1505).
      await user.click(
        screen.getByRole('checkbox', { name: copy.unseen, hidden: true }),
      )
      await user.click(
        screen.getByRole('checkbox', { name: copy.noSlow, hidden: true }),
      )
      await user.click(
        screen.getByRole('checkbox', { name: copy.noViolence, hidden: true }),
      )
      await user.click(
        screen.getByRole('checkbox', { name: copy.noSad, hidden: true }),
      )
      await user.click(
        screen.getByRole('checkbox', {
          name: copy.watchlistOnly,
          hidden: true,
        }),
      )
      await user.selectOptions(screen.getByLabelText(copy.minRating), '8')
      await user.selectOptions(screen.getByLabelText(copy.minVotes), '100000')
      await user.click(
        screen.getByRole('radio', {
          name: copy.seriesOrders.todos,
          hidden: true,
        }),
      )

      expect(posted(form)).toEqual({
        ok: {
          attendees: ['bruno', 'iara'],
          rule: 'by',
          by: 'iara',
          moods: ['pra rir'],
          count: 3,
          request: 'só nós',
          maxDuration: 100,
          since: 1980,
          until: 2000,
          triggers: ['animal morre'],
          unseen: false,
          noSlow: true,
          noViolence: true,
          noSad: true,
          minRating: 8,
          minVotes: 100000,
          watchlistOnly: true,
          seriesOrder: 'all',
        },
      })
    })
  })
}
