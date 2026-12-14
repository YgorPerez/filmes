// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { NewSession } from './new-session'
import { copy, goTo, OPTIONS, posted } from './new-session.fixture'
import { SESSIONS } from './session-actions'
import { REQUEST_STEPS } from './request-step-events'
import { ERA } from './dj-panel.fixture'
import { OFFERED } from './only-ours.fixture'

afterEach(cleanup)

{
  // The Nova Sessão in twelve steps and a summary (#1531): no Ajustar, each
  // Galeria filter in its step, posted as the list filters, and Novo ↔
  // Clássico left out of the Painel.

  describe('the twelve steps, the filters and the Painel (#1531)', () => {
    it('asks the Galeria’s filters in their steps, and posts them as the list filters', async () => {
      render(<NewSession options={{ ...OPTIONS, services: OFFERED }} />)
      const form = screen.getByRole('form', {
        name: SESSIONS.form.label,
      }) as HTMLFormElement
      const user = userEvent.setup({ delay: null })
      await goTo(user, 'onde')
      const onde = within(document.getElementById('passo-onde') as HTMLElement)
      // The services and the offer types hang on Só o que temos (#1581).
      expect(onde.queryByRole('checkbox', { name: 'Aluguel' })).toBeNull()
      await user.click(onde.getByRole('radio', { name: 'Só o que temos' }))
      await user.click(onde.getByRole('checkbox', { name: 'Netflix' }))
      await user.click(onde.getByRole('button', { name: /^Netflix/ }))
      await user.click(onde.getByRole('checkbox', { name: 'Aluguel' }))
      await goTo(user, 'genero')
      const genero = within(
        document.getElementById('passo-genero') as HTMLElement,
      )
      await user.click(genero.getByRole('button', { name: /^Drama/ }))
      await goTo(user, 'origem')
      const origem = within(
        document.getElementById('passo-origem') as HTMLElement,
      )
      await user.click(origem.getByRole('button', { name: /^Brasil/ }))
      await user.click(
        origem.getByRole('checkbox', {
          name: REQUEST_STEPS.gallery.topRated,
        }),
      )
      await user.selectOptions(
        origem.getByLabelText(REQUEST_STEPS.gallery.ageRating),
        '12',
      )

      expect(posted(form)).toMatchObject({
        ok: {
          onlyOurs: { services: [8] },
          filters: {
            include: { genres: ['Drama'], services: [8], countries: ['Q155'] },
            offerTypes: ['rent'],
            topRated: true,
            maxAgeRating: '12',
          },
        },
      })
      await goTo(user, 'resumo')
      expect(
        screen.getByRole('button', {
          name: /^Onde: só em Netflix · Netflix · conta aluguel/,
        }),
      ).toBeTruthy()
      expect(
        screen.getByRole('button', {
          name: /^Origem: Brasil · os 250 de maior nota · classificação até 12/,
        }),
      ).toBeTruthy()
    })
  })

  describe('the twelve steps, the filters and the Painel (#1531), second part', () => {
    it('leaves Novo ↔ Clássico out of the Painel, and keeps a step a draft had', () => {
      render(
        <NewSession
          options={{ ...OPTIONS, sliders: [...OPTIONS.sliders, ERA] }}
          draft={{
            fields: { attendees: ['bruno'], moods: [], panel: { era: 4 } },
            reading: null,
          }}
          step="painel"
        />,
      )
      const painel = within(
        document.getElementById('passo-painel') as HTMLElement,
      )
      expect(painel.getAllByRole('slider')).toHaveLength(1)
      expect(
        posted(
          screen.getByRole('form', { name: copy.label }) as HTMLFormElement,
        ),
      ).toMatchObject({ ok: { panel: { era: 4 } } })
    })
  })
}
