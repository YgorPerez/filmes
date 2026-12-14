// @vitest-environment happy-dom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { NewSession } from './new-session'
import {
  call,
  copy,
  goTo,
  night,
  OPTIONS,
  posted,
  show,
  openAdjust,
} from './new-session.fixture'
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
