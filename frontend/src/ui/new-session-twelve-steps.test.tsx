// @vitest-environment happy-dom
import userEvent from '@testing-library/user-event'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { ADJUST } from './request-limits'
import { NewSession } from './new-session'
import {
  copy,
  goTo,
  OPTIONS,
  show,
  showDraft,
  DRAFT,
} from './new-session.fixture'
import { PROGRAMS } from './session-actions'
import { REQUEST_STEPS } from './request-step-events'
import { STALE } from './stale-sessions.fixture'
import { STEPS } from './request-summary'

afterEach(cleanup)

{
  describe('the Nova Sessão form, Mais opções (#346)', () => {
    it('gives the on/off Restrições one pill shape', async () => {
      const { user } = show()
      await goTo(user, 'limites')
      const shapes = [
        copy.noSlow,
        copy.noViolence,
        copy.noSad,
        copy.watchlistOnly,
      ].map(
        (name) =>
          screen.getByRole('checkbox', { name, hidden: true }).closest('label')
            ?.className,
      )
      expect(new Set(shapes).size).toBe(1)
    })
  })
}

{
  // Como foi? on step 1 of Pedir filme is a thin line, not Hoje's cards
  // (#1655), and leaves with step 1.

  describe('Como foi? on Pedir filme (#1655)', () => {
    it('is one line with Contar on step 1, and gone on the next step', async () => {
      render(
        <NewSession
          options={OPTIONS}
          stale={{ sessions: STALE.slice(0, 1), today: '2026-11-22' }}
        />,
      )
      expect(screen.queryByRole('heading', { name: /^Como foi/ })).toBeNull()
      expect(
        screen.queryByRole('button', { name: /^Não vimos nada/ }),
      ).toBeNull()
      expect(
        screen.getByRole('link', { name: 'Contar' }).getAttribute('href'),
      ).toMatch(/\/sessoes\/2026-11-21-teo\/contar$/u)
      await goTo(userEvent.setup({ delay: null }), 'tipo')
      expect(screen.queryByRole('link', { name: 'Contar' })).toBeNull()
    })
  })
}

{
  // The Nova Sessão in twelve steps and a summary (#1531): no Ajustar, each
  // Galeria filter in its step, posted as the list filters, and Novo ↔
  // Clássico left out of the Painel.

  describe('the twelve steps (#1531)', () => {
    const titles = () => STEPS.map((step) => REQUEST_STEPS.steps[step].line)

    it('has no Ajustar: the summary has a line per step, and a draft’s choices on their lines', async () => {
      showDraft(DRAFT, undefined, 'resumo')
      expect(screen.queryByRole('button', { name: /^Ajustar/ })).toBeNull()
      expect(screen.queryByText(/Ajuste fino/)).toBeNull()
      const lines = screen
        .getAllByRole('button', { name: /\. Mudar$/ })
        .map((b) => b.getAttribute('aria-label') ?? '')
      expect(lines.map((line) => line.split(':')[0]).toSorted()).toEqual(
        titles().toSorted(),
      )
      expect(lines.find((line) => line.startsWith('Grupo:'))).toBe(
        `Grupo: lista de 3 · ${ADJUST.rules.de}. Mudar`,
      )
      expect(lines.find((line) => line.startsWith('Gênero:'))).toBe(
        'Gênero: entre 1990 e 1999. Mudar',
      )
      expect(lines.find((line) => line.startsWith('Limites:'))).toMatch(
        /nada lento/,
      )
    })

    it('leads with the steps she set, folds the rest in one line, and has Salvar como Programa above them (#1593)', () => {
      showDraft(
        { fields: { attendees: ['bruno'], moods: ['leve'] }, reading: null },
        undefined,
        'resumo',
      )
      const step = document.getElementById('passo-resumo') as HTMLElement
      const lines = within(step)
        .getAllByRole('button', { name: /\. Mudar$/ })
        .map((b) => b.getAttribute('aria-label') ?? '')
      const set = lines.filter((line) => !line.endsWith(': Tanto faz. Mudar'))
      // Quem, Tipo, Clima and the Limites (Só filmes que ninguém viu, on by
      // default) say something: they come first.
      expect(set.map((line) => line.split(':')[0])).toEqual([
        'Quem',
        'Tipo',
        'Clima',
        'Limites',
      ])
      expect(lines.slice(0, set.length)).toEqual(set)
      const fold = within(step)
        .getByText(REQUEST_STEPS.summary.more(STEPS.length - 4))
        .closest('details') as HTMLElement
      expect(fold.hasAttribute('open')).toBe(false)
      expect(
        within(fold).getAllByRole('button', { name: /: Tanto faz\. Mudar$/ }),
      ).toHaveLength(STEPS.length - 4)
      // Salvar como Programa between the steps set and the fold.
      const save = within(step).getByText(PROGRAMS.save.summary)
      expect(
        save.compareDocumentPosition(fold) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    })

    it('comes back on the step of a refusal’s field', () => {
      for (const [refusal, step] of [
        ['quantos', 'grupo'],
        ['de', 'grupo'],
        ['anos', 'genero'],
        ['duracao', 'tempo'],
        ['presentes', 'quem'],
      ] as const) {
        render(<NewSession options={OPTIONS} refusal={refusal} />)
        expect(
          screen.getByRole('heading', {
            level: 1,
            name: REQUEST_STEPS.steps[step].title,
          }),
        ).toBeTruthy()
        cleanup()
      }
    })
  })
}
