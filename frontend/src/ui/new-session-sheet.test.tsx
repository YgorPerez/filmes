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
  posted,
  show,
  showDraft,
  night,
  onSheet,
  DRAFT,
} from './new-session.fixture'
import { SESSIONS, PROGRAMS } from './session-actions'
import { REQUEST_STEPS } from './request-step-events'
import { STALE } from './stale-sessions.fixture'
import { ERA } from './dj-panel.fixture'
import { OFFERED } from './only-ours.fixture'
import { STEPS } from './request-summary'

afterEach(cleanup)

{
  // The Nova Sessão form's list filters (#989), in their steps (#1531), and Mais opções (#346), split
  // from `new-session.test.tsx` to keep each file under its time ceiling.

  describe('the Nova Sessão form, the filter sheet (#989)', () => {
    it('posts the people the name page sent, as Com (#650)', () => {
      render(<NewSession options={OPTIONS} withPeople="Q9000006" />)
      const form = screen.getByRole('form', { name: SESSIONS.form.label })

      expect(posted(form as HTMLFormElement)).toEqual({
        ok: {
          attendees: ['bruno'],
          rule: 'default',
          moods: [],
          withPeople: ['Q9000006'],
        },
      })
    })

    it('keeps the people a draft asked', () => {
      render(
        <NewSession
          options={OPTIONS}
          draft={{
            fields: { attendees: ['bruno'], withPeople: ['Q9000001'] },
            reading: null,
          }}
        />,
      )
      const form = screen.getByRole('form', { name: SESSIONS.form.label })
      expect(posted(form as HTMLFormElement)).toMatchObject({
        ok: { withPeople: ['Q9000001'] },
      })
    })
  })

  describe('the Nova Sessão form, the filter sheet (#989), second part', () => {
    it('posts Só de and Nada de a Clima and the list filters, each included or excluded', async () => {
      const { user, form } = show()
      await onSheet(user, [
        ['Drama', 1],
        ['Terror', 2],
        ['tenso', 1],
        ['pra rir', 2],
      ])
      // "Só esses climas": the Climas that puxam keep only theirs (#1580).
      await user.click(
        screen.getByRole('switch', {
          name: REQUEST_STEPS.clima.only,
          hidden: true,
        }),
      )
      // The decades are Gênero e época's own chips (#1506, #1531).
      await goTo(user, 'genero')
      await user.click(screen.getByRole('button', { name: 'anos 90' }))

      expect(posted(form)).toEqual({
        ok: {
          attendees: ['bruno'],
          rule: 'default',
          moods: ['tenso'],
          onlyMoods: ['tenso'],
          noMoods: ['pra rir'],
          filters: {
            include: { genres: ['Drama'], decades: [1990] },
            exclude: { genres: ['Horror'] },
          },
        },
      })
      // The bar names each filter as the steps do (#1239).
      await goTo(user, 'resumo')
      expect(night()).toEqual(expect.arrayContaining(['Drama', 'sem Terror']))
    })

    it('keeps only a tag’s films, or turns one away', async () => {
      const { user, form } = show()
      await onSheet(user, [
        ['assalto', 1],
        ['loop no tempo', 2],
      ])

      expect(posted(form)).toMatchObject({
        ok: {
          tags: ['heist'],
          onlyTags: ['heist'],
          filters: { exclude: { tags: ['time loop'] } },
        },
      })
    })
  })

  describe('the Nova Sessão form, the filter sheet (#989), third part', () => {
    it('starts with what a draft asked, Nada de a Clima excluded', async () => {
      render(
        <NewSession
          options={OPTIONS}
          draft={{
            fields: { attendees: ['bruno'], moods: [], noMoods: ['tenso'] },
            reading: { understood: [], notUnderstood: [], ambiguities: [] },
          }}
        />,
      )
      const form = screen.getByRole('form', { name: SESSIONS.form.label })
      // Said on the bar (#1166).
      expect(night()).toContain(copy.night.noMoods(['tenso']))
      expect(posted(form as HTMLFormElement)).toMatchObject({
        ok: { noMoods: ['tenso'] },
      })
    })
  })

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
