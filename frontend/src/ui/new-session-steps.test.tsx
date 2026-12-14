// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { SEED_GRID } from './request-limits'
import { NewSession } from './new-session'
import {
  copy,
  goTo,
  OPTIONS,
  posted,
  show,
  showDraft,
  type NewSessionDraft,
} from './new-session.fixture'
import { SESSIONS } from './session-actions'

afterEach(cleanup)

{
  // The Nova Sessão form's Série and refusals, the Catálogo search and the
  // Programas, split from `new-session.test.tsx` to keep each file under its
  // time ceiling.

  describe('the Nova Sessão form, the Série and refusals', () => {
    it('starts the Série na ordem at its default, marked, and offers the other two', async () => {
      const { user, form } = show()
      await goTo(user, 'grupo')
      const group = screen.getByRole('region', { name: copy.seriesOrder })
      const radios = within(group).getAllByRole('radio')

      expect(radios.map((r) => r.closest('label')?.textContent)).toEqual([
        `${copy.seriesOrders.anterior} · ${copy.seriesOrderDefault}`,
        copy.seriesOrders.todos,
        copy.seriesOrders['tanto-faz'],
      ])
      expect(radios.map((r) => (r as HTMLInputElement).checked)).toEqual([
        true,
        false,
        false,
      ])
      await user.click(
        screen.getByRole('radio', { name: copy.seriesOrders['tanto-faz'] }),
      )
      expect(posted(form)).toMatchObject({ ok: { seriesOrder: 'off' } })
    })

    it('takes an age the sentence read on its chips, or off (#1276)', async () => {
      const form = showDraft({
        fields: { attendees: ['bruno'], rule: 'default', child: 7 },
        reading: null,
      })
      const user = userEvent.setup({ delay: null })
      const ages = within(
        screen.getByRole('radiogroup', {
          name: copy.youngestAge,
          hidden: true,
        }),
      )
      await user.click(ages.getByRole('radio', { name: 'L', hidden: true }))
      expect(posted(form)).toMatchObject({ ok: { child: 0 } })
      await user.click(
        ages.getByRole('radio', { name: copy.childNone, hidden: true }),
      )
      expect(posted(form)).toMatchObject({ ok: { child: false } })
    })

    it('refuses “o gosto de uma Pessoa” for someone who is not a Presente', async () => {
      const { user, form } = show()
      await goTo(user, 'grupo')
      await user.click(screen.getByRole('radio', { name: copy.rules.de }))
      await user.selectOptions(
        screen.getByRole('combobox', { name: /^De quem/ }),
        'quim',
      )
      expect(posted(form)).toEqual({ refused: 'de' })
    })

    it('refuses no Presente', async () => {
      const { user, form } = show()
      await user.click(screen.getByRole('checkbox', { name: /Bruno/ }))
      expect(posted(form)).toEqual({ refused: 'presentes' })
    })
  })

  const MARE = {
    query: 'mare',
    found: {
      query: 'mare',
      films: [
        {
          id: 'tt9000102',
          title: 'Maré Baixa',
          year: 2015,
          votes: 32000,
          rating: null,
          directors: ['Helena Prado'],
          brTitle: null,
          originalTitle: null,
          exact: false,
        },
      ],
      people: [],
      genres: [],
      shows: [],
      series: [],
    },
  }

  describe('the Catálogo search', () => {
    it('adds the film the Catálogo search found to “parecido com”, in place', async () => {
      render(<NewSession options={OPTIONS} search={MARE} similar="tt9000101" />)
      const form = screen.getByRole('form', {
        name: SESSIONS.form.label,
      }) as HTMLFormElement
      const user = userEvent.setup({ delay: null })

      // The search the page came back with opens the Parecido step on it
      // (#1480).
      await user.click(screen.getByRole('option', { name: /^Maré Baixa/ }))
      expect(posted(form)).toMatchObject({
        ok: { similar: ['tt9000101', 'tt9000102'] },
      })
      // Taken twice, it is still one film; its × lets it go. The field keeps
      // the text, so the list opens again on it.
      await user.click(
        screen.getByRole('combobox', { name: SESSIONS.form.searchLabel }),
      )
      await user.click(screen.getByRole('option', { name: /^Maré Baixa/ }))
      await user.click(
        screen.getByRole('button', {
          name: SEED_GRID.remove('Maré Baixa (2015)'),
        }),
      )
      expect(new FormData(form).get('parecido')).toBe('tt9000101')
    })
  })

  describe('the Programas (#402)', () => {
    /** The form as the child Programa's chip leaves it: what the Dono had,
     * and the Programa's fields on top. */
    const CHILD_NIGHT: NewSessionDraft = {
      fields: {
        attendees: ['bruno', 'iara'],
        rule: 'default',
        moods: ['leve', 'pra rir'],
        noMoods: ['tenso'],
        child: 0,
        maxDuration: 110,
        noSad: true,
      },
      reading: null,
    }

    it('keeps an age the chips do not offer among them, in order', () => {
      showDraft({ ...CHILD_NIGHT, fields: { ...CHILD_NIGHT.fields, child: 7 } })
      const ages = within(
        screen.getByRole('radiogroup', {
          name: copy.youngestAge,
          hidden: true,
        }),
      )
      expect(
        (
          ages.getByRole('radio', {
            name: '7',
            hidden: true,
          }) as HTMLInputElement
        ).checked,
      ).toBe(true)
      expect(
        ages
          .getAllByRole('radio', { hidden: true })
          .map((r) => r.closest('label')?.textContent),
      ).toEqual(['L', '7', '10', '12'])
    })

    it('is the one child control, on the youngest child’s age (#1276)', () => {
      const options = {
        ...OPTIONS,
        people: [
          ...OPTIONS.people,
          { person: 'teo', name: 'Teo', owner: false, childAge: 9 },
        ],
      }
      const fields = { ...CHILD_NIGHT.fields, attendees: ['bruno', 'teo'] }
      render(
        <NewSession
          options={options}
          draft={{ ...CHILD_NIGHT, fields: { ...fields, child: 9 } }}
        />,
      )
      const ages = within(
        screen.getByRole('radiogroup', {
          name: copy.youngestAge,
          hidden: true,
        }),
      )
      expect(
        (
          ages.getByRole('radio', {
            name: '9',
            hidden: true,
          }) as HTMLInputElement
        ).checked,
      ).toBe(true)
      expect(screen.getByText(copy.youngestAgeOf('Teo', 9))).toBeTruthy()
      // Neither the "por causa de" box nor a select in "Ajustar".
      expect(
        screen.queryByRole('checkbox', {
          name: /Criança de 9 anos/,
          hidden: true,
        }),
      ).toBeNull()
      expect(
        screen.queryByRole('combobox', { name: copy.child, hidden: true }),
      ).toBeNull()
    })

    it('says one end of the years on the bar', () => {
      showDraft({
        ...CHILD_NIGHT,
        fields: { ...CHILD_NIGHT.fields, since: 1990 },
      })
      // On the bar and on the summary's Limites line (#1480).
      expect(screen.getAllByText(/de 1990 em diante/u)).toHaveLength(2)
      cleanup()
      showDraft({
        ...CHILD_NIGHT,
        fields: { ...CHILD_NIGHT.fields, until: 1979, minVotes: 50_000 },
      })
      expect(
        screen.getByText(/até 1979 · 50\.000\+ votos no IMDb/u),
      ).toBeTruthy()
    })

    it('shows no child control when the night had the limit off and no child comes (#1116, #1276)', () => {
      showDraft({
        fields: { attendees: ['bruno'], rule: 'default', child: false },
        reading: null,
      })
      expect(
        screen.queryByRole('radiogroup', { name: copy.youngestAge }),
      ).toBeNull()
      expect(
        screen.queryByRole('combobox', { name: copy.child, hidden: true }),
      ).toBeNull()
    })

    it('shows no Programas when there are none', () => {
      render(<NewSession options={{ ...OPTIONS, presets: [] }} />)
      // The sentence is still a way to the summary (#1480).
      expect(screen.getByLabelText(copy.words, { exact: false })).toBeTruthy()
      expect(
        screen.queryByRole('button', { name: 'Encontro', hidden: true }),
      ).toBeNull()
    })
  })
}
